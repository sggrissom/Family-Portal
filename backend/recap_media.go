package backend

import (
	"fmt"
	"net/http"
	"slices"
	"strconv"
	"strings"
	"time"

	"go.hasen.dev/vbeam"
	"go.hasen.dev/vbolt"
)

const recapPlaybackTTL = 15 * time.Minute

const recapMediaPattern = "GET " + RecapPathPrefix + "{token}/media/{index}"

func recapMediaURL(token string, index int) string {
	return fmt.Sprintf("%s%s/media/%d", RecapPathPrefix, token, index)
}

func recapMediaHandler() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc(recapMediaPattern, serveRecapMedia)
	mux.HandleFunc(recapHighlightPattern, serveRecapHighlightPoster)
	mux.HandleFunc(recapPortraitPattern, serveRecapPortrait)
	return mux
}

// recapEventMedia is the Routine of a pick from the event's own photos.
const recapEventMedia = -1

// pickRecapMedia keeps the sender's choice for one performance or the event.
// at says where. Items no longer attached there, failed or gone are skipped,
// since the sender's page may be out of date; another family's is refused.
func pickRecapMedia(tx *vbolt.Tx, familyId int, attached []int, at RecapMediaPick, mediaIds []int) ([]RecapMediaPick, error) {
	var picks []RecapMediaPick
	seen := make(map[int]bool)
	for _, id := range mediaIds {
		image := GetImageById(tx, id)
		if image.Id != 0 && image.FamilyId != familyId {
			return nil, ErrRecapMediaNotHere
		}
		if seen[id] || image.Id == 0 || !slices.Contains(attached, id) || image.Status == PhotoFailed {
			continue
		}
		seen[id] = true
		at.ImageId = id
		picks = append(picks, at)
	}
	return picks, nil
}

// liveRecapMedia answers whether a pick can still be shown: it exists, is
// ready (or, for a video, still processing), and is still attached where it
// was picked.
func liveRecapMedia(tx *vbolt.Tx, link RecapLink, pick RecapMediaPick) (Image, bool) {
	image := GetImageById(tx, pick.ImageId)
	if image.Id == 0 || image.FamilyId != link.FamilyId {
		return Image{}, false
	}
	if image.Status != PhotoReady && !(image.IsVideo() && image.Status == PhotoProcessing) {
		return Image{}, false
	}
	var attached []int
	if pick.Routine == recapEventMedia {
		attached = GetEventPhotoIds(tx, link.EventId)
	} else {
		appearance := GetAppearanceById(tx, pick.AppearanceId)
		if appearance.Id == 0 || appearance.EventId != link.EventId {
			return Image{}, false
		}
		attached = GetAppearancePhotoIds(tx, appearance.Id)
	}
	if !slices.Contains(attached, image.Id) {
		return Image{}, false
	}
	return image, true
}

func addLiveRecapMedia(tx *vbolt.Tx, link RecapLink, at recapAddress, recap *PublishedRecap) {
	for i, pick := range link.Media {
		dst := &recap.Media
		if pick.Routine != recapEventMedia {
			if pick.Routine < 0 || pick.Routine >= len(recap.Routines) {
				continue
			}
			performances := recap.Routines[pick.Routine].Performances
			if pick.Performance < 0 || pick.Performance >= len(performances) {
				continue
			}
			dst = &performances[pick.Performance].Media
		}
		image, ok := at.media(tx, link, pick)
		if !ok {
			continue
		}
		media := recapMediaView(image, at.mediaURL(image, i), i)
		*dst = append(*dst, media)
		if recap.Cover == nil && pick.ImageId == link.PreviewImageId && image.Status == PhotoReady {
			cover := media
			cover.Focus = link.CoverFocus
			recap.Cover = &cover
		}
	}
}

func recapMediaView(image Image, url string, index int) RecapMedia {
	media := RecapMedia{Kind: RecapMediaPhoto, URL: url, Index: index, Width: image.Width, Height: image.Height}
	if image.IsVideo() {
		media.Kind = RecapMediaVideo
		media.Status = RecapVideoReady
		if image.Status == PhotoProcessing {
			media.Status = RecapVideoProcessing
		}
	}
	return media
}

func recapMediaAt(tx *vbolt.Tx, token, indexText string) (Image, bool) {
	index, err := strconv.Atoi(indexText)
	if err != nil || strconv.Itoa(index) != indexText {
		return Image{}, false
	}
	_, image, ok := recapLinkMediaAt(tx, token, index)
	return image, ok
}

func recapLinkMediaAt(tx *vbolt.Tx, token string, index int) (RecapLink, Image, bool) {
	link, found := findRecapLinkByToken(tx, token)
	if !found || !link.liveAt(time.Now()) || index < 0 || index >= len(link.Media) {
		return RecapLink{}, Image{}, false
	}
	image, ok := liveRecapMedia(tx, link, link.Media[index])
	return link, image, ok
}

// recapPlaybackTTLFor signs no further than the link lasts.
func recapPlaybackTTLFor(link RecapLink, now time.Time) time.Duration {
	if !link.ExpiresAt.IsZero() && link.ExpiresAt.Sub(now) < recapPlaybackTTL {
		return link.ExpiresAt.Sub(now)
	}
	return recapPlaybackTTL
}

// GetRecapVideoPlayback is the public playback behind a recap's video, checked
// against the link on every call. The family's video setting doesn't apply.
func GetRecapVideoPlayback(ctx *vbeam.Context, req GetRecapVideoPlaybackRequest) (resp GetRecapVideoPlaybackResponse, err error) {
	token := strings.TrimSpace(req.Token)
	link, image, ok := recapLinkMediaAt(ctx.Tx, token, req.Index)
	if token == "" || !ok || !image.IsVideo() {
		err = ErrRecapUnavailable
		return
	}
	resp.MimeType = playbackMimeType(image)
	resp.Status = RecapVideoProcessing
	if image.Status != PhotoReady || image.PlaybackKey == "" {
		return
	}
	store := activeMediaStore()
	if store == nil {
		err = ErrRecapUnavailable
		return
	}
	url, expiresAt, signErr := store.PlaybackURL(image.PlaybackKey, MediaURLOptions{
		ContentType: playbackContentType, TTL: recapPlaybackTTLFor(link, time.Now()),
	})
	if signErr != nil {
		LogErrorSimple(LogCategoryPhoto, "Recap video playback failed", map[string]interface{}{
			"imageId": image.Id,
			"error":   signErr.Error(),
		})
		err = ErrRecapUnavailable
		return
	}
	resp.PlaybackUrl, resp.ExpiresAt = url, expiresAt
	resp.Status = RecapVideoReady
	return
}

// recapMediaSizes are the copies a recap serves: xlarge by default, and a
// medium one for the page's thumbnails.
var recapMediaSizes = map[string]ImageSize{"": XLargeSize, MediumSize.Name: MediumSize}

// serveRecapMedia serves a photo, or a video's poster. An unknown, expired or
// revoked token, and media no longer in the recap, get the same 404.
func serveRecapMedia(w http.ResponseWriter, r *http.Request) {
	setRecapHeaders(w)
	size, sized := recapMediaSizes[r.URL.Query().Get("size")]
	var image Image
	var ok bool
	if sized {
		vbolt.WithReadTx(appDb, func(tx *vbolt.Tx) {
			image, ok = recapMediaAt(tx, r.PathValue("token"), r.PathValue("index"))
		})
	}
	if !ok || image.Status != PhotoReady {
		http.NotFound(w, r)
		return
	}
	servePhotoVariant(w, r, image, size)
}

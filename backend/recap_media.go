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

const recapPlaybackTTL = time.Hour

const recapMediaPattern = "GET " + RecapPathPrefix + "{token}/media/{index}"

func recapMediaURL(token string, index int) string {
	return fmt.Sprintf("%s%s/media/%d", RecapPathPrefix, token, index)
}

func recapMediaHandler() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc(recapMediaPattern, serveRecapMedia)
	return mux
}

// recapEventMedia is the Routine of a pick from the event's own photos.
const recapEventMedia = -1

// pickRecapMedia checks the sender's choice for one performance or the event:
// each item must be attached there, in its family. at says where.
func pickRecapMedia(tx *vbolt.Tx, familyId int, attached []int, at RecapMediaPick, mediaIds []int) ([]RecapMediaPick, error) {
	if len(mediaIds) == 0 {
		return nil, nil
	}
	picks := make([]RecapMediaPick, 0, len(mediaIds))
	seen := make(map[int]bool)
	for _, id := range mediaIds {
		image := GetImageById(tx, id)
		if seen[id] || !slices.Contains(attached, id) || image.Id == 0 || image.FamilyId != familyId || image.Status == PhotoFailed {
			return nil, ErrRecapMediaNotHere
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

func addLiveRecapMedia(tx *vbolt.Tx, link RecapLink, token string, recap *PublishedRecap) {
	for i, pick := range link.Media {
		if pick.Routine == recapEventMedia {
			if image, ok := liveRecapMedia(tx, link, pick); ok {
				recap.Media = append(recap.Media, recapMediaView(image, token, i))
			}
			continue
		}
		if pick.Routine < 0 || pick.Routine >= len(recap.Routines) {
			continue
		}
		performances := recap.Routines[pick.Routine].Performances
		if pick.Performance < 0 || pick.Performance >= len(performances) {
			continue
		}
		image, ok := liveRecapMedia(tx, link, pick)
		if !ok {
			continue
		}
		performance := &performances[pick.Performance]
		performance.Media = append(performance.Media, recapMediaView(image, token, i))
	}
}

func recapMediaView(image Image, token string, index int) RecapMedia {
	media := RecapMedia{Kind: RecapMediaPhoto, URL: recapMediaURL(token, index)}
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
	return recapMediaAtIndex(tx, token, index)
}

func recapMediaAtIndex(tx *vbolt.Tx, token string, index int) (Image, bool) {
	link, found := findRecapLinkByToken(tx, token)
	if !found || !link.liveAt(time.Now()) || index < 0 || index >= len(link.Media) {
		return Image{}, false
	}
	return liveRecapMedia(tx, link, link.Media[index])
}

// GetRecapVideoPlayback is the public playback behind a recap's video, checked
// against the link on every call. The family's video setting doesn't apply.
func GetRecapVideoPlayback(ctx *vbeam.Context, req GetRecapVideoPlaybackRequest) (resp GetRecapVideoPlaybackResponse, err error) {
	token := strings.TrimSpace(req.Token)
	image, ok := recapMediaAtIndex(ctx.Tx, token, req.Index)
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
	resp.PlaybackUrl, resp.ExpiresAt, err = store.PlaybackURL(image.PlaybackKey, MediaURLOptions{
		ContentType: playbackContentType, TTL: recapPlaybackTTL,
	})
	if err != nil {
		return
	}
	resp.Status = RecapVideoReady
	return
}

// serveRecapMedia serves a photo, or a video's poster. An unknown, expired or
// revoked token, and media no longer in the recap, get the same 404.
func serveRecapMedia(w http.ResponseWriter, r *http.Request) {
	setRecapHeaders(w)
	var image Image
	var ok bool
	vbolt.WithReadTx(appDb, func(tx *vbolt.Tx) {
		image, ok = recapMediaAt(tx, r.PathValue("token"), r.PathValue("index"))
	})
	if !ok || image.Status != PhotoReady {
		http.NotFound(w, r)
		return
	}
	servePhotoVariant(w, r, image, XLargeSize)
}

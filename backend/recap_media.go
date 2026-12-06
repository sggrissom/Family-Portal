package backend

import (
	"fmt"
	"net/http"
	"slices"
	"strconv"
	"time"

	"go.hasen.dev/vbolt"
)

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
		if seen[id] || !slices.Contains(attached, id) || image.Id == 0 || image.FamilyId != familyId || image.IsVideo() {
			return nil, ErrRecapMediaNotHere
		}
		seen[id] = true
		at.ImageId = id
		picks = append(picks, at)
	}
	return picks, nil
}

// liveRecapMedia answers whether a pick can still be shown: it exists, is
// ready, and is still attached where it was picked.
func liveRecapMedia(tx *vbolt.Tx, link RecapLink, pick RecapMediaPick) (Image, bool) {
	image := GetImageById(tx, pick.ImageId)
	if image.Id == 0 || image.FamilyId != link.FamilyId || image.IsVideo() || image.Status != PhotoReady {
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
			if _, ok := liveRecapMedia(tx, link, pick); ok {
				recap.Media = append(recap.Media, RecapMedia{Kind: RecapMediaPhoto, URL: recapMediaURL(token, i)})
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
		if _, ok := liveRecapMedia(tx, link, pick); !ok {
			continue
		}
		performance := &performances[pick.Performance]
		performance.Media = append(performance.Media, RecapMedia{Kind: RecapMediaPhoto, URL: recapMediaURL(token, i)})
	}
}

func recapMediaAt(tx *vbolt.Tx, token, indexText string) (Image, bool) {
	link, found := findRecapLinkByToken(tx, token)
	if !found || !link.liveAt(time.Now()) {
		return Image{}, false
	}
	index, err := strconv.Atoi(indexText)
	if err != nil || index < 0 || index >= len(link.Media) || strconv.Itoa(index) != indexText {
		return Image{}, false
	}
	return liveRecapMedia(tx, link, link.Media[index])
}

// serveRecapMedia gives an unknown, expired or revoked token, and media no
// longer in the recap, the same 404.
func serveRecapMedia(w http.ResponseWriter, r *http.Request) {
	setRecapHeaders(w)
	var image Image
	var ok bool
	vbolt.WithReadTx(appDb, func(tx *vbolt.Tx) {
		image, ok = recapMediaAt(tx, r.PathValue("token"), r.PathValue("index"))
	})
	if !ok {
		http.NotFound(w, r)
		return
	}
	servePhotoVariant(w, r, image, XLargeSize)
}

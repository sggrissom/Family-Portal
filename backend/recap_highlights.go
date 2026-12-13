package backend

import (
	"cmp"
	"fmt"
	"io"
	"net/http"
	"slices"
	"strconv"
	"strings"
	"time"

	"go.hasen.dev/vbeam"
	"go.hasen.dev/vbolt"
)

const recapHighlightPattern = "GET " + RecapPathPrefix + "{token}/media/highlights/{index}"

func recapHighlightURL(token string, index int) string {
	return fmt.Sprintf("%s%s/media/highlights/%d", RecapPathPrefix, token, index)
}

func init() {
	clipRenderUsers = append(clipRenderUsers, liveRecapClipBounds)
}

// pickRecapClips keeps the sender's clips for one performance, frozen as they
// are now. Clips whose video isn't attached there, is failed or gone, and
// clips with nothing playable left are skipped; another family's is refused.
func pickRecapClips(tx *vbolt.Tx, familyId int, attached []int, at RecapMediaPick, clipIds []int) ([]RecapClipPick, error) {
	var picks []RecapClipPick
	seen := make(map[int]bool)
	for _, id := range clipIds {
		var clip VideoClip
		vbolt.Read(tx, VideoClipBkt, id, &clip)
		if clip.Id != 0 && clip.FamilyId != familyId {
			return nil, ErrRecapMediaNotHere
		}
		if seen[id] || clip.Id == 0 || !slices.Contains(attached, clip.SourceImageId) {
			continue
		}
		video := GetImageById(tx, clip.SourceImageId)
		if video.Id == 0 || video.FamilyId != familyId || !video.IsVideo() || video.Status == PhotoFailed {
			continue
		}
		clip = fitClipToVideo(clip, video.DurationMs)
		if clip.Unplayable {
			continue
		}
		seen[id] = true
		picks = append(picks, RecapClipPick{
			Routine:      at.Routine,
			Performance:  at.Performance,
			AppearanceId: at.AppearanceId,
			ClipId:       clip.Id,
			StartMs:      clip.StartMs,
			EndMs:        clip.EndMs,
			PosterMs:     clip.PosterMs,
			Title:        clip.Title,
			PosterFocus:  clip.PosterFocus,
			Width:        video.Width,
			Height:       video.Height,
			VideoOrder:   slices.Index(attached, clip.SourceImageId),
			personIds:    clip.PersonIds,
		})
	}
	return picks, nil
}

func nameRecapClipCast(clips []RecapClipPick, cast map[int]bool, names map[int]string) {
	for i := range clips {
		for _, id := range clips[i].personIds {
			if name, ok := names[id]; ok && cast[id] {
				clips[i].Names = append(clips[i].Names, name)
			}
		}
	}
}

// liveRecapClip answers whether a clip pick can still be shown: the clip and
// its video exist, the video is still attached where it was picked, and the
// render hasn't failed.
func liveRecapClip(tx *vbolt.Tx, link RecapLink, pick RecapClipPick) (VideoClip, ClipRender, bool) {
	var clip VideoClip
	vbolt.Read(tx, VideoClipBkt, pick.ClipId, &clip)
	if clip.Id == 0 || clip.FamilyId != link.FamilyId {
		return VideoClip{}, ClipRender{}, false
	}
	video := GetImageById(tx, clip.SourceImageId)
	if video.Id == 0 || video.FamilyId != link.FamilyId || !video.IsVideo() || video.Status == PhotoFailed {
		return VideoClip{}, ClipRender{}, false
	}
	appearance := GetAppearanceById(tx, pick.AppearanceId)
	if appearance.Id == 0 || appearance.EventId != link.EventId || !slices.Contains(GetAppearancePhotoIds(tx, appearance.Id), video.Id) {
		return VideoClip{}, ClipRender{}, false
	}
	render, ok := getClipRender(tx, pick.bounds())
	if !ok || render.Failed() {
		return VideoClip{}, ClipRender{}, false
	}
	return clip, render, true
}

func addLiveRecapHighlights(tx *vbolt.Tx, link RecapLink, at recapAddress, recap *PublishedRecap) {
	picks := make([]int, len(link.Clips))
	for i := range picks {
		picks[i] = i
	}
	if !link.ClipsOrdered {
		slices.SortStableFunc(picks, func(a, b int) int {
			return compareClipPlayOrder(recap, link.Clips[a], link.Clips[b])
		})
	}
	for _, i := range picks {
		pick := link.Clips[i]
		status, url, ok := at.highlight(tx, link, i)
		if !ok {
			continue
		}
		recap.Highlights = append(recap.Highlights, RecapHighlight{
			Index:      i,
			URL:        url,
			Title:      pick.Title,
			Status:     status,
			Names:      append([]string{}, pick.Names...),
			DurationMs: pick.EndMs - pick.StartMs,
			Width:      pick.Width,
			Height:     pick.Height,
			Focus:      pick.PosterFocus,
			Featured:   link.FeaturedClipId != 0 && pick.ClipId == link.FeaturedClipId,
		})
	}
}

// orderRecapClips puts picks in the sender's order, the rest after them in
// show order, and reports whether the sender gave one.
func orderRecapClips(recap *PublishedRecap, clips []RecapClipPick, order []int) bool {
	if len(order) == 0 {
		return false
	}
	rank := make(map[int]int, len(order))
	for i, id := range order {
		if _, seen := rank[id]; !seen {
			rank[id] = i
		}
	}
	slices.SortStableFunc(clips, func(a, b RecapClipPick) int {
		ra, okA := rank[a.ClipId]
		rb, okB := rank[b.ClipId]
		switch {
		case okA && okB:
			return cmp.Compare(ra, rb)
		case okA != okB:
			return cmp.Compare(boolRank(!okA), boolRank(!okB))
		}
		return compareClipPlayOrder(recap, a, b)
	})
	return true
}

func featuredRecapClip(clips []RecapClipPick, id int) int {
	if slices.ContainsFunc(clips, func(pick RecapClipPick) bool { return pick.ClipId == id }) {
		return id
	}
	return 0
}

// compareClipPlayOrder orders picks by their performance's day (undated
// last), then by the performance's place on the page, then by their video's
// place on the performance, then by frozen start.
func compareClipPlayOrder(recap *PublishedRecap, a, b RecapClipPick) int {
	dayA, dayB := recapPerformanceDay(recap, a), recapPerformanceDay(recap, b)
	if c := cmp.Compare(boolRank(dayA.IsZero()), boolRank(dayB.IsZero())); c != 0 {
		return c
	}
	if c := dayA.Compare(dayB); c != 0 {
		return c
	}
	if c := cmp.Compare(a.Routine, b.Routine); c != 0 {
		return c
	}
	if c := cmp.Compare(a.Performance, b.Performance); c != 0 {
		return c
	}
	if c := cmp.Compare(a.VideoOrder, b.VideoOrder); c != 0 {
		return c
	}
	return cmp.Compare(a.StartMs, b.StartMs)
}

func recapPerformanceDay(recap *PublishedRecap, pick RecapClipPick) time.Time {
	if pick.Routine < 0 || pick.Routine >= len(recap.Routines) {
		return time.Time{}
	}
	performances := recap.Routines[pick.Routine].Performances
	if pick.Performance < 0 || pick.Performance >= len(performances) {
		return time.Time{}
	}
	return performances[pick.Performance].Day
}

func boolRank(b bool) int {
	if b {
		return 1
	}
	return 0
}

func recapLinkClipAt(tx *vbolt.Tx, token string, index int) (RecapLink, RecapClipPick, VideoClip, ClipRender, bool) {
	link, found := findRecapLinkByToken(tx, token)
	if token == "" || !found || !link.liveAt(time.Now()) || index < 0 || index >= len(link.Clips) {
		return RecapLink{}, RecapClipPick{}, VideoClip{}, ClipRender{}, false
	}
	pick := link.Clips[index]
	clip, render, ok := liveRecapClip(tx, link, pick)
	return link, pick, clip, render, ok
}

// liveRecapClipBounds names the renders live links still need, so the media
// cleanup job keeps them.
func liveRecapClipBounds(tx *vbolt.Tx) (bounds []ClipBounds) {
	now := time.Now()
	vbolt.IterateAll(tx, RecapLinkBkt, func(_ int, link RecapLink) bool {
		if link.liveAt(now) {
			for _, pick := range link.Clips {
				bounds = append(bounds, pick.bounds(), pick.poster())
			}
		}
		return true
	})
	return
}

// GetRecapHighlightPlayback is the public playback behind a highlight. It
// signs only the clip's rendered file, never its video's (ADR 0005).
func GetRecapHighlightPlayback(ctx *vbeam.Context, req GetRecapHighlightPlaybackRequest) (resp GetRecapVideoPlaybackResponse, err error) {
	link, _, clip, render, ok := recapLinkClipAt(ctx.Tx, strings.TrimSpace(req.Token), req.Index)
	if !ok {
		err = ErrRecapUnavailable
		return
	}
	resp.MimeType = playbackContentType
	resp.Status = RecapVideoProcessing
	if !render.Ready() || render.Key == "" {
		return
	}
	store := activeMediaStore()
	if store == nil {
		err = ErrRecapUnavailable
		return
	}
	url, expiresAt, signErr := store.PlaybackURL(render.Key, MediaURLOptions{
		ContentType: playbackContentType, TTL: recapPlaybackTTLFor(link, time.Now()),
	})
	if signErr != nil {
		LogErrorSimple(LogCategoryPhoto, "Recap highlight playback failed", map[string]interface{}{
			"clipId": clip.Id,
			"error":  signErr.Error(),
		})
		err = ErrRecapUnavailable
		return
	}
	resp.PlaybackUrl, resp.ExpiresAt = url, expiresAt
	resp.Status = RecapVideoReady
	return
}

// recapClipPosterKey is the frozen poster's file: its still once made, until
// then the clip's own poster while that is still the frozen frame.
func recapClipPosterKey(tx *vbolt.Tx, pick RecapClipPick, clip VideoClip) string {
	if still, ok := getClipRender(tx, pick.poster()); ok && still.Ready() && still.Key != "" {
		return still.Key
	}
	if clip.ThumbKey != "" && clip.ThumbMs == pick.PosterMs {
		return clip.ThumbKey
	}
	return ""
}

func serveRecapClipPoster(w http.ResponseWriter, r *http.Request, store MediaStore, key string) {
	body, err := store.Open(r.Context(), key)
	if err != nil {
		http.NotFound(w, r)
		return
	}
	defer body.Close()
	w.Header().Set("Content-Type", "image/jpeg")
	io.Copy(w, body)
}

// serveRecapHighlightPoster serves the poster frozen into the link. Every
// unavailable case gets the same 404.
func serveRecapHighlightPoster(w http.ResponseWriter, r *http.Request) {
	setRecapHeaders(w)
	indexText := r.PathValue("index")
	index, err := strconv.Atoi(indexText)
	store := activeMediaStore()
	key := ""
	if _, sized := recapMediaSizes[r.URL.Query().Get("size")]; sized && err == nil && strconv.Itoa(index) == indexText && store != nil {
		vbolt.WithReadTx(appDb, func(tx *vbolt.Tx) {
			if _, pick, clip, _, ok := recapLinkClipAt(tx, r.PathValue("token"), index); ok {
				key = recapClipPosterKey(tx, pick, clip)
			}
		})
	}
	if key == "" {
		http.NotFound(w, r)
		return
	}
	serveRecapClipPoster(w, r, store, key)
}

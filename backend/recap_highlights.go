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

// copyRecapHighlights freezes the included highlights into the link: the
// show's set, then each named person's by name. A clip in more than one set
// is one pick. Clips no longer allowed in the event's highlights are skipped,
// and a set left empty isn't carried.
func copyRecapHighlights(tx *vbolt.Tx, event Event, in RecapInput, names map[int]string) ([]RecapClipPick, []RecapHighlightSetPick) {
	stage := readEventStage(tx, event)
	var people []RecapHighlightSetPick
	if in.ShowsNames {
		for _, personId := range in.HighlightPersonIds {
			name, ok := names[personId]
			if ok && stage.inCast(personId) && !slices.ContainsFunc(people, func(set RecapHighlightSetPick) bool { return set.PersonId == personId }) {
				people = append(people, RecapHighlightSetPick{PersonId: personId, Name: name})
			}
		}
		slices.SortStableFunc(people, func(a, b RecapHighlightSetPick) int {
			return cmp.Or(cmp.Compare(a.Name, b.Name), cmp.Compare(a.PersonId, b.PersonId))
		})
	}
	var sets []RecapHighlightSetPick
	if in.IncludesShowHighlights {
		sets = append(sets, RecapHighlightSetPick{})
	}
	sets = append(sets, people...)

	var picks []RecapClipPick
	pickAt := map[int]int{}
	var carried []RecapHighlightSetPick
	for _, set := range sets {
		for _, clipId := range getHighlightSet(tx, event.Id, set.PersonId).ClipIds {
			clip, ok := stage.byId[clipId]
			if !ok {
				continue
			}
			at, picked := pickAt[clipId]
			if !picked {
				video := stage.videos[clip.SourceImageId]
				at = len(picks)
				pickAt[clipId] = at
				picks = append(picks, RecapClipPick{
					AppearanceId: stage.appearanceOf[clipId],
					ClipId:       clip.Id,
					StartMs:      clip.StartMs,
					EndMs:        clip.EndMs,
					PosterMs:     clip.PosterMs,
					Title:        clip.Title,
					PosterFocus:  clip.PosterFocus,
					Width:        video.Width,
					Height:       video.Height,
					personIds:    clip.PersonIds,
				})
			}
			set.Clips = append(set.Clips, at)
		}
		if len(set.Clips) > 0 {
			carried = append(carried, set)
		}
	}
	return picks, carried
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
	for _, set := range link.HighlightSets {
		highlights := []RecapHighlight{}
		for _, i := range set.Clips {
			if i < 0 || i >= len(link.Clips) {
				continue
			}
			pick := link.Clips[i]
			status, url, ok := at.highlight(tx, link, i)
			if !ok {
				continue
			}
			highlights = append(highlights, RecapHighlight{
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
		switch {
		case set.PersonId == 0:
			recap.Highlights = highlights
		case len(highlights) > 0:
			recap.PeopleHighlights = append(recap.PeopleHighlights, RecapPersonHighlights{Name: set.Name, Highlights: highlights})
		}
	}
}

func featuredRecapClip(clips []RecapClipPick, id int) int {
	if slices.ContainsFunc(clips, func(pick RecapClipPick) bool { return pick.ClipId == id }) {
		return id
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

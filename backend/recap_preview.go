package backend

import (
	"bytes"
	"html"
	"io/fs"
	"net/http"
	"regexp"
	"slices"
	"strings"
	"time"

	"go.hasen.dev/vbolt"
)

const (
	recapPagePattern    = "GET " + RecapPathPrefix + "{token}"
	recapPreviewPattern = "GET " + RecapPathPrefix + "{token}/preview"
)

func recapPreviewURL(token string) string {
	return siteRoot() + RecapPathPrefix + token + "/preview"
}

// recapPreview accepts a picked photo, a picked video once it has its poster,
// or a picked clip of a ready video. One the sender sent that was skipped as
// no longer there becomes no image.
func recapPreview(tx *vbolt.Tx, event Event, in RecapInput, picks []RecapMediaPick, clips []RecapClipPick) (imageId int, clipId int, err error) {
	if in.PreviewMediaId != 0 && in.PreviewClipId != 0 {
		return 0, 0, ErrRecapPreviewNotHere
	}
	if in.PreviewClipId != 0 {
		clipId, err = recapPreviewClip(tx, event, in, clips)
		return 0, clipId, err
	}
	imageId, err = recapPreviewMedia(tx, in, picks)
	return imageId, 0, err
}

func recapPreviewMedia(tx *vbolt.Tx, in RecapInput, picks []RecapMediaPick) (int, error) {
	imageId := in.PreviewMediaId
	if imageId == 0 {
		return 0, nil
	}
	picked := slices.ContainsFunc(picks, func(pick RecapMediaPick) bool { return pick.ImageId == imageId })
	if !picked {
		sent := slices.Contains(in.MediaIds, imageId) || recapInputSent(in, func(performance RecapPerformanceInput) []int { return performance.MediaIds }, imageId)
		if sent {
			return 0, nil
		}
		return 0, ErrRecapPreviewNotHere
	}
	if image := GetImageById(tx, imageId); image.IsVideo() && image.Status != PhotoReady {
		return 0, ErrRecapPreviewNotHere
	}
	return imageId, nil
}

// A family clip outside the included highlights is no image: older apps
// still send one picked clip by clip, and a set can lose a clip while the
// share dialog is open.
func recapPreviewClip(tx *vbolt.Tx, event Event, in RecapInput, clips []RecapClipPick) (int, error) {
	clipId := in.PreviewClipId
	var clip VideoClip
	vbolt.Read(tx, VideoClipBkt, clipId, &clip)
	if clip.Id == 0 || clip.FamilyId != event.FamilyId {
		return 0, ErrRecapPreviewNotHere
	}
	if !slices.ContainsFunc(clips, func(pick RecapClipPick) bool { return pick.ClipId == clipId }) {
		return 0, nil
	}
	if video := GetImageById(tx, clip.SourceImageId); video.Status != PhotoReady {
		return 0, ErrRecapPreviewNotHere
	}
	return clipId, nil
}

func recapInputSent(in RecapInput, ids func(RecapPerformanceInput) []int, id int) bool {
	return slices.ContainsFunc(in.Routines, func(routine RecapRoutineInput) bool {
		return slices.ContainsFunc(routine.Performances, func(performance RecapPerformanceInput) bool {
			return slices.Contains(ids(performance), id)
		})
	})
}

// A recapPreviewPicture is a photo or video's image, or a clip's frozen
// poster file and its highlight index.
type recapPreviewPicture struct {
	image     Image
	posterKey string
	highlight int
}

// recapPreviewOf is the link's preview picture while the link is live and the
// picture is still in it. One that dropped out is not replaced.
func recapPreviewOf(tx *vbolt.Tx, link RecapLink) (recapPreviewPicture, bool) {
	if !link.liveAt(time.Now()) {
		return recapPreviewPicture{}, false
	}
	if link.PreviewImageId != 0 {
		for _, pick := range link.Media {
			if pick.ImageId != link.PreviewImageId {
				continue
			}
			if image, ok := liveRecapMedia(tx, link, pick); ok && image.Status == PhotoReady {
				return recapPreviewPicture{image: image}, true
			}
		}
	}
	if link.PreviewClipId != 0 {
		for i, pick := range link.Clips {
			if pick.ClipId != link.PreviewClipId {
				continue
			}
			if clip, _, ok := liveRecapClip(tx, link, pick); ok {
				if key := recapClipPosterKey(tx, pick, clip); key != "" {
					return recapPreviewPicture{posterKey: key, highlight: i}, true
				}
			}
		}
	}
	return recapPreviewPicture{}, false
}

// addRecapClipCover makes a clip preview the page's cover, framed by the
// sender's cover focus or else the clip's own poster focus.
func addRecapClipCover(tx *vbolt.Tx, link RecapLink, at recapAddress, recap *PublishedRecap) {
	if recap.Cover != nil || link.PreviewClipId == 0 {
		return
	}
	index, url, ok := at.clipCover(tx, link)
	if !ok {
		return
	}
	pick := link.Clips[index]
	focus := link.CoverFocus
	if focus == nil {
		focus = pick.PosterFocus
	}
	recap.Cover = &RecapMedia{Kind: RecapMediaPhoto, URL: url, Index: index, Width: pick.Width, Height: pick.Height, Focus: focus}
}

func serveRecapPreview(w http.ResponseWriter, r *http.Request) {
	setRecapHeaders(w)
	var picture recapPreviewPicture
	var ok bool
	vbolt.WithReadTx(appDb, func(tx *vbolt.Tx) {
		if link, found := findRecapLinkByToken(tx, r.PathValue("token")); found {
			picture, ok = recapPreviewOf(tx, link)
		}
	})
	store := activeMediaStore()
	switch {
	case ok && picture.posterKey != "" && store != nil:
		serveRecapClipPoster(w, r, store, picture.posterKey)
	case ok && picture.posterKey == "":
		servePhotoVariant(w, r, picture.image, XLargeSize)
	default:
		http.NotFound(w, r)
	}
}

type recapPageTags struct {
	title    string
	url      string
	imageURL string
}

// recapPageTagsFor is what a live link's shell tells link previews. An
// unknown, expired or revoked token gets nothing, so the generic shell.
func recapPageTagsFor(token string) (tags recapPageTags, ok bool) {
	vbolt.WithReadTx(appDb, func(tx *vbolt.Tx) {
		link, found := findRecapLinkByToken(tx, token)
		if !found || !link.liveAt(time.Now()) {
			return
		}
		ok = true
		tags.title = link.Recap.EventName
		tags.url = recapURL(token)
		if _, hasImage := recapPreviewOf(tx, link); hasImage {
			tags.imageURL = recapPreviewURL(token)
		}
	})
	return
}

var (
	shellTitle       = regexp.MustCompile(`<title>[^<]*</title>`)
	shellPreviewTags = regexp.MustCompile(`\s*<meta\s+(?:property|name)="(?:og:[^"]*|twitter:[^"]*|description)"[^>]*>`)
	shellCanonical   = regexp.MustCompile(`\s*<link\s+rel="canonical"[^>]*>`)
)

// withRecapPageTags swaps the shell's generic title and link preview tags for
// the recap's own.
func withRecapPageTags(shell []byte, tags recapPageTags) []byte {
	shell = shellPreviewTags.ReplaceAll(shell, nil)
	shell = shellCanonical.ReplaceAll(shell, nil)
	var b strings.Builder
	meta := func(attr, key, value string) {
		b.WriteString("\n    <meta " + attr + `="` + key + `" content="` + html.EscapeString(value) + `" />`)
	}
	b.WriteString("<title>" + html.EscapeString(tags.title) + "</title>")
	meta("property", "og:title", tags.title)
	meta("property", "og:type", "website")
	meta("property", "og:url", tags.url)
	meta("property", "og:site_name", "Family Record")
	meta("name", "twitter:title", tags.title)
	if tags.imageURL != "" {
		meta("property", "og:image", tags.imageURL)
		meta("name", "twitter:card", "summary_large_image")
		meta("name", "twitter:image", tags.imageURL)
	} else {
		meta("name", "twitter:card", "summary")
	}
	head := []byte(b.String())
	return shellTitle.ReplaceAllFunc(shell, func([]byte) []byte { return head })
}

// serveRecapPage serves the app shell at /recap/<token>. The recap itself
// still comes from GetRecap; the shell only names the event and its preview
// picture for link previews.
func serveRecapPage(frontend func() fs.FS) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		setRecapHeaders(w)
		shell, err := fs.ReadFile(frontend(), "index.html")
		if err != nil {
			http.NotFound(w, r)
			return
		}
		if tags, ok := recapPageTagsFor(r.PathValue("token")); ok {
			shell = withRecapPageTags(shell, tags)
		}
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		http.ServeContent(w, r, "", time.Time{}, bytes.NewReader(shell))
	}
}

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

// checkRecapPreview accepts a picked photo, or a picked video once it has
// its poster.
func checkRecapPreview(tx *vbolt.Tx, picks []RecapMediaPick, imageId int) error {
	if imageId == 0 {
		return nil
	}
	picked := slices.ContainsFunc(picks, func(pick RecapMediaPick) bool { return pick.ImageId == imageId })
	image := GetImageById(tx, imageId)
	if !picked || (image.IsVideo() && image.Status != PhotoReady) {
		return ErrRecapPreviewNotHere
	}
	return nil
}

// recapPreviewImage is the link's preview picture while the link is live and
// the picture is still in it. One that dropped out is not replaced.
func recapPreviewImage(tx *vbolt.Tx, link RecapLink) (Image, bool) {
	if !link.liveAt(time.Now()) || link.PreviewImageId == 0 {
		return Image{}, false
	}
	for _, pick := range link.Media {
		if pick.ImageId != link.PreviewImageId {
			continue
		}
		if image, ok := liveRecapMedia(tx, link, pick); ok && image.Status == PhotoReady {
			return image, true
		}
	}
	return Image{}, false
}

func serveRecapPreview(w http.ResponseWriter, r *http.Request) {
	setRecapHeaders(w)
	var image Image
	var ok bool
	vbolt.WithReadTx(appDb, func(tx *vbolt.Tx) {
		if link, found := findRecapLinkByToken(tx, r.PathValue("token")); found {
			image, ok = recapPreviewImage(tx, link)
		}
	})
	if !ok {
		http.NotFound(w, r)
		return
	}
	servePhotoVariant(w, r, image, XLargeSize)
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
		if _, hasImage := recapPreviewImage(tx, link); hasImage {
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

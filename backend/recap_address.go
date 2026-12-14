package backend

import (
	"fmt"

	"go.hasen.dev/vbolt"
)

// A recapAddress decides which of a link's picks a page shows and the URLs
// it reaches them at: the public token addresses for recipients, or the
// family's own signed-in ones for a sender's preview.
type recapAddress interface {
	media(tx *vbolt.Tx, link RecapLink, pick RecapMediaPick) (Image, bool)
	mediaURL(image Image, index int) string
	downloadURL(url string) string
	highlight(tx *vbolt.Tx, link RecapLink, index int) (status, url string, ok bool)
	clipCover(tx *vbolt.Tx, link RecapLink) (index int, url string, ok bool)
	portrait(tx *vbolt.Tx, link RecapLink, index int) (url string, ok bool)
}

type publicRecapAddress struct{ token string }

func (a publicRecapAddress) media(tx *vbolt.Tx, link RecapLink, pick RecapMediaPick) (Image, bool) {
	return liveRecapMedia(tx, link, pick)
}

func (a publicRecapAddress) mediaURL(_ Image, index int) string {
	return recapMediaURL(a.token, index)
}

func (a publicRecapAddress) downloadURL(url string) string {
	return url + "?download=1"
}

func (a publicRecapAddress) highlight(tx *vbolt.Tx, link RecapLink, index int) (string, string, bool) {
	_, render, ok := liveRecapClip(tx, link, link.Clips[index])
	if !ok {
		return "", "", false
	}
	status := RecapVideoProcessing
	if render.Ready() {
		status = RecapVideoReady
	} else if render.Failed() {
		status = RecapHighlightUnavailable
	}
	return status, recapHighlightURL(a.token, index), true
}

func (a publicRecapAddress) clipCover(tx *vbolt.Tx, link RecapLink) (int, string, bool) {
	picture, ok := recapPreviewOf(tx, link)
	if !ok || picture.posterKey == "" {
		return 0, "", false
	}
	return picture.highlight, recapHighlightURL(a.token, picture.highlight), true
}

func (a publicRecapAddress) portrait(tx *vbolt.Tx, link RecapLink, index int) (string, bool) {
	if _, ok := liveRecapPortrait(tx, link, index); !ok {
		return "", false
	}
	return recapPortraitURL(a.token, index), true
}

// familyRecapAddress previews a link that doesn't exist yet: its picks were
// checked a moment ago, and nothing has been rendered for it.
type familyRecapAddress struct{}

func (familyRecapAddress) media(tx *vbolt.Tx, link RecapLink, pick RecapMediaPick) (Image, bool) {
	image := GetImageById(tx, pick.ImageId)
	return image, image.Id != 0 && image.FamilyId == link.FamilyId
}

func (familyRecapAddress) mediaURL(image Image, _ int) string {
	return fmt.Sprintf("/api/photo/%d/large", image.Id)
}

func (familyRecapAddress) downloadURL(string) string { return "" }

func (familyRecapAddress) highlight(tx *vbolt.Tx, link RecapLink, index int) (string, string, bool) {
	pick := link.Clips[index]
	var clip VideoClip
	vbolt.Read(tx, VideoClipBkt, pick.ClipId, &clip)
	if clip.Id == 0 || clip.FamilyId != link.FamilyId {
		return "", "", false
	}
	if clip = withThumbUrl(clip); clip.ThumbUrl != "" && clip.ThumbMs == pick.PosterMs {
		return RecapVideoReady, clip.ThumbUrl, true
	}
	return RecapVideoReady, fmt.Sprintf("/api/photo/%d/large", clip.SourceImageId), true
}

func (a familyRecapAddress) clipCover(tx *vbolt.Tx, link RecapLink) (int, string, bool) {
	for i, pick := range link.Clips {
		if pick.ClipId == link.PreviewClipId {
			_, url, ok := a.highlight(tx, link, i)
			return i, url, ok
		}
	}
	return 0, "", false
}

func (familyRecapAddress) portrait(tx *vbolt.Tx, link RecapLink, index int) (string, bool) {
	image, ok := liveRecapPortrait(tx, link, index)
	if !ok {
		return "", false
	}
	return fmt.Sprintf("/api/photo/%d/medium", image.Id), true
}

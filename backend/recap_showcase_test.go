package backend

import (
	"encoding/json"
	"net/http"
	"strings"
	"testing"

	"go.hasen.dev/vbeam"
	"go.hasen.dev/vbolt"
	"go.hasen.dev/vpack"
)

func highlightTitles(highlights []RecapHighlight) (titles []string) {
	for _, h := range highlights {
		titles = append(titles, h.Title)
	}
	return
}

func (fx resultsFixture) threeClips(t *testing.T, appearance Appearance) []VideoClip {
	t.Helper()
	_, clips := fx.clippedVideo(t, "show.mov", appearance.Id,
		CreateVideoClipRequest{StartMs: 1000, EndMs: 2000, PosterMs: 1500, Title: "Overture"},
		CreateVideoClipRequest{StartMs: 3000, EndMs: 4500, PosterMs: 3500, Title: "Duet"},
		CreateVideoClipRequest{StartMs: 6000, EndMs: 8000, PosterMs: 7000, Title: "Finale"},
	)
	return clips
}

func TestHighlightsFollowTheSendersOrderWithTheRestInShowOrder(t *testing.T) {
	fx, appearance := setupRecapFixture(t)
	clips := fx.threeClips(t, appearance)
	input := fx.recapWithClips(t, appearance, clips[0].Id, clips[1].Id, clips[2].Id)
	input.ClipOrder = []int{clips[2].Id, clips[0].Id}

	token := recapTokenFromURL(t, fx.publishRecap(t, CreateRecapLinkRequest{EventId: fx.event.Id, Recap: input}).URL)

	got := strings.Join(highlightTitles(fx.highlights(t, token)), ",")
	if want := "Finale,Overture,Duet"; got != want {
		t.Errorf("highlight order = %s, want %s", got, want)
	}
}

func TestHighlightsCarryLengthShapeFramingAndTheFeaturedClip(t *testing.T) {
	fx, appearance := setupRecapFixture(t)
	video, clips := fx.clippedVideo(t, "show.mov", appearance.Id,
		CreateVideoClipRequest{StartMs: 1000, EndMs: 2500, PosterMs: 1500, Title: "Overture", PosterFocus: &Focus{X: 0.4, Y: 1.7}},
		CreateVideoClipRequest{StartMs: 3000, EndMs: 4000, PosterMs: 3500, Title: "Duet"},
	)
	vbolt.WithWriteTx(fx.db, func(tx *vbolt.Tx) {
		video.Width, video.Height = 1080, 1920
		vbolt.Write(tx, ImagesBkt, video.Id, &video)
		vbolt.TxCommit(tx)
	})
	input := fx.recapWithClips(t, appearance, clips[0].Id, clips[1].Id)
	input.FeaturedClipId = clips[1].Id

	token := recapTokenFromURL(t, fx.publishRecap(t, CreateRecapLinkRequest{EventId: fx.event.Id, Recap: input}).URL)

	body, _ := json.Marshal(fx.highlights(t, token))
	want := `[{"index":0,"url":"/recap/` + token + `/media/highlights/0","title":"Overture","status":"processing","names":[],"durationMs":1500,"width":1080,"height":1920,"focus":{"x":0.4,"y":1}},` +
		`{"index":1,"url":"/recap/` + token + `/media/highlights/1","title":"Duet","status":"processing","names":[],"durationMs":1000,"width":1080,"height":1920,"featured":true}]`
	if string(body) != want {
		t.Errorf("highlights = %s\nwant         %s", body, want)
	}
}

func TestAFeaturedClipNotInTheLinkIsIgnored(t *testing.T) {
	fx, appearance := setupRecapFixture(t)
	clips := fx.threeClips(t, appearance)
	input := fx.recapWithClips(t, appearance, clips[0].Id)
	input.FeaturedClipId = clips[2].Id

	token := recapTokenFromURL(t, fx.publishRecap(t, CreateRecapLinkRequest{EventId: fx.event.Id, Recap: input}).URL)

	for _, h := range fx.highlights(t, token) {
		if h.Featured {
			t.Errorf("highlight %q is featured, want none: the featured clip wasn't picked", h.Title)
		}
	}
}

func TestLaterPosterFocusEditsLeaveAPublishedLinkAsItWas(t *testing.T) {
	fx, appearance := setupRecapFixture(t)
	_, clips := fx.clippedVideo(t, "show.mov", appearance.Id,
		CreateVideoClipRequest{StartMs: 1000, EndMs: 2000, PosterMs: 1500, PosterFocus: &Focus{X: 0.5, Y: 0.2}},
	)
	token := recapTokenFromURL(t, fx.publishRecap(t, CreateRecapLinkRequest{EventId: fx.event.Id, Recap: fx.recapWithClips(t, appearance, clips[0].Id)}).URL)

	clip := fx.currentClip(t, clips[0].Id)
	if _, err := callAs(t, fx, UpdateVideoClip, UpdateVideoClipRequest{
		Id: clip.Id, Revision: clip.Revision, StartMs: clip.StartMs, EndMs: clip.EndMs, PosterMs: clip.PosterMs,
		PosterFocus: &Focus{X: 0.9, Y: 0.9},
	}); err != nil {
		t.Fatal(err)
	}

	if got := fx.highlights(t, token)[0].Focus; got == nil || *got != (Focus{X: 0.5, Y: 0.2}) {
		t.Errorf("highlight focus = %+v, want the frozen {0.5 0.2}", got)
	}
}

func TestClipEditsFromOlderAppsKeepThePosterFocus(t *testing.T) {
	fx, _ := setupRecapFixture(t)
	_, clips := fx.clippedVideo(t, "show.mov", 0,
		CreateVideoClipRequest{StartMs: 1000, EndMs: 2000, PosterMs: 1500, PosterFocus: &Focus{X: 0.3, Y: 0.1}},
	)
	clip := fx.currentClip(t, clips[0].Id)
	resp, err := callAs(t, fx, UpdateVideoClip, UpdateVideoClipRequest{
		Id: clip.Id, Revision: clip.Revision, StartMs: clip.StartMs, EndMs: clip.EndMs, PosterMs: clip.PosterMs, Title: "Renamed",
	})
	if err != nil {
		t.Fatal(err)
	}
	if got := resp.Clip.PosterFocus; got == nil || *got != (Focus{X: 0.3, Y: 0.1}) {
		t.Errorf("poster focus after an update without one = %+v, want {0.3 0.1}", got)
	}
}

func TestCoverCarriesTheSendersFocusOrElseTheClipsPosterFocus(t *testing.T) {
	fx, appearance := setupRecapFixture(t)
	photo := fx.addFamilyPhoto(t, fx.familyId, func(image *Image) { image.Width, image.Height = 3000, 4000 })
	_, clips := fx.clippedVideo(t, "show.mov", appearance.Id,
		CreateVideoClipRequest{StartMs: 1000, EndMs: 2000, PosterMs: 1500, PosterFocus: &Focus{X: 0.5, Y: 0.25}},
	)
	fx.attachPhotos(t, appearance.Id, append(fx.attachedTo(t, appearance.Id), photo.Id)...)

	input := fx.recapWithMedia(t, appearance, photo.Id)
	input.PreviewMediaId = photo.Id
	input.CoverFocus = &Focus{X: 0.5, Y: 0.1}
	token := recapTokenFromURL(t, fx.publishRecap(t, CreateRecapLinkRequest{EventId: fx.event.Id, Recap: input}).URL)
	read, _ := fx.readRecap(token)
	if c := read.Recap.Cover; c == nil || c.Focus == nil || *c.Focus != (Focus{X: 0.5, Y: 0.1}) || c.Width != 3000 || c.Height != 4000 {
		t.Errorf("photo cover = %+v, want 3000x4000 focused at {0.5 0.1}", c)
	}

	input = fx.recapWithClips(t, appearance, clips[0].Id)
	input.PreviewClipId = clips[0].Id
	token = recapTokenFromURL(t, fx.publishRecap(t, CreateRecapLinkRequest{EventId: fx.event.Id, Recap: input}).URL)
	fx.finishStill(t, clips[0].Id, 1500, ClipRenderReady, "renders/still.jpg")
	read, _ = fx.readRecap(token)
	if c := read.Recap.Cover; c == nil || c.Focus == nil || *c.Focus != (Focus{X: 0.5, Y: 0.25}) {
		t.Errorf("clip cover = %+v, want the clip's poster focus", c)
	}
}

func (fx resultsFixture) givePortrait(t *testing.T, person Person, body string) Image {
	t.Helper()
	photo := fx.addFamilyPhoto(t, fx.familyId, nil)
	writeVariantFiles(t, photo, map[string]string{"medium_jpeg": body, "xlarge_jpeg": "full size " + body, "original": "camera bytes"})
	vbolt.WithWriteTx(fx.db, func(tx *vbolt.Tx) {
		p := GetPersonById(tx, person.Id)
		p.ProfilePhotoId, p.ProfileCropX, p.ProfileCropY, p.ProfileCropScale = photo.Id, 40, 30, 1.5
		vbolt.Write(tx, PeopleBkt, p.Id, &p)
		vbolt.TxCommit(tx)
	})
	return photo
}

func TestPortraitsShowOnlyWhenTheSenderChoseThem(t *testing.T) {
	fx, appearance := setupRecapFixture(t)
	fx.givePortrait(t, fx.alice, "alice medium")
	fx.givePortrait(t, fx.carol, "carol medium")

	input := fx.recapInput(t, appearance)
	token := recapTokenFromURL(t, fx.publishRecap(t, CreateRecapLinkRequest{EventId: fx.event.Id, Recap: input}).URL)
	if read, _ := fx.readRecap(token); len(read.Recap.People) != 0 {
		t.Errorf("people without portraits chosen = %+v, want none", read.Recap.People)
	}

	input.ShowsNames, input.ShowsPortraits = false, true
	token = recapTokenFromURL(t, fx.publishRecap(t, CreateRecapLinkRequest{EventId: fx.event.Id, Recap: input}).URL)
	if read, _ := fx.readRecap(token); len(read.Recap.People) != 0 {
		t.Errorf("people with names hidden = %+v, want none", read.Recap.People)
	}

	input.ShowsNames = true
	token = recapTokenFromURL(t, fx.publishRecap(t, CreateRecapLinkRequest{EventId: fx.event.Id, Recap: input}).URL)
	read, _ := fx.readRecap(token)
	body, _ := json.Marshal(read.Recap.People)
	want := `[{"name":"Alice","portrait":"/recap/` + token + `/media/people/0","cropX":40,"cropY":30,"cropScale":1.5}]`
	if string(body) != want {
		t.Fatalf("people = %s, want %s: Carol isn't in the cast and Bob has no photo", body, want)
	}

	if rec := getRecapMedia(read.Recap.People[0].Portrait + "?size=medium"); rec.Code != http.StatusOK || rec.Body.String() != "alice medium" {
		t.Errorf("portrait = %d %q, want the medium copy", rec.Code, rec.Body.String())
	}
	for _, path := range []string{
		"/recap/" + token + "/media/people/0",
		"/recap/" + token + "/media/people/0?size=xlarge",
		"/recap/" + token + "/media/people/1?size=medium",
		"/recap/" + token + "/media/people/00?size=medium",
		"/recap/not-a-token/media/people/0?size=medium",
	} {
		if rec := getRecapMedia(path); rec.Code != http.StatusNotFound {
			t.Errorf("%s = %d %q, want 404", path, rec.Code, rec.Body.String())
		}
	}
}

func TestPortraitsDropWhenThePhotoIsGone(t *testing.T) {
	fx, appearance := setupRecapFixture(t)
	photo := fx.givePortrait(t, fx.alice, "alice medium")
	input := fx.recapInput(t, appearance)
	input.ShowsPortraits = true
	token := recapTokenFromURL(t, fx.publishRecap(t, CreateRecapLinkRequest{EventId: fx.event.Id, Recap: input}).URL)

	vbolt.WithWriteTx(fx.db, func(tx *vbolt.Tx) {
		photo.Status = PhotoFailed
		vbolt.Write(tx, ImagesBkt, photo.Id, &photo)
		vbolt.TxCommit(tx)
	})

	if read, _ := fx.readRecap(token); len(read.Recap.People) != 0 {
		t.Errorf("people = %+v, want none once the photo is gone", read.Recap.People)
	}
	if rec := getRecapMedia("/recap/" + token + "/media/people/0?size=medium"); rec.Code != http.StatusNotFound {
		t.Errorf("portrait = %d, want 404", rec.Code)
	}
}

func TestPreviewShowsThePageWithoutMakingALink(t *testing.T) {
	fx, appearance := setupRecapFixture(t)
	photo := fx.addFamilyPhoto(t, fx.familyId, nil)
	fx.attachPhotos(t, appearance.Id, photo.Id)
	clips := fx.threeClips(t, appearance)
	fx.givePortrait(t, fx.alice, "alice medium")
	input := fx.recapWithClips(t, appearance, clips[0].Id, clips[2].Id)
	input.Routines[0].Performances[0].MediaIds = []int{photo.Id}
	input.ShowsPortraits = true
	input.FeaturedClipId = clips[2].Id

	var resp PreviewRecapLinkResponse
	fx.as(t, func(ctx *vbeam.Context) {
		var err error
		if resp, err = PreviewRecapLink(ctx, PreviewRecapLinkRequest{EventId: fx.event.Id, Recap: input}); err != nil {
			t.Fatalf("PreviewRecapLink() error = %v", err)
		}
	})

	if got := strings.Join(highlightTitles(resp.Recap.Highlights), ","); got != "Overture,Finale" {
		t.Errorf("preview highlights = %s, want Overture,Finale", got)
	}
	if !resp.Recap.Highlights[1].Featured {
		t.Error("the featured clip isn't marked in the preview")
	}
	for _, h := range resp.Recap.Highlights {
		if !strings.HasPrefix(h.URL, "/api/photo/") {
			t.Errorf("preview highlight URL = %q, want a signed-in family URL", h.URL)
		}
	}
	media := resp.Recap.Routines[0].Performances[0].Media
	if len(media) != 1 || !strings.HasPrefix(media[0].URL, "/api/photo/") {
		t.Errorf("preview media = %+v, want the photo at its family URL", media)
	}
	if len(resp.Recap.People) != 1 || !strings.HasPrefix(resp.Recap.People[0].Portrait, "/api/photo/") {
		t.Errorf("preview people = %+v, want Alice's portrait at its family URL", resp.Recap.People)
	}

	var links int
	vbolt.WithReadTx(fx.db, func(tx *vbolt.Tx) { links = len(getEventRecapLinks(tx, fx.event.Id)) })
	if links != 0 {
		t.Errorf("event has %d recap links after a preview, want 0", links)
	}
}

func TestPreviewNeedsTheSameAccessAsCreating(t *testing.T) {
	fx, appearance := setupRecapFixture(t)
	_, err := PreviewRecapLink(&vbeam.Context{}, PreviewRecapLinkRequest{EventId: fx.event.Id, Recap: fx.recapInput(t, appearance)})
	if err != ErrAuthFailure {
		t.Errorf("signed-out preview error = %v, want ErrAuthFailure", err)
	}
	if rule, ok := ruleForPath("/rpc/PreviewRecapLink"); ok && strings.HasPrefix(rule.Name, "recap") {
		t.Errorf("preview uses the public recap rule %q, want the signed-in default", rule.Name)
	}
}

func packRecapLinkV6(self *RecapLink, buf *vpack.Buffer) {
	vpack.Version(6, buf)
	vpack.Int(&self.Id, buf)
	vpack.Int(&self.FamilyId, buf)
	vpack.Int(&self.EventId, buf)
	vpack.Int(&self.CreatedBy, buf)
	vpack.String(&self.TokenHash, buf)
	vpack.Time(&self.CreatedAt, buf)
	vpack.Time(&self.ExpiresAt, buf)
	PackPublishedRecap(&self.Recap, buf)
	vpack.Slice(&self.Media, PackRecapMediaPick, buf)
	vpack.Int(&self.PreviewImageId, buf)
	vpack.String(&self.SnapshotLabel, buf)
	vpack.Slice(&self.Clips, PackRecapClipPick, buf)
	vpack.Int(&self.PreviewClipId, buf)
}

func TestRecapLinksFromBeforeShowcaseReadInShowOrderWithNoFraming(t *testing.T) {
	fx, appearance := setupRecapFixture(t)
	clips := fx.threeClips(t, appearance)
	input := fx.recapWithClips(t, appearance, clips[0].Id, clips[1].Id, clips[2].Id)
	resp := fx.publishRecap(t, CreateRecapLinkRequest{EventId: fx.event.Id, Recap: input})
	token := recapTokenFromURL(t, resp.URL)
	vbolt.WithWriteTx(fx.db, func(tx *vbolt.Tx) {
		link := GetRecapLinkById(tx, resp.Link.Id)
		key := vpack.ToBytes(&link.Id, vpack.FInt)
		vbolt.RawMustPut(vbolt.TxRawBucket(tx, RecapLinkBkt.Name), key, vpack.ToBytes(&link, packRecapLinkV6))
		vbolt.TxCommit(tx)
	})

	read, err := fx.readRecap(token)
	if err != nil {
		t.Fatal(err)
	}
	if got := strings.Join(highlightTitles(read.Recap.Highlights), ","); got != "Overture,Duet,Finale" {
		t.Errorf("old link highlights = %s, want show order", got)
	}
	if read.Recap.Cover != nil || len(read.Recap.People) != 0 {
		t.Errorf("old link cover %+v, people %+v; want neither", read.Recap.Cover, read.Recap.People)
	}
}

func TestHighlightsFromASecondVideoFollowTheFirstsInShowOrder(t *testing.T) {
	fx, appearance := setupRecapFixture(t)
	_, first := fx.clippedVideo(t, "act1.mov", appearance.Id,
		CreateVideoClipRequest{StartMs: 1000, EndMs: 2000, PosterMs: 1500, Title: "Act one, early"},
		CreateVideoClipRequest{StartMs: 8000, EndMs: 9000, PosterMs: 8500, Title: "Act one, late"},
	)
	_, second := fx.clippedVideo(t, "act2.mov", appearance.Id,
		CreateVideoClipRequest{StartMs: 500, EndMs: 1500, PosterMs: 1000, Title: "Act two, early"},
	)
	input := fx.recapWithClips(t, appearance, second[0].Id, first[1].Id, first[0].Id)

	token := recapTokenFromURL(t, fx.publishRecap(t, CreateRecapLinkRequest{EventId: fx.event.Id, Recap: input}).URL)

	got := strings.Join(highlightTitles(fx.highlights(t, token)), ",")
	if want := "Act one, early,Act one, late,Act two, early"; got != want {
		t.Errorf("highlight order = %s, want %s", got, want)
	}
}

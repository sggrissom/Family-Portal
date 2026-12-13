package backend

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"testing"
	"time"

	"go.hasen.dev/vbeam"
	"go.hasen.dev/vbolt"
	"go.hasen.dev/vpack"
)

func (fx resultsFixture) clippedVideo(t *testing.T, name string, appearanceId int, clips ...CreateVideoClipRequest) (Image, []VideoClip) {
	t.Helper()
	video := fx.addReadyVideo(t, name, 10000)
	if appearanceId != 0 {
		fx.attachPhotos(t, appearanceId, append(fx.attachedTo(t, appearanceId), video.Id)...)
	}
	var made []VideoClip
	for _, req := range clips {
		req.VideoId = video.Id
		made = append(made, fx.createClip(t, req))
	}
	return video, made
}

func (fx resultsFixture) attachedTo(t *testing.T, appearanceId int) (ids []int) {
	t.Helper()
	vbolt.WithReadTx(fx.db, func(tx *vbolt.Tx) { ids = GetAppearancePhotoIds(tx, appearanceId) })
	return
}

func (fx resultsFixture) recapWithClips(t *testing.T, appearance Appearance, clipIds ...int) RecapInput {
	t.Helper()
	input := fx.recapInput(t, appearance)
	input.Routines[0].Performances[0].ClipIds = clipIds
	return input
}

func (fx resultsFixture) highlights(t *testing.T, token string) []RecapHighlight {
	t.Helper()
	resp, err := fx.readRecap(token)
	if err != nil {
		t.Fatalf("GetRecap() error = %v", err)
	}
	return resp.Recap.Highlights
}

func (fx resultsFixture) finishRender(t *testing.T, clip VideoClip, status ClipRenderStatus, key string) {
	t.Helper()
	vbolt.WithWriteTx(fx.db, func(tx *vbolt.Tx) {
		render, ok := getClipRender(tx, ClipBounds{ClipId: clip.Id, StartMs: clip.StartMs, EndMs: clip.EndMs})
		if !ok {
			t.Fatalf("no render requested for clip %d", clip.Id)
		}
		render.Status, render.Key = status, key
		writeClipRenderTx(tx, &render)
		vbolt.TxCommit(tx)
	})
}

func TestRecapLinkCarriesPickedClipsAsHighlights(t *testing.T) {
	fx, appearance := setupRecapFixture(t)
	_, clips := fx.clippedVideo(t, "show.mov", appearance.Id,
		CreateVideoClipRequest{StartMs: 1000, EndMs: 4000, PosterMs: 2000, Title: "Ava's solo"},
		CreateVideoClipRequest{StartMs: 6000, EndMs: 8000, PosterMs: 7000},
	)

	resp := fx.publishRecap(t, CreateRecapLinkRequest{EventId: fx.event.Id, Recap: fx.recapWithClips(t, appearance, clips[0].Id, clips[1].Id)})
	token := recapTokenFromURL(t, resp.URL)

	body, _ := json.Marshal(fx.highlights(t, token))
	want := `[{"index":0,"url":"/recap/` + token + `/media/highlights/0","title":"Ava's solo","status":"processing","names":[],"durationMs":3000},` +
		`{"index":1,"url":"/recap/` + token + `/media/highlights/1","title":"","status":"processing","names":[],"durationMs":2000}]`
	if string(body) != want {
		t.Fatalf("highlights = %s, want %s", body, want)
	}
	if media := fx.performanceMedia(t, token); len(media) != 0 {
		t.Errorf("performance media = %+v, want none: the whole video wasn't picked", media)
	}

	fx.finishRender(t, clips[0], ClipRenderReady, "renders/ready.mp4")
	if got := fx.highlights(t, token); len(got) != 2 || got[0].Status != RecapVideoReady || got[1].Status != RecapVideoProcessing {
		t.Errorf("after one render = %+v, want the first ready and the second processing", got)
	}
}

func TestHighlightsComeBackInPlayOrder(t *testing.T) {
	fx := setupResultsFixture(t)
	duet := fx.createEntry(t, fx.season.Id, CreateEntryRequest{Name: "Duet", PersonIds: []int{fx.alice.Id}})
	finale := fx.createAppearance(t, fx.event.Id, fx.entry.Id, "2026-02-08")
	opening := fx.createAppearance(t, fx.event.Id, fx.entry.Id, "2026-02-07")
	duetFirst := fx.createAppearance(t, fx.event.Id, duet.Id, "2026-02-07")
	undated := fx.createAppearance(t, fx.event.Id, duet.Id, "")
	clip := func(title string, startMs int) CreateVideoClipRequest {
		return CreateVideoClipRequest{StartMs: startMs, EndMs: startMs + 1000, PosterMs: startMs, Title: title}
	}
	_, finaleClips := fx.clippedVideo(t, "finale.mov", finale.Id, clip("finale", 1000))
	_, openingClips := fx.clippedVideo(t, "opening.mov", opening.Id, clip("opening late", 5000), clip("opening early", 1000))
	_, duetClips := fx.clippedVideo(t, "duet.mov", duetFirst.Id, clip("duet", 500))
	_, undatedClips := fx.clippedVideo(t, "undated.mov", undated.Id, clip("undated", 0))

	perf := func(a Appearance, clips []VideoClip) RecapPerformanceInput {
		current := fx.currentAppearance(t, a.Id)
		var ids []int
		for _, c := range clips {
			ids = append(ids, c.Id)
		}
		return RecapPerformanceInput{AppearanceId: current.Id, Revision: current.Revision, ClipIds: ids}
	}
	input := RecapInput{Routines: []RecapRoutineInput{
		{EntryId: duet.Id, Performances: []RecapPerformanceInput{perf(undated, undatedClips), perf(duetFirst, duetClips)}},
		{EntryId: fx.entry.Id, Performances: []RecapPerformanceInput{perf(finale, finaleClips), perf(opening, openingClips)}},
	}}
	token := recapTokenFromURL(t, fx.publishRecap(t, CreateRecapLinkRequest{EventId: fx.event.Id, Recap: input}).URL)

	var titles []string
	for _, h := range fx.highlights(t, token) {
		titles = append(titles, h.Title)
	}
	want := []string{"duet", "opening early", "opening late", "finale", "undated"}
	if strings.Join(titles, ",") != strings.Join(want, ",") {
		t.Errorf("highlight order = %v, want %v", titles, want)
	}
}

func TestCreateRecapLinkSkipsClipsNotPlayableOnTheirPerformance(t *testing.T) {
	fx, appearance := setupRecapFixture(t)
	window := CreateVideoClipRequest{StartMs: 1000, EndMs: 4000, PosterMs: 2000}
	_, own := fx.clippedVideo(t, "own.mov", appearance.Id, window, CreateVideoClipRequest{StartMs: 8000, EndMs: 9500, PosterMs: 9000})
	sibling := fx.createAppearance(t, fx.event.Id, fx.entry.Id, "")
	_, onSibling := fx.clippedVideo(t, "sibling.mov", sibling.Id, window)
	_, unattached := fx.clippedVideo(t, "loose.mov", 0, window)
	failed, onFailed := fx.clippedVideo(t, "failed.mov", appearance.Id, window)
	vbolt.WithWriteTx(fx.db, func(tx *vbolt.Tx) {
		video := GetImageById(tx, failed.Id)
		video.Status = PhotoFailed
		vbolt.Write(tx, ImagesBkt, video.Id, &video)
		video = GetImageById(tx, own[1].SourceImageId)
		video.DurationMs = 8200
		vbolt.Write(tx, ImagesBkt, video.Id, &video)
		vbolt.TxCommit(tx)
	})

	input := fx.recapWithClips(t, appearance, onSibling[0].Id, own[0].Id, unattached[0].Id, 999999, onFailed[0].Id, own[1].Id, own[0].Id)
	token := recapTokenFromURL(t, fx.publishRecap(t, CreateRecapLinkRequest{EventId: fx.event.Id, Recap: input}).URL)
	if got := fx.highlights(t, token); len(got) != 1 || got[0].Index != 0 {
		t.Errorf("highlights = %+v, want only the playable clip on this performance", got)
	}
}

func TestCreateRecapLinkRefusesAnotherFamilysClip(t *testing.T) {
	fx, appearance := setupRecapFixture(t)
	outsider := fx.outsiderUser(t)
	foreignVideo := fx.addFamilyPhoto(t, outsider.FamilyId, func(image *Image) {
		image.MediaKind, image.Status, image.DurationMs = MediaVideo, PhotoReady, 10000
	})
	var foreign VideoClip
	vbolt.WithWriteTx(fx.db, func(tx *vbolt.Tx) {
		foreign = VideoClip{Id: vbolt.NextIntId(tx, VideoClipBkt), FamilyId: outsider.FamilyId, SourceImageId: foreignVideo.Id, StartMs: 0, EndMs: 2000, PosterMs: 1000}
		writeVideoClipTx(tx, foreign)
		vbolt.TxCommit(tx)
	})
	_, err := callAs(t, fx, CreateRecapLink, CreateRecapLinkRequest{EventId: fx.event.Id, Recap: fx.recapWithClips(t, appearance, foreign.Id)})
	if err != ErrRecapMediaNotHere {
		t.Errorf("CreateRecapLink() error = %v, want %v", err, ErrRecapMediaNotHere)
	}
}

func TestPickingAClipLeavesItsWholeVideoUpToTheSender(t *testing.T) {
	fx, appearance := setupRecapFixture(t)
	video, clips := fx.clippedVideo(t, "both.mov", appearance.Id, CreateVideoClipRequest{StartMs: 1000, EndMs: 4000, PosterMs: 2000})
	input := fx.recapWithClips(t, appearance, clips[0].Id)
	input.Routines[0].Performances[0].MediaIds = []int{video.Id}
	token := recapTokenFromURL(t, fx.publishRecap(t, CreateRecapLinkRequest{EventId: fx.event.Id, Recap: input}).URL)

	media, highlights := fx.performanceMedia(t, token), fx.highlights(t, token)
	if len(media) != 1 || media[0].Kind != RecapMediaVideo || len(highlights) != 1 {
		t.Errorf("media = %+v, highlights = %+v; want the whole video and its clip", media, highlights)
	}
}

func TestLaterClipEditsLeaveAPublishedLinkAsItWas(t *testing.T) {
	fx, appearance := setupRecapFixture(t)
	store := useRecapMediaStore(t)
	_, clips := fx.clippedVideo(t, "edited.mov", appearance.Id, CreateVideoClipRequest{StartMs: 1000, EndMs: 4000, PosterMs: 2000, Title: "Entrance"})
	clip := clips[0]
	token := recapTokenFromURL(t, fx.publishRecap(t, CreateRecapLinkRequest{EventId: fx.event.Id, Recap: fx.recapWithClips(t, appearance, clip.Id)}).URL)
	putMediaObject(t, store, "renders/entrance.mp4", "frozen stretch")
	fx.finishRender(t, clip, ClipRenderReady, "renders/entrance.mp4")

	if _, err := callAs(t, fx, UpdateVideoClip, UpdateVideoClipRequest{
		Id: clip.Id, Revision: clip.Revision, StartMs: 0, EndMs: 9000, PosterMs: 5000, Title: "Whole act",
	}); err != nil {
		t.Fatal(err)
	}

	highlights := fx.highlights(t, token)
	if len(highlights) != 1 || highlights[0].Title != "Entrance" || highlights[0].Status != RecapVideoReady {
		t.Fatalf("highlights after edit = %+v, want the frozen title, still ready", highlights)
	}
	playback, err := readRecapHighlight(token, 0)
	if err != nil {
		t.Fatal(err)
	}
	if got := fetchSigned(t, store, playback.PlaybackUrl); got != "frozen stretch" {
		t.Errorf("playback after edit = %q, want the frozen stretch's render", got)
	}
}

func readRecapHighlight(token string, index int) (resp GetRecapVideoPlaybackResponse, err error) {
	vbolt.WithReadTx(appDb, func(tx *vbolt.Tx) {
		resp, err = GetRecapHighlightPlayback(&vbeam.Context{Tx: tx}, GetRecapHighlightPlaybackRequest{Token: token, Index: index})
	})
	return
}

func fetchSigned(t *testing.T, store *localMediaStore, url string) string {
	t.Helper()
	rec := httptest.NewRecorder()
	store.serveObject(rec, httptest.NewRequest(http.MethodGet, url, nil))
	if rec.Code != http.StatusOK {
		t.Fatalf("signed URL = %d", rec.Code)
	}
	return rec.Body.String()
}

func (fx resultsFixture) giveClipPoster(t *testing.T, store *localMediaStore, clip VideoClip, body string) {
	t.Helper()
	key := "clips/poster-" + body + ".jpg"
	putMediaObject(t, store, key, body)
	vbolt.WithWriteTx(fx.db, func(tx *vbolt.Tx) {
		var current VideoClip
		vbolt.Read(tx, VideoClipBkt, clip.Id, &current)
		current.ThumbKey, current.ThumbMs = key, current.PosterMs
		writeVideoClipTx(tx, current)
		vbolt.TxCommit(tx)
	})
}

func TestHighlightPlaybackSignsOnlyTheRenderedFile(t *testing.T) {
	fx, appearance := setupRecapFixture(t)
	store := useRecapMediaStore(t)
	video, clips := fx.clippedVideo(t, "signed.mov", appearance.Id, CreateVideoClipRequest{StartMs: 1000, EndMs: 4000, PosterMs: 2000})
	putMediaObject(t, store, video.PlaybackKey, "whole video")
	resp := fx.publishRecap(t, CreateRecapLinkRequest{EventId: fx.event.Id, ExpiresInDays: 1, Recap: fx.recapWithClips(t, appearance, clips[0].Id)})
	token := recapTokenFromURL(t, resp.URL)

	processing, err := readRecapHighlight(token, 0)
	if err != nil || processing.Status != RecapVideoProcessing || processing.PlaybackUrl != "" {
		t.Fatalf("before rendering = %+v, %v; want processing with no URL", processing, err)
	}

	putMediaObject(t, store, "renders/signed.mp4", "rendered stretch")
	fx.finishRender(t, clips[0], ClipRenderReady, "renders/signed.mp4")
	before := time.Now()
	playback, err := readRecapHighlight(token, 0)
	if err != nil || playback.Status != RecapVideoReady || !strings.HasPrefix(playback.MimeType, "video/mp4") {
		t.Fatalf("playback = %+v, %v", playback, err)
	}
	if got := fetchSigned(t, store, playback.PlaybackUrl); got != "rendered stretch" {
		t.Errorf("playback URL serves %q, want the rendered stretch", got)
	}
	if playback.ExpiresAt.After(before.Add(15*time.Minute + time.Second)) {
		t.Errorf("playback expires at %v, want within 15 minutes", playback.ExpiresAt)
	}

	linkEnds := time.Now().Add(5 * time.Minute)
	vbolt.WithWriteTx(fx.db, func(tx *vbolt.Tx) {
		link := GetRecapLinkById(tx, resp.Link.Id)
		link.ExpiresAt = linkEnds
		writeRecapLinkTx(tx, &link)
		vbolt.TxCommit(tx)
	})
	if playback, _ := readRecapHighlight(token, 0); playback.ExpiresAt.After(linkEnds) {
		t.Errorf("playback expires at %v, after the link's end %v", playback.ExpiresAt, linkEnds)
	}
}

func TestHighlightPosterIsTheFrozenFrame(t *testing.T) {
	fx, appearance := setupRecapFixture(t)
	store := useRecapMediaStore(t)
	_, clips := fx.clippedVideo(t, "poster.mov", appearance.Id, CreateVideoClipRequest{StartMs: 1000, EndMs: 4000, PosterMs: 2000})
	fx.giveClipPoster(t, store, clips[0], "frozen")
	token := recapTokenFromURL(t, fx.publishRecap(t, CreateRecapLinkRequest{EventId: fx.event.Id, Recap: fx.recapWithClips(t, appearance, clips[0].Id)}).URL)

	url := fx.highlights(t, token)[0].URL
	for _, path := range []string{url, url + "?size=medium"} {
		rec := getRecapMedia(path)
		if rec.Code != http.StatusOK || rec.Body.String() != "frozen" || rec.Header().Get("Cache-Control") != "no-store" {
			t.Errorf("%s = %d %q %q", path, rec.Code, rec.Header().Get("Cache-Control"), rec.Body.String())
		}
	}

	clip := fx.currentClip(t, clips[0].Id)
	if _, err := callAs(t, fx, UpdateVideoClip, UpdateVideoClipRequest{
		Id: clip.Id, Revision: clip.Revision, StartMs: clip.StartMs, EndMs: clip.EndMs, PosterMs: 3000,
	}); err != nil {
		t.Fatal(err)
	}
	fx.giveClipPoster(t, store, clips[0], "moved")
	unknown := getRecapMedia("/recap/0123456789abcdef0123456789abcdef/media/highlights/0")
	if rec := getRecapMedia(url); rec.Code != http.StatusNotFound || rec.Body.String() != unknown.Body.String() {
		t.Errorf("poster after it moved, before its still = %d %q, want the same 404 as an unknown link", rec.Code, rec.Body.String())
	}

	putMediaObject(t, store, "renders/still.jpg", "frozen still")
	fx.finishStill(t, clips[0].Id, 2000, ClipRenderReady, "renders/still.jpg")
	for _, path := range []string{url, url + "?size=medium"} {
		if rec := getRecapMedia(path); rec.Code != http.StatusOK || rec.Body.String() != "frozen still" || rec.Header().Get("Content-Type") != "image/jpeg" {
			t.Errorf("%s after its still = %d %q, want the frozen still", path, rec.Code, rec.Body.String())
		}
	}
}

func (fx resultsFixture) finishStill(t *testing.T, clipId, posterMs int, status ClipRenderStatus, key string) {
	t.Helper()
	vbolt.WithWriteTx(fx.db, func(tx *vbolt.Tx) {
		render, ok := getClipRender(tx, clipStill(clipId, posterMs))
		if !ok {
			t.Fatalf("no still requested for clip %d at %dms", clipId, posterMs)
		}
		render.Status, render.Key = status, key
		writeClipRenderTx(tx, &render)
		vbolt.TxCommit(tx)
	})
}

func (fx resultsFixture) currentClip(t *testing.T, id int) VideoClip {
	t.Helper()
	for _, clip := range fx.listClips(t, fx.attachedVideoOf(t, id)) {
		if clip.Id == id {
			return clip
		}
	}
	t.Fatalf("clip %d not listed", id)
	return VideoClip{}
}

func (fx resultsFixture) attachedVideoOf(t *testing.T, clipId int) int {
	t.Helper()
	var clip VideoClip
	vbolt.WithReadTx(fx.db, func(tx *vbolt.Tx) { vbolt.Read(tx, VideoClipBkt, clipId, &clip) })
	return clip.SourceImageId
}

func TestHighlightsDropOutWithTheirRecords(t *testing.T) {
	fx, appearance := setupRecapFixture(t)
	store := useRecapMediaStore(t)
	window := CreateVideoClipRequest{StartMs: 1000, EndMs: 4000, PosterMs: 2000}
	_, kept := fx.clippedVideo(t, "kept.mov", appearance.Id, window)
	_, deletedClip := fx.clippedVideo(t, "clip-deleted.mov", appearance.Id, window)
	deletedVideo, onDeletedVideo := fx.clippedVideo(t, "video-deleted.mov", appearance.Id, window)
	detached, onDetached := fx.clippedVideo(t, "detached.mov", appearance.Id, window)
	_, failedRender := fx.clippedVideo(t, "render-failed.mov", appearance.Id, window)
	all := []VideoClip{kept[0], deletedClip[0], onDeletedVideo[0], onDetached[0], failedRender[0]}
	ids := []int{}
	for _, clip := range all {
		ids = append(ids, clip.Id)
	}
	token := recapTokenFromURL(t, fx.publishRecap(t, CreateRecapLinkRequest{EventId: fx.event.Id, Recap: fx.recapWithClips(t, appearance, ids...)}).URL)
	for i, clip := range all {
		fx.giveClipPoster(t, store, clip, "poster"+strings.Repeat("x", i))
		fx.finishRender(t, clip, ClipRenderReady, "renders/r"+strings.Repeat("x", i)+".mp4")
		putMediaObject(t, store, "renders/r"+strings.Repeat("x", i)+".mp4", "render")
	}
	if got := fx.highlights(t, token); len(got) != 5 {
		t.Fatalf("before: %d highlights, want 5", len(got))
	}

	if _, err := callAs(t, fx, DeleteVideoClip, DeleteVideoClipRequest{Id: deletedClip[0].Id, Revision: deletedClip[0].Revision}); err != nil {
		t.Fatal(err)
	}
	if _, err := callAs(t, fx, DeletePhoto, DeletePhotoRequest{Id: deletedVideo.Id}); err != nil {
		t.Fatal(err)
	}
	remaining := []int{}
	for _, id := range fx.attachedTo(t, appearance.Id) {
		if id != detached.Id {
			remaining = append(remaining, id)
		}
	}
	fx.attachPhotos(t, appearance.Id, remaining...)
	fx.finishRender(t, failedRender[0], ClipRenderFailed, "")

	highlights := fx.highlights(t, token)
	if len(highlights) != 1 || highlights[0].Index != 0 {
		t.Fatalf("after = %+v, want only the kept clip", highlights)
	}
	unknown := getRecapMedia("/recap/0123456789abcdef0123456789abcdef/media/highlights/0")
	for i := 1; i < len(all); i++ {
		if rec := getRecapMedia(recapHighlightURL(token, i)); rec.Code != http.StatusNotFound || rec.Body.String() != unknown.Body.String() {
			t.Errorf("poster %d = %d %q, want the unknown link's 404", i, rec.Code, rec.Body.String())
		}
		if _, err := readRecapHighlight(token, i); err != ErrRecapUnavailable {
			t.Errorf("playback %d: error = %v, want %v", i, err, ErrRecapUnavailable)
		}
	}
	for name, index := range map[string]int{"past the end": len(all), "before the start": -1} {
		if _, err := readRecapHighlight(token, index); err != ErrRecapUnavailable {
			t.Errorf("%s: error = %v, want %v", name, err, ErrRecapUnavailable)
		}
	}
}

func TestHighlightsStopWithTheirLink(t *testing.T) {
	fx, appearance := setupRecapFixture(t)
	store := useRecapMediaStore(t)
	_, clips := fx.clippedVideo(t, "link.mov", appearance.Id, CreateVideoClipRequest{StartMs: 1000, EndMs: 4000, PosterMs: 2000})
	fx.giveClipPoster(t, store, clips[0], "poster")
	revoked := fx.publishRecap(t, CreateRecapLinkRequest{EventId: fx.event.Id, Recap: fx.recapWithClips(t, appearance, clips[0].Id)})
	expiring := fx.publishRecap(t, CreateRecapLinkRequest{EventId: fx.event.Id, ExpiresInDays: 7, Recap: fx.recapWithClips(t, appearance, clips[0].Id)})
	putMediaObject(t, store, "renders/link.mp4", "render")
	fx.finishRender(t, clips[0], ClipRenderReady, "renders/link.mp4")
	tokens := map[string]string{"revoked": recapTokenFromURL(t, revoked.URL), "expired": recapTokenFromURL(t, expiring.URL)}
	for name, token := range tokens {
		if rec := getRecapMedia(recapHighlightURL(token, 0)); rec.Code != http.StatusOK {
			t.Fatalf("%s poster while live = %d", name, rec.Code)
		}
		if _, err := readRecapHighlight(token, 0); err != nil {
			t.Fatalf("%s playback while live: %v", name, err)
		}
	}

	if _, err := callAs(t, fx, RevokeRecapLink, RevokeRecapLinkRequest{Id: revoked.Link.Id}); err != nil {
		t.Fatal(err)
	}
	vbolt.WithWriteTx(fx.db, func(tx *vbolt.Tx) {
		link := GetRecapLinkById(tx, expiring.Link.Id)
		link.ExpiresAt = time.Now().Add(-time.Minute)
		writeRecapLinkTx(tx, &link)
		vbolt.TxCommit(tx)
	})
	unknown := getRecapMedia("/recap/0123456789abcdef0123456789abcdef/media/highlights/0")
	for name, token := range tokens {
		if rec := getRecapMedia(recapHighlightURL(token, 0)); rec.Code != http.StatusNotFound || rec.Body.String() != unknown.Body.String() {
			t.Errorf("%s poster = %d %q, want the unknown link's 404", name, rec.Code, rec.Body.String())
		}
		if _, err := readRecapHighlight(token, 0); err != ErrRecapUnavailable {
			t.Errorf("%s playback: error = %v, want %v", name, err, ErrRecapUnavailable)
		}
	}
}

func TestLiveLinksKeepTheirRendersThroughCleanup(t *testing.T) {
	fx, appearance := setupRecapFixture(t)
	store := useRecapMediaStore(t)
	_, clips := fx.clippedVideo(t, "cleanup.mov", appearance.Id, CreateVideoClipRequest{StartMs: 1000, EndMs: 4000, PosterMs: 2000})
	resp := fx.publishRecap(t, CreateRecapLinkRequest{EventId: fx.event.Id, Recap: fx.recapWithClips(t, appearance, clips[0].Id)})
	token := recapTokenFromURL(t, resp.URL)
	putMediaObject(t, store, "renders/cleanup.mp4", "render")
	fx.finishRender(t, clips[0], ClipRenderReady, "renders/cleanup.mp4")

	sweepMedia(fx.db, store, time.Now())
	if _, err := readRecapHighlight(token, 0); err != nil {
		t.Fatalf("playback after cleanup while the link is live: %v", err)
	}

	_, other := fx.clippedVideo(t, "expiring.mov", appearance.Id, CreateVideoClipRequest{StartMs: 1000, EndMs: 4000, PosterMs: 2000})
	expiring := fx.publishRecap(t, CreateRecapLinkRequest{EventId: fx.event.Id, ExpiresInDays: 7, Recap: fx.recapWithClips(t, appearance, other[0].Id)})
	vbolt.WithWriteTx(fx.db, func(tx *vbolt.Tx) {
		link := GetRecapLinkById(tx, expiring.Link.Id)
		link.ExpiresAt = time.Now().Add(-time.Minute)
		writeRecapLinkTx(tx, &link)
		vbolt.TxCommit(tx)
	})
	if result := sweepMedia(fx.db, store, time.Now()); result.RendersReleased != 2 {
		t.Errorf("cleanup released %d renders once a link expired, want its stretch and still", result.RendersReleased)
	}

	if _, err := callAs(t, fx, RevokeRecapLink, RevokeRecapLinkRequest{Id: resp.Link.Id}); err != nil {
		t.Fatal(err)
	}
	if result := sweepMedia(fx.db, store, time.Now()); result.RendersReleased != 2 {
		t.Errorf("cleanup released %d renders once the link was revoked, want its stretch and still", result.RendersReleased)
	}
}

func packRecapLinkV4(self *RecapLink, buf *vpack.Buffer) {
	vpack.Version(4, buf)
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
}

func TestRecapLinksFromBeforeClipsReadWithNoHighlights(t *testing.T) {
	fx, appearance := setupRecapFixture(t)
	resp := fx.publishRecap(t, CreateRecapLinkRequest{EventId: fx.event.Id, Recap: fx.recapInput(t, appearance)})
	token := recapTokenFromURL(t, resp.URL)
	vbolt.WithWriteTx(fx.db, func(tx *vbolt.Tx) {
		link := GetRecapLinkById(tx, resp.Link.Id)
		key := vpack.ToBytes(&link.Id, vpack.FInt)
		vbolt.RawMustPut(vbolt.TxRawBucket(tx, RecapLinkBkt.Name), key, vpack.ToBytes(&link, packRecapLinkV4))
		vbolt.TxCommit(tx)
	})
	if got := fx.highlights(t, token); got == nil || len(got) != 0 {
		t.Errorf("old link highlights = %#v, want an empty list", got)
	}
}

func TestOlderAppsCreateLinksWithoutClipIds(t *testing.T) {
	fx, appearance := setupRecapFixture(t)
	current := fx.currentAppearance(t, appearance.Id)
	body := `{"showsNames":true,"isSnapshot":false,"mediaIds":[],"previewMediaId":0,"routines":[{"entryId":` +
		strconv.Itoa(fx.entry.Id) + `,"performances":[{"appearanceId":` + strconv.Itoa(current.Id) + `,"revision":` + strconv.Itoa(current.Revision) + `,"mediaIds":[]}]}]}`
	var input RecapInput
	if err := json.Unmarshal([]byte(body), &input); err != nil {
		t.Fatal(err)
	}
	token := recapTokenFromURL(t, fx.publishRecap(t, CreateRecapLinkRequest{EventId: fx.event.Id, Recap: input}).URL)
	if got := fx.highlights(t, token); len(got) != 0 {
		t.Errorf("highlights = %+v, want none", got)
	}
}

func TestHighlightPlaybackIsRateLimited(t *testing.T) {
	if rule, ok := ruleForPath("/rpc/GetRecapHighlightPlayback"); !ok || rule.Name != rateRuleRecapPlayback.Name {
		t.Errorf("ruleForPath(highlight playback) = %+v, %v; want the recap-playback rule", rule, ok)
	}
	path := recapHighlightURL("0123456789abcdef0123456789abcdef", 2)
	if got := redactRecapPath(path); got != "/recap/[redacted]/media/highlights/2" {
		t.Errorf("redactRecapPath(highlight) = %q", got)
	}
	if rule, ok := ruleForPath(path); !ok || rule.Name != rateRuleRecapMedia.Name {
		t.Errorf("ruleForPath(highlight poster) = %+v, %v; want the recap-media rule", rule, ok)
	}
}

func highlightNames(highlights []RecapHighlight) (names [][]string) {
	for _, h := range highlights {
		names = append(names, h.Names)
	}
	return
}

func TestHighlightsNameTheCastTaggedOnEachClip(t *testing.T) {
	fx, appearance := setupRecapFixture(t)
	_, clips := fx.clippedVideo(t, "show.mov", appearance.Id,
		CreateVideoClipRequest{StartMs: 1000, EndMs: 2000, PosterMs: 1500, PersonIds: []int{fx.bob.Id, fx.alice.Id}},
		CreateVideoClipRequest{StartMs: 3000, EndMs: 4000, PosterMs: 3500, PersonIds: []int{fx.carol.Id}},
		CreateVideoClipRequest{StartMs: 5000, EndMs: 6000, PosterMs: 5500},
		CreateVideoClipRequest{StartMs: 7000, EndMs: 8000, PosterMs: 7500, PersonIds: []int{fx.alice.Id, fx.carol.Id}},
	)
	input := fx.recapWithClips(t, appearance, clips[0].Id, clips[1].Id, clips[2].Id, clips[3].Id)
	token := recapTokenFromURL(t, fx.publishRecap(t, CreateRecapLinkRequest{EventId: fx.event.Id, Recap: input}).URL)

	body, _ := json.Marshal(highlightNames(fx.highlights(t, token)))
	if want := `[["Bob","Alice"],[],[],["Alice"]]`; string(body) != want {
		t.Errorf("highlight names = %s, want %s: Carol isn't in the cast, untagged clips name no one", body, want)
	}
}

func TestHighlightsNameNoOneWhenNamesAreHidden(t *testing.T) {
	fx, appearance := setupRecapFixture(t)
	_, clips := fx.clippedVideo(t, "show.mov", appearance.Id,
		CreateVideoClipRequest{StartMs: 1000, EndMs: 2000, PosterMs: 1500, PersonIds: []int{fx.alice.Id}},
	)
	input := fx.recapWithClips(t, appearance, clips[0].Id)
	input.ShowsNames = false
	token := recapTokenFromURL(t, fx.publishRecap(t, CreateRecapLinkRequest{EventId: fx.event.Id, Recap: input}).URL)

	body, _ := json.Marshal(highlightNames(fx.highlights(t, token)))
	if want := `[[]]`; string(body) != want {
		t.Errorf("highlight names = %s, want %s", body, want)
	}
}

func TestLaterTagChangesLeaveAPublishedLinksNamesAsTheyWere(t *testing.T) {
	fx, appearance := setupRecapFixture(t)
	_, clips := fx.clippedVideo(t, "show.mov", appearance.Id,
		CreateVideoClipRequest{StartMs: 1000, EndMs: 2000, PosterMs: 1500, PersonIds: []int{fx.alice.Id}},
	)
	clip := clips[0]
	token := recapTokenFromURL(t, fx.publishRecap(t, CreateRecapLinkRequest{EventId: fx.event.Id, Recap: fx.recapWithClips(t, appearance, clip.Id)}).URL)

	if _, err := callAs(t, fx, UpdateVideoClip, UpdateVideoClipRequest{
		Id: clip.Id, Revision: clip.Revision, StartMs: clip.StartMs, EndMs: clip.EndMs, PosterMs: clip.PosterMs, PersonIds: []int{fx.bob.Id},
	}); err != nil {
		t.Fatal(err)
	}
	vbolt.WithWriteTx(fx.db, func(tx *vbolt.Tx) {
		person := GetPersonById(tx, fx.alice.Id)
		person.Name = "Alicia"
		vbolt.Write(tx, PeopleBkt, person.Id, &person)
		vbolt.TxCommit(tx)
	})

	body, _ := json.Marshal(highlightNames(fx.highlights(t, token)))
	if want := `[["Alice"]]`; string(body) != want {
		t.Errorf("highlight names after retagging = %s, want %s", body, want)
	}
}

func packRecapClipPickV1(self *RecapClipPick, buf *vpack.Buffer) {
	vpack.Version(1, buf)
	vpack.Int(&self.Routine, buf)
	vpack.Int(&self.Performance, buf)
	vpack.Int(&self.AppearanceId, buf)
	vpack.Int(&self.ClipId, buf)
	vpack.Int(&self.StartMs, buf)
	vpack.Int(&self.EndMs, buf)
	vpack.Int(&self.PosterMs, buf)
	vpack.String(&self.Title, buf)
}

func TestClipPicksFromBeforeNamesReadWithNone(t *testing.T) {
	fx, appearance := setupRecapFixture(t)
	_, clips := fx.clippedVideo(t, "show.mov", appearance.Id,
		CreateVideoClipRequest{StartMs: 1000, EndMs: 2000, PosterMs: 1500, Title: "Bow", PersonIds: []int{fx.alice.Id}},
	)
	pick := RecapClipPick{Routine: 1, Performance: 2, AppearanceId: appearance.Id, ClipId: clips[0].Id, StartMs: 1000, EndMs: 2000, PosterMs: 1500, Title: "Bow"}
	decoded := vpack.FromBytes(vpack.ToBytes(&pick, packRecapClipPickV1), PackRecapClipPick)
	if decoded == nil || decoded.Title != "Bow" || decoded.PosterMs != 1500 || len(decoded.Names) != 0 {
		t.Errorf("old pick decoded as %+v, want its fields and no names", decoded)
	}
}

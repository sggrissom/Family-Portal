package backend

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"go.hasen.dev/vbeam"
	"go.hasen.dev/vbolt"
	"go.hasen.dev/vpack"
)

func (fx resultsFixture) attachPhotos(t *testing.T, appearanceId int, photoIds ...int) {
	t.Helper()
	fx.as(t, func(ctx *vbeam.Context) {
		if _, err := SetAppearancePhotos(ctx, SetAppearancePhotosRequest{AppearanceId: appearanceId, PhotoIds: photoIds}); err != nil {
			t.Fatalf("SetAppearancePhotos() error = %v", err)
		}
	})
}

func (fx resultsFixture) recapWithMedia(t *testing.T, appearance Appearance, mediaIds ...int) RecapInput {
	t.Helper()
	input := fx.recapInput(t, appearance)
	input.Routines[0].Performances[0].MediaIds = mediaIds
	return input
}

func getRecapMedia(path string) *httptest.ResponseRecorder {
	req := httptest.NewRequest(http.MethodGet, path, nil)
	req.Header.Set("Accept", "image/avif,image/webp,*/*")
	rec := httptest.NewRecorder()
	recapMediaHandler().ServeHTTP(rec, req)
	return rec
}

func (fx resultsFixture) performanceMedia(t *testing.T, token string) []RecapMedia {
	t.Helper()
	resp, err := fx.readRecap(token)
	if err != nil {
		t.Fatalf("GetRecap() error = %v", err)
	}
	return resp.Recap.Routines[0].Performances[0].Media
}

func TestRecapLinkServesThePickedPhotosSignedOut(t *testing.T) {
	fx, appearance := setupRecapFixture(t)
	picked := fx.addFamilyPhoto(t, fx.familyId, nil)
	unpicked := fx.addFamilyPhoto(t, fx.familyId, nil)
	writeVariantFiles(t, picked, map[string]string{"xlarge_jpeg": "picked xlarge", "original": "camera bytes"})
	writeVariantFiles(t, unpicked, map[string]string{"xlarge_jpeg": "unpicked xlarge"})
	fx.attachPhotos(t, appearance.Id, picked.Id, unpicked.Id)

	resp := fx.publishRecap(t, CreateRecapLinkRequest{EventId: fx.event.Id, Recap: fx.recapWithMedia(t, appearance, picked.Id)})
	token := recapTokenFromURL(t, resp.URL)

	media := fx.performanceMedia(t, token)
	body, _ := json.Marshal(media)
	want := `[{"kind":"photo","url":"/recap/` + token + `/media/0","index":0}]`
	if string(body) != want {
		t.Fatalf("performance media = %s, want %s", body, want)
	}

	rec := getRecapMedia(media[0].URL)
	if rec.Code != http.StatusOK || rec.Body.String() != "picked xlarge" || rec.Header().Get("Content-Type") != "image/jpeg" {
		t.Errorf("photo = %d %q %q", rec.Code, rec.Header().Get("Content-Type"), rec.Body.String())
	}
	for header, want := range map[string]string{
		"Cache-Control":   "no-store",
		"Referrer-Policy": "no-referrer",
		"X-Robots-Tag":    "noindex, nofollow, noarchive",
	} {
		if got := rec.Header().Get(header); got != want {
			t.Errorf("%s = %q, want %q", header, got, want)
		}
	}

	for _, path := range []string{
		"/recap/" + token + "/media/1",
		"/recap/" + token + "/media/01",
		"/recap/" + token + "/media/-1",
		"/recap/" + token + "/media/0/original",
		"/recap/not-a-token/media/0",
	} {
		if rec := getRecapMedia(path); rec.Code != http.StatusNotFound {
			t.Errorf("%s = %d %q, want 404", path, rec.Code, rec.Body.String())
		}
	}
}

func TestCreateRecapLinkSkipsPicksNoLongerOnTheirPerformance(t *testing.T) {
	fx, appearance := setupRecapFixture(t)
	own := fx.addFamilyPhoto(t, fx.familyId, nil)
	failed := fx.addVideo(t, PhotoFailed)
	fx.attachPhotos(t, appearance.Id, own.Id, failed.Id)

	sibling := fx.createAppearance(t, fx.event.Id, fx.entry.Id, "")
	onSibling := fx.addFamilyPhoto(t, fx.familyId, nil)
	fx.attachPhotos(t, sibling.Id, onSibling.Id)

	otherEvent := fx.createEvent(t, fx.season.Id, "Other", "", "2026-03-01")
	elsewhere := fx.createAppearance(t, otherEvent.Id, fx.entry.Id, "")
	onOtherEvent := fx.addFamilyPhoto(t, fx.familyId, nil)
	fx.attachPhotos(t, elsewhere.Id, onOtherEvent.Id)

	unattached := fx.addFamilyPhoto(t, fx.familyId, nil)

	input := fx.recapWithMedia(t, appearance, onSibling.Id, own.Id, onOtherEvent.Id, unattached.Id, 999999, failed.Id, own.Id)
	token := recapTokenFromURL(t, fx.publishRecap(t, CreateRecapLinkRequest{EventId: fx.event.Id, Recap: input}).URL)
	media := fx.performanceMedia(t, token)
	if len(media) != 1 || media[0].URL != recapMediaURL(token, 0) {
		t.Errorf("performance media = %+v, want only its own photo at index 0", media)
	}
}

func TestCreateRecapLinkRefusesAnotherFamilysPhoto(t *testing.T) {
	fx, appearance := setupRecapFixture(t)
	foreign := fx.addFamilyPhoto(t, fx.outsiderUser(t).FamilyId, nil)
	fx.as(t, func(ctx *vbeam.Context) {
		req := CreateRecapLinkRequest{EventId: fx.event.Id, Recap: fx.recapWithMedia(t, appearance, foreign.Id)}
		if _, err := CreateRecapLink(ctx, req); err != ErrRecapMediaNotHere {
			t.Errorf("CreateRecapLink() error = %v, want %v", err, ErrRecapMediaNotHere)
		}
	})
	if strings.Contains(ErrRecapMediaNotHere.Error(), "performance") {
		t.Errorf("refusal %q should cover event media too", ErrRecapMediaNotHere)
	}
}

func TestRecapPhotosStopWithTheirLink(t *testing.T) {
	fx, appearance := setupRecapFixture(t)
	photo := fx.addFamilyPhoto(t, fx.familyId, nil)
	writeVariantFiles(t, photo, map[string]string{"xlarge_jpeg": "xlarge"})
	fx.attachPhotos(t, appearance.Id, photo.Id)

	revoked := fx.publishRecap(t, CreateRecapLinkRequest{EventId: fx.event.Id, Recap: fx.recapWithMedia(t, appearance, photo.Id)})
	expiring := fx.publishRecap(t, CreateRecapLinkRequest{EventId: fx.event.Id, ExpiresInDays: 7, Recap: fx.recapWithMedia(t, appearance, photo.Id)})
	revokedPath := fx.performanceMedia(t, recapTokenFromURL(t, revoked.URL))[0].URL
	expiringPath := fx.performanceMedia(t, recapTokenFromURL(t, expiring.URL))[0].URL
	for _, path := range []string{revokedPath, expiringPath} {
		if rec := getRecapMedia(path); rec.Code != http.StatusOK {
			t.Fatalf("%s while live = %d", path, rec.Code)
		}
	}

	fx.as(t, func(ctx *vbeam.Context) {
		if _, err := RevokeRecapLink(ctx, RevokeRecapLinkRequest{Id: revoked.Link.Id}); err != nil {
			t.Fatalf("RevokeRecapLink() error = %v", err)
		}
	})
	vbolt.WithWriteTx(fx.db, func(tx *vbolt.Tx) {
		link := GetRecapLinkById(tx, expiring.Link.Id)
		link.ExpiresAt = time.Now().Add(-time.Minute)
		writeRecapLinkTx(tx, &link)
		vbolt.TxCommit(tx)
	})

	unknown := getRecapMedia("/recap/0123456789abcdef0123456789abcdef/media/0")
	for name, path := range map[string]string{"revoked": revokedPath, "expired": expiringPath} {
		rec := getRecapMedia(path)
		if rec.Code != unknown.Code || rec.Body.String() != unknown.Body.String() {
			t.Errorf("%s = %d %q, want the unknown token's %d %q", name, rec.Code, rec.Body.String(), unknown.Code, unknown.Body.String())
		}
	}
	if unknown.Code != http.StatusNotFound {
		t.Errorf("unknown token = %d, want 404", unknown.Code)
	}
}

func TestRecapPhotosFollowTheRecordsAsTheyAreNow(t *testing.T) {
	fx, appearance := setupRecapFixture(t)
	kept := fx.addFamilyPhoto(t, fx.familyId, nil)
	detached := fx.addFamilyPhoto(t, fx.familyId, nil)
	deleted := fx.addFamilyPhoto(t, fx.familyId, nil)
	for _, photo := range []Image{kept, detached, deleted} {
		writeVariantFiles(t, photo, map[string]string{"xlarge_jpeg": "xlarge"})
	}
	fx.attachPhotos(t, appearance.Id, kept.Id, detached.Id, deleted.Id)

	resp := fx.publishRecap(t, CreateRecapLinkRequest{EventId: fx.event.Id, Recap: fx.recapWithMedia(t, appearance, kept.Id, detached.Id, deleted.Id)})
	token := recapTokenFromURL(t, resp.URL)
	if media := fx.performanceMedia(t, token); len(media) != 3 {
		t.Fatalf("before: %d media, want 3", len(media))
	}

	fx.attachPhotos(t, appearance.Id, kept.Id, deleted.Id)
	fx.as(t, func(ctx *vbeam.Context) {
		if _, err := DeletePhoto(ctx, DeletePhotoRequest{Id: deleted.Id}); err != nil {
			t.Fatalf("DeletePhoto() error = %v", err)
		}
	})

	media := fx.performanceMedia(t, token)
	if len(media) != 1 || media[0].URL != recapMediaURL(token, 0) {
		t.Errorf("after = %+v, want only the kept photo", media)
	}
	for i, want := range []int{http.StatusOK, http.StatusNotFound, http.StatusNotFound} {
		if rec := getRecapMedia(recapMediaURL(token, i)); rec.Code != want {
			t.Errorf("media %d = %d, want %d", i, rec.Code, want)
		}
	}
}

func packRecapLinkV1(self *RecapLink, buf *vpack.Buffer) {
	vpack.Version(1, buf)
	vpack.Int(&self.Id, buf)
	vpack.Int(&self.FamilyId, buf)
	vpack.Int(&self.EventId, buf)
	vpack.Int(&self.CreatedBy, buf)
	vpack.String(&self.TokenHash, buf)
	vpack.Time(&self.CreatedAt, buf)
	vpack.Time(&self.ExpiresAt, buf)
	PackPublishedRecap(&self.Recap, buf)
}

func TestRecapLinksFromBeforeMediaReadAsTextOnly(t *testing.T) {
	fx, appearance := setupRecapFixture(t)
	resp := fx.publishRecap(t, CreateRecapLinkRequest{EventId: fx.event.Id, Recap: fx.recapInput(t, appearance)})
	token := recapTokenFromURL(t, resp.URL)

	vbolt.WithWriteTx(fx.db, func(tx *vbolt.Tx) {
		link := GetRecapLinkById(tx, resp.Link.Id)
		key := vpack.ToBytes(&link.Id, vpack.FInt)
		vbolt.RawMustPut(vbolt.TxRawBucket(tx, RecapLinkBkt.Name), key, vpack.ToBytes(&link, packRecapLinkV1))
		vbolt.TxCommit(tx)
	})

	read, err := fx.readRecap(token)
	if err != nil {
		t.Fatalf("GetRecap() on an old link: %v", err)
	}
	performance := read.Recap.Routines[0].Performances[0]
	if len(performance.Results) != 2 || performance.Media == nil || len(performance.Media) != 0 {
		t.Errorf("old link performance = %+v, want its results and no media", performance)
	}
	if rec := getRecapMedia(recapMediaURL(token, 0)); rec.Code != http.StatusNotFound {
		t.Errorf("old link media = %d, want 404", rec.Code)
	}
}

func TestRecapMediaPathsAreRedactedAndRateLimited(t *testing.T) {
	path := recapMediaURL("0123456789abcdef0123456789abcdef", 3)
	if got := redactRecapPath(path); got != "/recap/[redacted]/media/3" {
		t.Errorf("redactRecapPath(media) = %q", got)
	}
	if rule, ok := ruleForPath(path); !ok || rule.Name != rateRuleRecapMedia.Name {
		t.Errorf("ruleForPath(media) = %+v, %v; want the recap-media rule", rule, ok)
	}
	if rateRuleRecapMedia.Burst < rateRulePhotoRead.Burst {
		t.Errorf("recap-media burst = %d, want at least photo-read's %d", rateRuleRecapMedia.Burst, rateRulePhotoRead.Burst)
	}
}

func (fx resultsFixture) addVideo(t *testing.T, status int) Image {
	t.Helper()
	return fx.addFamilyPhoto(t, fx.familyId, func(image *Image) {
		name := strings.TrimSuffix(strings.TrimPrefix(image.FilePath, "photos/"), ".jpg")
		image.MediaKind = MediaVideo
		image.MimeType = "video/quicktime"
		image.Status = status
		image.OriginalKey = "videos/" + name + ".mov"
		image.PlaybackKey = "videos/" + name + ".mp4"
		image.VideoCodec = "avc1.64001f"
	})
}

func TestRecapLinksTakeProcessingVideosButNotFailedOnes(t *testing.T) {
	fx, appearance := setupRecapFixture(t)
	ready := fx.addVideo(t, PhotoReady)
	processing := fx.addVideo(t, PhotoProcessing)
	failed := fx.addVideo(t, PhotoFailed)
	fx.attachPhotos(t, appearance.Id, ready.Id, processing.Id, failed.Id)

	resp := fx.publishRecap(t, CreateRecapLinkRequest{EventId: fx.event.Id, Recap: fx.recapWithMedia(t, appearance, ready.Id, failed.Id, processing.Id)})
	token := recapTokenFromURL(t, resp.URL)
	body, _ := json.Marshal(fx.performanceMedia(t, token))
	want := `[{"kind":"video","url":"/recap/` + token + `/media/0","index":0,"status":"ready"},` +
		`{"kind":"video","url":"/recap/` + token + `/media/1","index":1,"status":"processing"}]`
	if string(body) != want {
		t.Fatalf("performance media = %s, want %s", body, want)
	}
}

func useRecapMediaStore(t *testing.T) *localMediaStore {
	t.Helper()
	store, err := newLocalMediaStore(filepath.Join(t.TempDir(), "media"), []byte("recap-media-test-key"))
	if err != nil {
		t.Fatal(err)
	}
	previous := mediaStore
	mediaStore = store
	t.Cleanup(func() { mediaStore = previous })
	return store
}

func putMediaObject(t *testing.T, store *localMediaStore, key, body string) {
	t.Helper()
	if err := store.Put(context.Background(), key, strings.NewReader(body), int64(len(body)), "video/mp4"); err != nil {
		t.Fatal(err)
	}
}

func readRecapVideo(token string, index int) (resp GetRecapVideoPlaybackResponse, err error) {
	vbolt.WithReadTx(appDb, func(tx *vbolt.Tx) {
		resp, err = GetRecapVideoPlayback(&vbeam.Context{Tx: tx}, GetRecapVideoPlaybackRequest{Token: token, Index: index})
	})
	return
}

func TestRecapVideosPlaySignedOutFromThePlaybackCopyOnly(t *testing.T) {
	fx, appearance := setupRecapFixture(t)
	store := useRecapMediaStore(t)
	video := fx.addVideo(t, PhotoReady)
	writeVariantFiles(t, video, map[string]string{"xlarge_jpeg": "poster xlarge", "original": "poster original"})
	putMediaObject(t, store, video.PlaybackKey, "playback copy")
	putMediaObject(t, store, video.OriginalKey, "camera original")
	fx.attachPhotos(t, appearance.Id, video.Id)
	vbolt.WithWriteTx(fx.db, func(tx *vbolt.Tx) {
		family := GetFamily(tx, fx.familyId)
		family.VideoEnabled = false
		vbolt.Write(tx, FamiliesBkt, family.Id, &family)
		vbolt.TxCommit(tx)
	})

	resp := fx.publishRecap(t, CreateRecapLinkRequest{EventId: fx.event.Id, Recap: fx.recapWithMedia(t, appearance, video.Id)})
	token := recapTokenFromURL(t, resp.URL)

	poster := getRecapMedia(fx.performanceMedia(t, token)[0].URL)
	if poster.Code != http.StatusOK || poster.Body.String() != "poster xlarge" {
		t.Errorf("poster = %d %q", poster.Code, poster.Body.String())
	}

	before := time.Now()
	playback, err := readRecapVideo(token, 0)
	if err != nil {
		t.Fatalf("GetRecapVideoPlayback() error = %v", err)
	}
	if playback.Status != RecapVideoReady || !strings.HasPrefix(playback.MimeType, `video/mp4; codecs="avc1.`) {
		t.Errorf("playback = %+v", playback)
	}
	if playback.ExpiresAt.Before(before) || playback.ExpiresAt.After(before.Add(15*time.Minute+time.Second)) {
		t.Errorf("playback expires at %v, want within 15 minutes", playback.ExpiresAt)
	}
	body, _ := json.Marshal(playback)
	if strings.Contains(string(body), "download") || strings.Contains(string(body), video.OriginalKey) {
		t.Errorf("playback offers more than the playback copy: %s", body)
	}
	rec := httptest.NewRecorder()
	store.serveObject(rec, httptest.NewRequest(http.MethodGet, playback.PlaybackUrl, nil))
	if rec.Code != http.StatusOK || rec.Body.String() != "playback copy" {
		t.Errorf("playback URL = %d %q, want the playback copy", rec.Code, rec.Body.String())
	}
}

func TestRecapVideoStillProcessingHasNoPlaybackYet(t *testing.T) {
	fx, appearance := setupRecapFixture(t)
	useRecapMediaStore(t)
	video := fx.addVideo(t, PhotoProcessing)
	photo := fx.addFamilyPhoto(t, fx.familyId, nil)
	fx.attachPhotos(t, appearance.Id, video.Id, photo.Id)

	resp := fx.publishRecap(t, CreateRecapLinkRequest{EventId: fx.event.Id, Recap: fx.recapWithMedia(t, appearance, video.Id, photo.Id)})
	token := recapTokenFromURL(t, resp.URL)

	playback, err := readRecapVideo(token, 0)
	if err != nil || playback.Status != RecapVideoProcessing || playback.PlaybackUrl != "" {
		t.Errorf("processing video playback = %+v, %v", playback, err)
	}
	if rec := getRecapMedia(recapMediaURL(token, 0)); rec.Code != http.StatusNotFound {
		t.Errorf("processing video poster = %d, want 404", rec.Code)
	}
	for name, index := range map[string]int{"a photo": 1, "past the end": 2, "before the start": -1} {
		if _, err := readRecapVideo(token, index); err != ErrRecapUnavailable {
			t.Errorf("%s: error = %v, want %v", name, err, ErrRecapUnavailable)
		}
	}
}

func TestRecapVideosStopWithTheirLinkAndTheirRecords(t *testing.T) {
	fx, appearance := setupRecapFixture(t)
	useRecapMediaStore(t)
	kept := fx.addVideo(t, PhotoReady)
	detached := fx.addVideo(t, PhotoReady)
	deleted := fx.addVideo(t, PhotoReady)
	fx.attachPhotos(t, appearance.Id, kept.Id, detached.Id, deleted.Id)

	resp := fx.publishRecap(t, CreateRecapLinkRequest{EventId: fx.event.Id, Recap: fx.recapWithMedia(t, appearance, kept.Id, detached.Id, deleted.Id)})
	token := recapTokenFromURL(t, resp.URL)
	expiring := fx.publishRecap(t, CreateRecapLinkRequest{EventId: fx.event.Id, ExpiresInDays: 7, Recap: fx.recapWithMedia(t, appearance, kept.Id)})
	expiringToken := recapTokenFromURL(t, expiring.URL)
	for i := range 3 {
		if _, err := readRecapVideo(token, i); err != nil {
			t.Fatalf("video %d while live: %v", i, err)
		}
	}

	fx.attachPhotos(t, appearance.Id, kept.Id, deleted.Id)
	fx.as(t, func(ctx *vbeam.Context) {
		if _, err := DeletePhoto(ctx, DeletePhotoRequest{Id: deleted.Id}); err != nil {
			t.Fatalf("DeletePhoto() error = %v", err)
		}
	})
	if media := fx.performanceMedia(t, token); len(media) != 1 || media[0].URL != recapMediaURL(token, 0) {
		t.Errorf("after = %+v, want only the kept video", media)
	}
	for i, wantErr := range []error{nil, ErrRecapUnavailable, ErrRecapUnavailable} {
		if _, err := readRecapVideo(token, i); err != wantErr {
			t.Errorf("video %d: error = %v, want %v", i, err, wantErr)
		}
	}

	fx.as(t, func(ctx *vbeam.Context) {
		if _, err := RevokeRecapLink(ctx, RevokeRecapLinkRequest{Id: resp.Link.Id}); err != nil {
			t.Fatalf("RevokeRecapLink() error = %v", err)
		}
	})
	vbolt.WithWriteTx(fx.db, func(tx *vbolt.Tx) {
		link := GetRecapLinkById(tx, expiring.Link.Id)
		link.ExpiresAt = time.Now().Add(-time.Minute)
		writeRecapLinkTx(tx, &link)
		vbolt.TxCommit(tx)
	})
	for name, tok := range map[string]string{"revoked": token, "expired": expiringToken, "unknown": "0123456789abcdef0123456789abcdef", "empty": ""} {
		if _, err := readRecapVideo(tok, 0); err != ErrRecapUnavailable {
			t.Errorf("%s link: error = %v, want %v", name, err, ErrRecapUnavailable)
		}
	}
}

func TestRecapLinksCarryEventVideosToo(t *testing.T) {
	fx, appearance := setupRecapFixture(t)
	processing := fx.addVideo(t, PhotoProcessing)
	failed := fx.addVideo(t, PhotoFailed)
	fx.attachEventPhotos(t, fx.event.Id, processing.Id, failed.Id)

	resp := fx.publishRecap(t, CreateRecapLinkRequest{EventId: fx.event.Id, Recap: fx.recapWithEventMedia(t, appearance, failed.Id, processing.Id)})
	token := recapTokenFromURL(t, resp.URL)
	body, _ := json.Marshal(fx.eventMedia(t, token))
	want := `[{"kind":"video","url":"/recap/` + token + `/media/0","index":0,"status":"processing"}]`
	if string(body) != want {
		t.Errorf("event media = %s, want %s", body, want)
	}
	if playback, err := readRecapVideo(token, 0); err != nil || playback.Status != RecapVideoProcessing {
		t.Errorf("event video playback = %+v, %v", playback, err)
	}
}

func TestRecapVideoPlaybackIsRateLimitedWithRecapReads(t *testing.T) {
	if rule, ok := ruleForPath("/rpc/GetRecapVideoPlayback"); !ok || rule.Name != rateRuleRecapRead.Name {
		t.Errorf("ruleForPath(playback) = %+v, %v; want the recap-read rule", rule, ok)
	}
}

func TestRecapVideoPlaybackEndsNoLaterThanItsLink(t *testing.T) {
	fx, appearance := setupRecapFixture(t)
	useRecapMediaStore(t)
	video := fx.addVideo(t, PhotoReady)
	fx.attachPhotos(t, appearance.Id, video.Id)
	resp := fx.publishRecap(t, CreateRecapLinkRequest{EventId: fx.event.Id, ExpiresInDays: 1, Recap: fx.recapWithMedia(t, appearance, video.Id)})
	token := recapTokenFromURL(t, resp.URL)

	linkEnds := time.Now().Add(5 * time.Minute)
	vbolt.WithWriteTx(fx.db, func(tx *vbolt.Tx) {
		link := GetRecapLinkById(tx, resp.Link.Id)
		link.ExpiresAt = linkEnds
		writeRecapLinkTx(tx, &link)
		vbolt.TxCommit(tx)
	})

	playback, err := readRecapVideo(token, 0)
	if err != nil {
		t.Fatalf("GetRecapVideoPlayback() error = %v", err)
	}
	if playback.ExpiresAt.After(linkEnds) || playback.ExpiresAt.Before(linkEnds.Add(-2*time.Second)) {
		t.Errorf("playback expires at %v, want the link's end %v", playback.ExpiresAt, linkEnds)
	}
}

func TestRecapVideoPlaybackHidesStorageErrors(t *testing.T) {
	fx, appearance := setupRecapFixture(t)
	useRecapMediaStore(t)
	video := fx.addVideo(t, PhotoReady)
	fx.attachPhotos(t, appearance.Id, video.Id)
	token := recapTokenFromURL(t, fx.publishRecap(t, CreateRecapLinkRequest{EventId: fx.event.Id, Recap: fx.recapWithMedia(t, appearance, video.Id)}).URL)
	vbolt.WithWriteTx(fx.db, func(tx *vbolt.Tx) {
		image := GetImageById(tx, video.Id)
		image.PlaybackKey = "../not a key"
		vbolt.Write(tx, ImagesBkt, image.Id, &image)
		vbolt.TxCommit(tx)
	})

	if _, err := readRecapVideo(token, 0); err != ErrRecapUnavailable {
		t.Errorf("GetRecapVideoPlayback() error = %v, want %v", err, ErrRecapUnavailable)
	}
}

func TestRecapPhotoThumbnailsServeTheMediumCopy(t *testing.T) {
	fx, appearance := setupRecapFixture(t)
	photo := fx.addFamilyPhoto(t, fx.familyId, nil)
	writeVariantFiles(t, photo, map[string]string{"xlarge_jpeg": "photo xlarge", "medium_jpeg": "photo medium"})
	fx.attachPhotos(t, appearance.Id, photo.Id)
	token := recapTokenFromURL(t, fx.publishRecap(t, CreateRecapLinkRequest{EventId: fx.event.Id, Recap: fx.recapWithMedia(t, appearance, photo.Id)}).URL)

	url := fx.performanceMedia(t, token)[0].URL
	for path, want := range map[string]string{url: "photo xlarge", url + "?size=medium": "photo medium"} {
		rec := getRecapMedia(path)
		if rec.Code != http.StatusOK || rec.Body.String() != want || rec.Header().Get("Cache-Control") != "no-store" {
			t.Errorf("%s = %d %q %q, want %q", path, rec.Code, rec.Header().Get("Cache-Control"), rec.Body.String(), want)
		}
	}
	for _, path := range []string{url + "?size=original", url + "?size=large"} {
		if rec := getRecapMedia(path); rec.Code != http.StatusNotFound {
			t.Errorf("%s = %d, want 404", path, rec.Code)
		}
	}
}

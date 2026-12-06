package backend

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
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
	want := `[{"kind":"photo","url":"/recap/` + token + `/media/0"}]`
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

func TestCreateRecapLinkRefusesPhotosNotOnTheirPerformance(t *testing.T) {
	fx, appearance := setupRecapFixture(t)
	own := fx.addFamilyPhoto(t, fx.familyId, nil)
	fx.attachPhotos(t, appearance.Id, own.Id)

	sibling := fx.createAppearance(t, fx.event.Id, fx.entry.Id, "")
	onSibling := fx.addFamilyPhoto(t, fx.familyId, nil)
	fx.attachPhotos(t, sibling.Id, onSibling.Id)

	otherEvent := fx.createEvent(t, fx.season.Id, "Other", "", "2026-03-01")
	elsewhere := fx.createAppearance(t, otherEvent.Id, fx.entry.Id, "")
	onOtherEvent := fx.addFamilyPhoto(t, fx.familyId, nil)
	fx.attachPhotos(t, elsewhere.Id, onOtherEvent.Id)

	unattached := fx.addFamilyPhoto(t, fx.familyId, nil)
	foreign := fx.addFamilyPhoto(t, fx.outsiderUser(t).FamilyId, nil)

	for name, mediaIds := range map[string][]int{
		"another performance's photo": {onSibling.Id},
		"another event's photo":       {onOtherEvent.Id},
		"a photo on nothing":          {unattached.Id},
		"another family's photo":      {foreign.Id},
		"a missing photo":             {999999},
		"the same photo twice":        {own.Id, own.Id},
	} {
		fx.as(t, func(ctx *vbeam.Context) {
			req := CreateRecapLinkRequest{EventId: fx.event.Id, Recap: fx.recapWithMedia(t, appearance, mediaIds...)}
			if _, err := CreateRecapLink(ctx, req); err != ErrRecapMediaNotHere {
				t.Errorf("%s: CreateRecapLink() error = %v, want %v", name, err, ErrRecapMediaNotHere)
			}
		})
	}

	resp := fx.publishRecap(t, CreateRecapLinkRequest{EventId: fx.event.Id, Recap: fx.recapWithMedia(t, appearance, own.Id)})
	if media := fx.performanceMedia(t, recapTokenFromURL(t, resp.URL)); len(media) != 1 {
		t.Errorf("own photo: %d media, want 1", len(media))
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
	if rule, ok := ruleForPath(path); !ok || rule.Name != rateRuleRecapRead.Name {
		t.Errorf("ruleForPath(media) = %+v, %v; want the recap-read rule", rule, ok)
	}
}

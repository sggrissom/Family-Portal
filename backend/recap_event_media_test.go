package backend

import (
	"encoding/json"
	"net/http"
	"testing"

	"go.hasen.dev/vbeam"
)

func (fx resultsFixture) attachEventPhotos(t *testing.T, eventId int, photoIds ...int) {
	t.Helper()
	fx.as(t, func(ctx *vbeam.Context) {
		if _, err := SetEventPhotos(ctx, SetEventPhotosRequest{EventId: eventId, PhotoIds: photoIds}); err != nil {
			t.Fatalf("SetEventPhotos() error = %v", err)
		}
	})
}

func (fx resultsFixture) recapWithEventMedia(t *testing.T, appearance Appearance, mediaIds ...int) RecapInput {
	t.Helper()
	input := fx.recapInput(t, appearance)
	input.MediaIds = mediaIds
	return input
}

func (fx resultsFixture) eventMedia(t *testing.T, token string) []RecapMedia {
	t.Helper()
	resp, err := fx.readRecap(token)
	if err != nil {
		t.Fatalf("GetRecap() error = %v", err)
	}
	return resp.Recap.Media
}

func TestRecapLinkServesThePickedEventPhotosSignedOut(t *testing.T) {
	fx, appearance := setupRecapFixture(t)
	team := fx.addFamilyPhoto(t, fx.familyId, nil)
	venue := fx.addFamilyPhoto(t, fx.familyId, nil)
	onStage := fx.addFamilyPhoto(t, fx.familyId, nil)
	writeVariantFiles(t, team, map[string]string{"xlarge_jpeg": "team xlarge", "original": "camera bytes"})
	writeVariantFiles(t, venue, map[string]string{"xlarge_jpeg": "venue xlarge"})
	writeVariantFiles(t, onStage, map[string]string{"xlarge_jpeg": "stage xlarge"})
	fx.attachEventPhotos(t, fx.event.Id, team.Id, venue.Id)
	fx.attachPhotos(t, appearance.Id, onStage.Id)

	input := fx.recapWithMedia(t, appearance, onStage.Id)
	input.MediaIds = []int{team.Id}
	resp := fx.publishRecap(t, CreateRecapLinkRequest{EventId: fx.event.Id, Recap: input})
	token := recapTokenFromURL(t, resp.URL)

	media := fx.eventMedia(t, token)
	body, _ := json.Marshal(media)
	want := `[{"kind":"photo","url":"/recap/` + token + `/media/0"}]`
	if string(body) != want {
		t.Fatalf("event media = %s, want %s", body, want)
	}
	if performance := fx.performanceMedia(t, token); len(performance) != 1 || performance[0].URL != recapMediaURL(token, 1) {
		t.Errorf("performance media = %+v, want only the stage photo at index 1", performance)
	}

	rec := getRecapMedia(media[0].URL)
	if rec.Code != http.StatusOK || rec.Body.String() != "team xlarge" || rec.Header().Get("Cache-Control") != "no-store" {
		t.Errorf("event photo = %d %q %q", rec.Code, rec.Header().Get("Cache-Control"), rec.Body.String())
	}
	if rec := getRecapMedia(recapMediaURL(token, 2)); rec.Code != http.StatusNotFound {
		t.Errorf("unpicked venue photo = %d, want 404", rec.Code)
	}
}

func TestCreateRecapLinkRefusesPhotosNotOnTheEvent(t *testing.T) {
	fx, appearance := setupRecapFixture(t)
	own := fx.addFamilyPhoto(t, fx.familyId, nil)
	fx.attachEventPhotos(t, fx.event.Id, own.Id)

	onPerformance := fx.addFamilyPhoto(t, fx.familyId, nil)
	fx.attachPhotos(t, appearance.Id, onPerformance.Id)

	otherEvent := fx.createEvent(t, fx.season.Id, "Other", "", "2026-03-01")
	onOtherEvent := fx.addFamilyPhoto(t, fx.familyId, nil)
	fx.attachEventPhotos(t, otherEvent.Id, onOtherEvent.Id)

	foreign := fx.addFamilyPhoto(t, fx.outsiderUser(t).FamilyId, nil)

	for name, mediaIds := range map[string][]int{
		"a performance's photo":  {onPerformance.Id},
		"another event's photo":  {onOtherEvent.Id},
		"another family's photo": {foreign.Id},
		"the same photo twice":   {own.Id, own.Id},
	} {
		fx.as(t, func(ctx *vbeam.Context) {
			req := CreateRecapLinkRequest{EventId: fx.event.Id, Recap: fx.recapWithEventMedia(t, appearance, mediaIds...)}
			if _, err := CreateRecapLink(ctx, req); err != ErrRecapMediaNotHere {
				t.Errorf("%s: CreateRecapLink() error = %v, want %v", name, err, ErrRecapMediaNotHere)
			}
		})
	}

	resp := fx.publishRecap(t, CreateRecapLinkRequest{EventId: fx.event.Id, Recap: fx.recapWithEventMedia(t, appearance, own.Id)})
	if media := fx.eventMedia(t, recapTokenFromURL(t, resp.URL)); len(media) != 1 {
		t.Errorf("own event photo: %d media, want 1", len(media))
	}
}

func TestRecapEventPhotosFollowTheRecordsAndStopWithTheLink(t *testing.T) {
	fx, appearance := setupRecapFixture(t)
	kept := fx.addFamilyPhoto(t, fx.familyId, nil)
	detached := fx.addFamilyPhoto(t, fx.familyId, nil)
	deleted := fx.addFamilyPhoto(t, fx.familyId, nil)
	for _, photo := range []Image{kept, detached, deleted} {
		writeVariantFiles(t, photo, map[string]string{"xlarge_jpeg": "xlarge"})
	}
	fx.attachEventPhotos(t, fx.event.Id, kept.Id, detached.Id, deleted.Id)

	resp := fx.publishRecap(t, CreateRecapLinkRequest{EventId: fx.event.Id, Recap: fx.recapWithEventMedia(t, appearance, kept.Id, detached.Id, deleted.Id)})
	token := recapTokenFromURL(t, resp.URL)
	if media := fx.eventMedia(t, token); len(media) != 3 {
		t.Fatalf("before: %d event media, want 3", len(media))
	}

	fx.attachEventPhotos(t, fx.event.Id, kept.Id, deleted.Id)
	fx.as(t, func(ctx *vbeam.Context) {
		if _, err := DeletePhoto(ctx, DeletePhotoRequest{Id: deleted.Id}); err != nil {
			t.Fatalf("DeletePhoto() error = %v", err)
		}
	})

	media := fx.eventMedia(t, token)
	if len(media) != 1 || media[0].URL != recapMediaURL(token, 0) {
		t.Errorf("after = %+v, want only the kept photo", media)
	}
	for i, want := range []int{http.StatusOK, http.StatusNotFound, http.StatusNotFound} {
		if rec := getRecapMedia(recapMediaURL(token, i)); rec.Code != want {
			t.Errorf("media %d = %d, want %d", i, rec.Code, want)
		}
	}

	fx.as(t, func(ctx *vbeam.Context) {
		if _, err := RevokeRecapLink(ctx, RevokeRecapLinkRequest{Id: resp.Link.Id}); err != nil {
			t.Fatalf("RevokeRecapLink() error = %v", err)
		}
	})
	unknown := getRecapMedia("/recap/0123456789abcdef0123456789abcdef/media/0")
	if rec := getRecapMedia(recapMediaURL(token, 0)); rec.Code != unknown.Code || rec.Body.String() != unknown.Body.String() {
		t.Errorf("revoked = %d %q, want the unknown token's %d %q", rec.Code, rec.Body.String(), unknown.Code, unknown.Body.String())
	}
}

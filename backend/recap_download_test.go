package backend

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"go.hasen.dev/vbolt"
)

func TestRecapDownloadsRequireOptInAndServeOnlySharedCopies(t *testing.T) {
	fx, appearance := setupRecapFixture(t)
	store := useRecapMediaStore(t)
	video, clips := fx.clippedVideo(t, "show.mov", appearance.Id,
		CreateVideoClipRequest{StartMs: 1000, EndMs: 4000, PosterMs: 2000})
	photo := fx.addFamilyPhoto(t, fx.familyId, nil)
	processing := fx.addVideo(t, PhotoProcessing)
	fx.attachPhotos(t, appearance.Id, photo.Id, video.Id, processing.Id)
	writeVariantFiles(t, photo, map[string]string{"xlarge_jpeg": "shared photo", "original": "camera photo"})
	putMediaObject(t, store, video.PlaybackKey, "shared video")
	putMediaObject(t, store, video.OriginalKey, "camera video")
	const clipKey = "renders/download.mp4"
	putMediaObject(t, store, clipKey, "shared clip")

	input := fx.recapWithClips(t, appearance, clips[0].Id)
	input.Routines[0].Performances[0].MediaIds = []int{photo.Id, video.Id, processing.Id}
	publish := func(allow bool) (RecapLinkView, string) {
		t.Helper()
		input.AllowsDownloads = allow
		resp := fx.publishRecap(t, CreateRecapLinkRequest{EventId: fx.event.Id, Recap: input})
		if resp.Link.AllowsDownloads != allow {
			t.Fatalf("published link allowsDownloads = %v, want %v", resp.Link.AllowsDownloads, allow)
		}
		return resp.Link, recapTokenFromURL(t, resp.URL)
	}
	_, disabled := publish(false)
	link, enabled := publish(true)

	wantReady := []struct {
		url   string
		name  string
		bytes string
	}{
		{recapMediaURL(enabled, 0), "recap-photo-1.jpg", "shared photo"},
		{recapMediaURL(enabled, 1), "recap-video-2.mp4", "shared video"},
		{recapHighlightURL(enabled, 0), "recap-highlight-1.mp4", "shared clip"},
	}
	download := "?download=1"
	if clip := fx.highlights(t, enabled)[0]; clip.DownloadURL != "" {
		t.Fatalf("processing clip exposed a download: %+v", clip)
	}
	if rec := getRecapMedia(wantReady[2].url + download); rec.Code != http.StatusNotFound {
		t.Fatalf("processing clip download returned %d", rec.Code)
	}
	fx.finishRender(t, clips[0], ClipRenderReady, clipKey)

	for _, item := range wantReady {
		disabledURL := strings.Replace(item.url, enabled, disabled, 1)
		if rec := getRecapMedia(disabledURL + download); rec.Code != http.StatusNotFound {
			t.Errorf("%s returned %d with downloads disabled", item.name, rec.Code)
		}

		rec := getRecapMedia(item.url + download)
		if rec.Header().Get("Cache-Control") != "no-store" {
			t.Errorf("%s download endpoint can be cached", item.name)
		}
		if rec.Code == http.StatusFound {
			object := httptest.NewRecorder()
			store.serveObject(object, httptest.NewRequest(http.MethodGet, rec.Header().Get("Location"), nil))
			rec = object
		}
		wantDisposition := "attachment; filename=" + item.name
		if rec.Code != http.StatusOK || rec.Body.String() != item.bytes || rec.Header().Get("Content-Disposition") != wantDisposition {
			t.Errorf("%s = %d, %q, %q", item.name, rec.Code, rec.Body.String(), rec.Header().Get("Content-Disposition"))
		}
	}

	media := fx.performanceMedia(t, enabled)
	if media[0].DownloadURL != wantReady[0].url+download || media[1].DownloadURL != wantReady[1].url+download || media[2].DownloadURL != "" {
		t.Errorf("enabled media download URLs = %+v", media)
	}
	if clip := fx.highlights(t, enabled)[0]; clip.DownloadURL != wantReady[2].url+download {
		t.Errorf("ready clip download URL = %q", clip.DownloadURL)
	}

	fx.attachPhotos(t, appearance.Id, video.Id, processing.Id)
	if rec := getRecapMedia(wantReady[0].url + download); rec.Code != http.StatusNotFound {
		t.Errorf("detached photo download returned %d", rec.Code)
	}
	vbolt.WithWriteTx(fx.db, func(tx *vbolt.Tx) {
		stored := GetRecapLinkById(tx, link.Id)
		stored.ExpiresAt = time.Now().Add(-time.Minute)
		writeRecapLinkTx(tx, &stored)
		vbolt.TxCommit(tx)
	})
	for _, item := range wantReady {
		if rec := getRecapMedia(item.url + download); rec.Code != http.StatusNotFound {
			t.Errorf("%s download returned %d after expiration", item.name, rec.Code)
		}
	}
}

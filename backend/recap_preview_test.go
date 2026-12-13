package backend

import (
	"net/http"
	"net/http/httptest"
	"os"
	"reflect"
	"strings"
	"testing"
	"time"

	"go.hasen.dev/vbeam"
	"go.hasen.dev/vbolt"
)

func (fx resultsFixture) getRecapSite(path string) *httptest.ResponseRecorder {
	app := vbeam.NewApplication("Recap preview test", fx.db)
	app.Frontend = os.DirFS("../frontend")
	RegisterRecapLinkMethods(app)
	req := httptest.NewRequest(http.MethodGet, path, nil)
	req.Header.Set("Accept", "image/avif,image/webp,*/*")
	rec := httptest.NewRecorder()
	NewSecurityWrapper(app).ServeHTTP(rec, req)
	return rec
}

func TestRecapPageShellCarriesTheEventNameAndPreviewPicture(t *testing.T) {
	fx, appearance := setupRecapFixture(t)
	photo := fx.addFamilyPhoto(t, fx.familyId, nil)
	fx.attachPhotos(t, appearance.Id, photo.Id)
	start := "2026-02-07"
	fx.as(t, func(ctx *vbeam.Context) {
		if _, err := UpdateEvent(ctx, UpdateEventRequest{Id: fx.event.Id, Name: `Nuvo "Nashville" <2026>`, StartDate: &start}); err != nil {
			t.Fatalf("UpdateEvent() error = %v", err)
		}
	})
	input := fx.recapWithMedia(t, appearance, photo.Id)
	input.PreviewMediaId = photo.Id
	input.GroupBy = "day"
	input.SortByPlacement = true

	resp := fx.publishRecap(t, CreateRecapLinkRequest{EventId: fx.event.Id, Recap: input})
	token := recapTokenFromURL(t, resp.URL)

	public, err := fx.readRecap(token)
	if err != nil {
		t.Fatal(err)
	}
	if public.Recap.GroupBy != "day" || !public.Recap.SortByPlacement {
		t.Fatalf("stored recap did not preserve layout choices: %+v", public.Recap)
	}
	if cover := public.Recap.Cover; cover == nil || cover.URL != recapMediaURL(token, 0) {
		t.Fatalf("public cover = %+v, want the selected performance photo", cover)
	}

	rec := fx.getRecapSite(RecapPathPrefix + token)
	if rec.Code != http.StatusOK {
		t.Fatalf("shell = %d", rec.Code)
	}
	body := rec.Body.String()
	for _, want := range []string{
		`<title>Nuvo &#34;Nashville&#34; &lt;2026&gt;</title>`,
		`<meta property="og:title" content="Nuvo &#34;Nashville&#34; &lt;2026&gt;" />`,
		`<meta property="og:image" content="` + siteRoot() + `/recap/` + token + `/preview" />`,
		`<meta name="twitter:card" content="summary_large_image" />`,
		`<meta property="og:url" content="` + resp.URL + `" />`,
		`<script src="/main.tsx" type="module"></script>`,
	} {
		if !strings.Contains(body, want) {
			t.Errorf("shell is missing %s", want)
		}
	}
	for _, generic := range []string{"og-image.png", "Track Your Family", `rel="canonical"`} {
		if strings.Contains(body, generic) {
			t.Errorf("shell still carries the generic %q", generic)
		}
	}
	if strings.Count(body, `property="og:image"`) != 1 || strings.Count(body, "<title>") != 1 {
		t.Errorf("shell has duplicate preview tags:\n%s", body)
	}
	for header, want := range map[string]string{
		"Cache-Control":   "no-store",
		"Referrer-Policy": "no-referrer",
		"X-Robots-Tag":    "noindex, nofollow, noarchive",
		"Content-Type":    "text/html; charset=utf-8",
	} {
		if got := rec.Header().Get(header); got != want {
			t.Errorf("%s = %q, want %q", header, got, want)
		}
	}
}

func (fx resultsFixture) expireRecapLink(t *testing.T, id int) {
	t.Helper()
	vbolt.WithWriteTx(fx.db, func(tx *vbolt.Tx) {
		link := GetRecapLinkById(tx, id)
		link.ExpiresAt = time.Now().Add(-time.Minute)
		writeRecapLinkTx(tx, &link)
		vbolt.TxCommit(tx)
	})
}

func (fx resultsFixture) revokeRecapLink(t *testing.T, id int) {
	t.Helper()
	fx.as(t, func(ctx *vbeam.Context) {
		if _, err := RevokeRecapLink(ctx, RevokeRecapLinkRequest{Id: id}); err != nil {
			t.Fatalf("RevokeRecapLink() error = %v", err)
		}
	})
}

func TestDeadRecapLinksGetTheGenericShell(t *testing.T) {
	fx, appearance := setupRecapFixture(t)
	photo := fx.addFamilyPhoto(t, fx.familyId, nil)
	writeVariantFiles(t, photo, map[string]string{"xlarge_jpeg": "xlarge"})
	fx.attachPhotos(t, appearance.Id, photo.Id)
	input := fx.recapWithMedia(t, appearance, photo.Id)
	input.PreviewMediaId = photo.Id

	revoked := fx.publishRecap(t, CreateRecapLinkRequest{EventId: fx.event.Id, Recap: input})
	expiring := fx.publishRecap(t, CreateRecapLinkRequest{EventId: fx.event.Id, ExpiresInDays: 7, Recap: input})
	revokedToken := recapTokenFromURL(t, revoked.URL)
	expiringToken := recapTokenFromURL(t, expiring.URL)
	for _, token := range []string{revokedToken, expiringToken} {
		if rec := fx.getRecapSite(RecapPathPrefix + token + "/preview"); rec.Code != http.StatusOK || rec.Body.String() != "xlarge" {
			t.Fatalf("preview while live = %d %q", rec.Code, rec.Body.String())
		}
	}
	fx.revokeRecapLink(t, revoked.Link.Id)
	fx.expireRecapLink(t, expiring.Link.Id)

	generic, err := os.ReadFile("../frontend/index.html")
	if err != nil {
		t.Fatal(err)
	}
	unknownToken := "0123456789abcdef0123456789abcdef"
	unknown := fx.getRecapSite(RecapPathPrefix + unknownToken)
	if unknown.Code != http.StatusOK || unknown.Body.String() != string(generic) {
		t.Fatalf("unknown token shell = %d, want the generic index.html", unknown.Code)
	}
	unknownPreview := fx.getRecapSite(RecapPathPrefix + unknownToken + "/preview")
	if unknownPreview.Code != http.StatusNotFound {
		t.Errorf("unknown token preview = %d, want 404", unknownPreview.Code)
	}
	for name, token := range map[string]string{"revoked": revokedToken, "expired": expiringToken} {
		shell := fx.getRecapSite(RecapPathPrefix + token)
		if shell.Code != unknown.Code || shell.Body.String() != unknown.Body.String() || !reflect.DeepEqual(shell.Header(), unknown.Header()) {
			t.Errorf("%s shell differs from an unknown token's", name)
		}
		preview := fx.getRecapSite(RecapPathPrefix + token + "/preview")
		if preview.Code != unknownPreview.Code || preview.Body.String() != unknownPreview.Body.String() {
			t.Errorf("%s preview = %d %q, want the unknown token's", name, preview.Code, preview.Body.String())
		}
	}
}

func TestRecapPageShellWithNoImage(t *testing.T) {
	fx, appearance := setupRecapFixture(t)
	photo := fx.addFamilyPhoto(t, fx.familyId, nil)
	writeVariantFiles(t, photo, map[string]string{"xlarge_jpeg": "xlarge"})
	fx.attachPhotos(t, appearance.Id, photo.Id)

	resp := fx.publishRecap(t, CreateRecapLinkRequest{EventId: fx.event.Id, Recap: fx.recapWithMedia(t, appearance, photo.Id)})
	token := recapTokenFromURL(t, resp.URL)

	body := fx.getRecapSite(RecapPathPrefix + token).Body.String()
	if !strings.Contains(body, `<meta property="og:title" content="Nuvo Nashville" />`) {
		t.Error("shell is missing the event name")
	}
	if strings.Contains(body, "og:image") || strings.Contains(body, "twitter:image") {
		t.Error("a link with no preview picture names one")
	}
	if !strings.Contains(body, `<meta name="twitter:card" content="summary" />`) {
		t.Error("shell is missing the small twitter card")
	}
	if rec := fx.getRecapSite(RecapPathPrefix + token + "/preview"); rec.Code != http.StatusNotFound {
		t.Errorf("preview with no image = %d, want 404", rec.Code)
	}
}

func TestCreateRecapLinkRefusesAPreviewPictureNotInTheLink(t *testing.T) {
	fx, appearance := setupRecapFixture(t)
	picked := fx.addFamilyPhoto(t, fx.familyId, nil)
	unpicked := fx.addFamilyPhoto(t, fx.familyId, nil)
	elsewhere := fx.addFamilyPhoto(t, fx.familyId, nil)
	processing := fx.addVideo(t, PhotoProcessing)
	ready := fx.addVideo(t, PhotoReady)
	processingPhoto := fx.addFamilyPhoto(t, fx.familyId, func(image *Image) { image.Status = PhotoProcessing })
	fx.attachPhotos(t, appearance.Id, picked.Id, unpicked.Id, processing.Id, ready.Id, processingPhoto.Id)

	for name, previewId := range map[string]int{
		"attached but unticked":  unpicked.Id,
		"not on the performance": elsewhere.Id,
		"video still processing": processing.Id,
		"no such media":          999999,
	} {
		input := fx.recapWithMedia(t, appearance, picked.Id, processing.Id, ready.Id, processingPhoto.Id)
		input.PreviewMediaId = previewId
		fx.as(t, func(ctx *vbeam.Context) {
			if _, err := CreateRecapLink(ctx, CreateRecapLinkRequest{EventId: fx.event.Id, Recap: input}); err != ErrRecapPreviewNotHere {
				t.Errorf("%s: CreateRecapLink() error = %v, want %v", name, err, ErrRecapPreviewNotHere)
			}
		})
	}

	for _, preview := range []Image{ready, processingPhoto} {
		input := fx.recapWithMedia(t, appearance, picked.Id, processing.Id, ready.Id, processingPhoto.Id)
		input.PreviewMediaId = preview.Id
		fx.publishRecap(t, CreateRecapLinkRequest{EventId: fx.event.Id, Recap: input})
	}
}

func TestRecapPreviewSkippedWithItsPickBecomesNoImage(t *testing.T) {
	fx, appearance := setupRecapFixture(t)
	kept := fx.addFamilyPhoto(t, fx.familyId, nil)
	detached := fx.addFamilyPhoto(t, fx.familyId, nil)
	fx.attachPhotos(t, appearance.Id, kept.Id)
	input := fx.recapWithMedia(t, appearance, kept.Id, detached.Id)
	input.PreviewMediaId = detached.Id

	resp := fx.publishRecap(t, CreateRecapLinkRequest{EventId: fx.event.Id, Recap: input})
	token := recapTokenFromURL(t, resp.URL)
	if body := fx.getRecapSite(RecapPathPrefix + token).Body.String(); strings.Contains(body, "og:image") {
		t.Error("shell names a preview picture that was skipped")
	}
	vbolt.WithReadTx(fx.db, func(tx *vbolt.Tx) {
		if link := GetRecapLinkById(tx, resp.Link.Id); link.PreviewImageId != 0 {
			t.Errorf("PreviewImageId = %d, want 0", link.PreviewImageId)
		}
	})
}

func TestRecapPreviewOfAPhotoStillProcessingShowsOnceReady(t *testing.T) {
	fx, appearance := setupRecapFixture(t)
	photo := fx.addFamilyPhoto(t, fx.familyId, func(image *Image) { image.Status = PhotoProcessing })
	writeVariantFiles(t, photo, map[string]string{"xlarge_jpeg": "xlarge"})
	fx.attachPhotos(t, appearance.Id, photo.Id)
	input := fx.recapWithMedia(t, appearance, photo.Id)
	input.PreviewMediaId = photo.Id
	token := recapTokenFromURL(t, fx.publishRecap(t, CreateRecapLinkRequest{EventId: fx.event.Id, Recap: input}).URL)

	if body := fx.getRecapSite(RecapPathPrefix + token).Body.String(); strings.Contains(body, "og:image") {
		t.Error("shell names a preview picture that is still processing")
	}
	vbolt.WithWriteTx(fx.db, func(tx *vbolt.Tx) {
		image := GetImageById(tx, photo.Id)
		image.Status = PhotoReady
		vbolt.Write(tx, ImagesBkt, image.Id, &image)
		vbolt.TxCommit(tx)
	})
	if body := fx.getRecapSite(RecapPathPrefix + token).Body.String(); !strings.Contains(body, "og:image") {
		t.Error("shell is missing its preview picture once ready")
	}
	if rec := fx.getRecapSite(RecapPathPrefix + token + "/preview"); rec.Code != http.StatusOK {
		t.Errorf("preview once ready = %d", rec.Code)
	}
}

func TestRecapPreviewOfAVideoIsItsPoster(t *testing.T) {
	fx, appearance := setupRecapFixture(t)
	video := fx.addVideo(t, PhotoReady)
	writeVariantFiles(t, video, map[string]string{"xlarge_jpeg": "poster xlarge"})
	fx.attachPhotos(t, appearance.Id, video.Id)
	input := fx.recapWithMedia(t, appearance, video.Id)
	input.PreviewMediaId = video.Id

	token := recapTokenFromURL(t, fx.publishRecap(t, CreateRecapLinkRequest{EventId: fx.event.Id, Recap: input}).URL)
	rec := fx.getRecapSite(RecapPathPrefix + token + "/preview")
	if rec.Code != http.StatusOK || rec.Body.String() != "poster xlarge" || rec.Header().Get("Content-Type") != "image/jpeg" {
		t.Errorf("video preview = %d %q %q", rec.Code, rec.Header().Get("Content-Type"), rec.Body.String())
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
}

func TestRecapPreviewThatDropsOutLeavesNoImage(t *testing.T) {
	fx, appearance := setupRecapFixture(t)
	preview := fx.addFamilyPhoto(t, fx.familyId, nil)
	other := fx.addFamilyPhoto(t, fx.familyId, nil)
	for _, photo := range []Image{preview, other} {
		writeVariantFiles(t, photo, map[string]string{"xlarge_jpeg": "xlarge", "original": "camera bytes"})
	}
	fx.attachPhotos(t, appearance.Id, preview.Id, other.Id)
	input := fx.recapWithMedia(t, appearance, preview.Id, other.Id)
	input.PreviewMediaId = preview.Id

	token := recapTokenFromURL(t, fx.publishRecap(t, CreateRecapLinkRequest{EventId: fx.event.Id, Recap: input}).URL)
	if !strings.Contains(fx.getRecapSite(RecapPathPrefix+token).Body.String(), "og:image") {
		t.Fatal("shell is missing its preview picture before it drops out")
	}

	fx.attachPhotos(t, appearance.Id, other.Id)

	public, err := fx.readRecap(token)
	if err != nil || public.Recap.Cover != nil {
		t.Fatalf("detached cover = %+v, error = %v", public.Recap.Cover, err)
	}

	body := fx.getRecapSite(RecapPathPrefix + token).Body.String()
	if strings.Contains(body, "og:image") || !strings.Contains(body, "Nuvo Nashville") {
		t.Error("shell should name the event and no picture once its preview drops out")
	}
	if rec := fx.getRecapSite(RecapPathPrefix + token + "/preview"); rec.Code != http.StatusNotFound {
		t.Errorf("preview after it dropped out = %d, want 404", rec.Code)
	}
}

func TestRecapPreviewPathsAreRedactedAndRateLimited(t *testing.T) {
	path := "/recap/0123456789abcdef0123456789abcdef/preview"
	if got := redactRecapPath(path); got != "/recap/[redacted]/preview" {
		t.Errorf("redactRecapPath(preview) = %q", got)
	}
	if rule, ok := ruleForPath(path); !ok || rule.Name != rateRuleRecapMedia.Name {
		t.Errorf("ruleForPath(preview) = %+v, %v; want the recap-media rule", rule, ok)
	}
	for _, page := range []string{"/recap/0123456789abcdef0123456789abcdef", "/recap/media", "/recap/preview", "/rpc/GetRecap"} {
		if rule, ok := ruleForPath(page); !ok || rule.Name != rateRuleRecapRead.Name {
			t.Errorf("ruleForPath(%s) = %+v, %v; want the recap-read rule", page, rule, ok)
		}
	}
}

func (fx resultsFixture) recapPreviewShows(t *testing.T, token string) (body string, hasImage bool) {
	t.Helper()
	body = fx.getRecapSite(RecapPathPrefix + token + "/preview").Body.String()
	hasImage = strings.Contains(fx.getRecapSite(RecapPathPrefix+token).Body.String(), `property="og:image"`)
	return
}

func TestRecapPreviewOfAClipIsItsFrozenPoster(t *testing.T) {
	fx, appearance := setupRecapFixture(t)
	store := useRecapMediaStore(t)
	_, clips := fx.clippedVideo(t, "show.mov", appearance.Id, CreateVideoClipRequest{StartMs: 1000, EndMs: 4000, PosterMs: 2000})
	clip := clips[0]
	fx.giveClipPoster(t, store, clip, "live")
	input := fx.recapWithClips(t, appearance, clip.Id)
	input.PreviewClipId = clip.Id
	token := recapTokenFromURL(t, fx.publishRecap(t, CreateRecapLinkRequest{EventId: fx.event.Id, Recap: input}).URL)

	public, err := fx.readRecap(token)
	if err != nil || public.Recap.Cover == nil || public.Recap.Cover.URL != recapHighlightURL(token, 0) {
		t.Fatalf("cover = %+v, %v; want the clip's poster", public.Recap.Cover, err)
	}
	if body, hasImage := fx.recapPreviewShows(t, token); body != "live" || !hasImage {
		t.Fatalf("preview before its still = %q (og:image %v), want the clip's poster", body, hasImage)
	}

	current := fx.currentClip(t, clip.Id)
	if _, err := callAs(t, fx, UpdateVideoClip, UpdateVideoClipRequest{
		Id: current.Id, Revision: current.Revision, StartMs: current.StartMs, EndMs: current.EndMs, PosterMs: 3000,
	}); err != nil {
		t.Fatal(err)
	}
	fx.giveClipPoster(t, store, clip, "moved")
	putMediaObject(t, store, "renders/preview-still.jpg", "frozen still")
	fx.finishStill(t, clip.Id, 2000, ClipRenderReady, "renders/preview-still.jpg")
	rec := fx.getRecapSite(RecapPathPrefix + token + "/preview")
	if rec.Code != http.StatusOK || rec.Body.String() != "frozen still" || rec.Header().Get("Content-Type") != "image/jpeg" || rec.Header().Get("Cache-Control") != "no-store" {
		t.Fatalf("preview after the clip's poster moved = %d %q %v, want the frozen still", rec.Code, rec.Body.String(), rec.Header())
	}

	current = fx.currentClip(t, clip.Id)
	if _, err := callAs(t, fx, DeleteVideoClip, DeleteVideoClipRequest{Id: current.Id, Revision: current.Revision}); err != nil {
		t.Fatal(err)
	}
	if public, err := fx.readRecap(token); err != nil || public.Recap.Cover != nil {
		t.Errorf("cover after the clip was deleted = %+v, %v; want none", public.Recap.Cover, err)
	}
	if _, hasImage := fx.recapPreviewShows(t, token); hasImage {
		t.Error("shell names a preview picture after its clip was deleted")
	}
	if rec := fx.getRecapSite(RecapPathPrefix + token + "/preview"); rec.Code != http.StatusNotFound {
		t.Errorf("preview after the clip was deleted = %d, want 404", rec.Code)
	}
}

func TestRecapPreviewOfAClipDropsWithItsVideo(t *testing.T) {
	fx, appearance := setupRecapFixture(t)
	store := useRecapMediaStore(t)
	video, clips := fx.clippedVideo(t, "gone.mov", appearance.Id, CreateVideoClipRequest{StartMs: 1000, EndMs: 4000, PosterMs: 2000})
	fx.giveClipPoster(t, store, clips[0], "poster")
	input := fx.recapWithClips(t, appearance, clips[0].Id)
	input.PreviewClipId = clips[0].Id
	token := recapTokenFromURL(t, fx.publishRecap(t, CreateRecapLinkRequest{EventId: fx.event.Id, Recap: input}).URL)
	if _, hasImage := fx.recapPreviewShows(t, token); !hasImage {
		t.Fatal("shell is missing the clip preview before its video is deleted")
	}

	if _, err := callAs(t, fx, DeletePhoto, DeletePhotoRequest{Id: video.Id}); err != nil {
		t.Fatal(err)
	}
	if public, err := fx.readRecap(token); err != nil || public.Recap.Cover != nil {
		t.Errorf("cover after the video was deleted = %+v, %v; want none", public.Recap.Cover, err)
	}
	if rec := fx.getRecapSite(RecapPathPrefix + token + "/preview"); rec.Code != http.StatusNotFound {
		t.Errorf("preview after the video was deleted = %d, want 404", rec.Code)
	}
}

func TestCreateRecapLinkRefusesAPreviewClipNotInTheLink(t *testing.T) {
	fx, appearance := setupRecapFixture(t)
	photo := fx.addFamilyPhoto(t, fx.familyId, nil)
	fx.attachPhotos(t, appearance.Id, photo.Id)
	_, clips := fx.clippedVideo(t, "show.mov", appearance.Id,
		CreateVideoClipRequest{StartMs: 1000, EndMs: 4000, PosterMs: 2000},
		CreateVideoClipRequest{StartMs: 5000, EndMs: 7000, PosterMs: 6000},
	)
	_, elsewhere := fx.clippedVideo(t, "elsewhere.mov", 0, CreateVideoClipRequest{StartMs: 1000, EndMs: 4000, PosterMs: 2000})
	picked, unpicked := clips[0], clips[1]
	withPicks := func() RecapInput {
		input := fx.recapWithClips(t, appearance, picked.Id, elsewhere[0].Id)
		input.Routines[0].Performances[0].MediaIds = []int{photo.Id}
		return input
	}

	for name, preview := range map[string]func(*RecapInput){
		"attached but unticked": func(in *RecapInput) { in.PreviewClipId = unpicked.Id },
		"no such clip":          func(in *RecapInput) { in.PreviewClipId = 999999 },
		"a photo and a clip":    func(in *RecapInput) { in.PreviewClipId, in.PreviewMediaId = picked.Id, photo.Id },
	} {
		input := withPicks()
		preview(&input)
		fx.as(t, func(ctx *vbeam.Context) {
			if _, err := CreateRecapLink(ctx, CreateRecapLinkRequest{EventId: fx.event.Id, Recap: input}); err != ErrRecapPreviewNotHere {
				t.Errorf("%s: CreateRecapLink() error = %v, want %v", name, err, ErrRecapPreviewNotHere)
			}
		})
	}

	skipped := withPicks()
	skipped.PreviewClipId = elsewhere[0].Id
	resp := fx.publishRecap(t, CreateRecapLinkRequest{EventId: fx.event.Id, Recap: skipped})
	vbolt.WithReadTx(fx.db, func(tx *vbolt.Tx) {
		if link := GetRecapLinkById(tx, resp.Link.Id); link.PreviewClipId != 0 || link.PreviewImageId != 0 {
			t.Errorf("preview of a skipped clip = clip %d image %d, want none", link.PreviewClipId, link.PreviewImageId)
		}
	})

	chosen := withPicks()
	chosen.PreviewClipId = picked.Id
	resp = fx.publishRecap(t, CreateRecapLinkRequest{EventId: fx.event.Id, Recap: chosen})
	vbolt.WithReadTx(fx.db, func(tx *vbolt.Tx) {
		if link := GetRecapLinkById(tx, resp.Link.Id); link.PreviewClipId != picked.Id {
			t.Errorf("PreviewClipId = %d, want %d", link.PreviewClipId, picked.Id)
		}
	})
}

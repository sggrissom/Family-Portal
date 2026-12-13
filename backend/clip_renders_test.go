package backend

import (
	"context"
	"errors"
	"image/jpeg"
	"io"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"go.hasen.dev/vbolt"
)

type clipRenderFixture struct {
	clipThumbFixture
	renders *clipRenderWorker
}

func setupClipRenders(t *testing.T) clipRenderFixture {
	t.Helper()
	fx := clipRenderFixture{clipThumbFixture: setupClipThumbs(t)}
	fx.renders = newClipRenderWorker(fx.db, fx.worker.tools, t.TempDir())
	t.Cleanup(fx.renders.cancel)
	return fx
}

func (fx clipRenderFixture) request(t *testing.T, bounds ...ClipBounds) (ids []int) {
	t.Helper()
	vbolt.WithWriteTx(fx.db, func(tx *vbolt.Tx) {
		for _, b := range bounds {
			ids = append(ids, requestClipRenderTx(tx, b))
		}
		vbolt.TxCommit(tx)
	})
	return
}

func (fx clipRenderFixture) render(t *testing.T, b ClipBounds) (render ClipRender) {
	t.Helper()
	vbolt.WithReadTx(fx.db, func(tx *vbolt.Tx) { render, _ = getClipRender(tx, b) })
	return
}

// renderedSeconds reads the render's file back from the media store and
// measures it with ffprobe.
func (fx clipRenderFixture) renderedProbe(t *testing.T, store MediaStore, render ClipRender) videoProbe {
	t.Helper()
	body, err := store.Open(context.Background(), render.Key)
	if err != nil {
		t.Fatalf("rendered file %q: %v", render.Key, err)
	}
	defer body.Close()
	path := filepath.Join(t.TempDir(), "render.mp4")
	f, err := os.Create(path)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := io.Copy(f, body); err != nil {
		t.Fatal(err)
	}
	f.Close()
	probe, err := fx.worker.tools.probe(context.Background(), path)
	if err != nil {
		t.Fatalf("rendered file is not a video: %v", err)
	}
	return probe
}

func assertSeconds(t *testing.T, probe videoProbe, want float64) {
	t.Helper()
	got := probe.Duration.Seconds()
	if got < want-0.1 || got > want+0.1 {
		t.Fatalf("rendered duration = %.3fs, want %.3fs", got, want)
	}
}

func TestClipRenderHoldsOnlyTheFrozenStretch(t *testing.T) {
	fx := setupClipRenders(t)
	clip := fx.createClip(t, CreateVideoClipRequest{VideoId: fx.video.Id, StartMs: 500, EndMs: 3500, PosterMs: 1000})
	bounds := ClipBounds{ClipId: clip.Id, StartMs: 1000, EndMs: 2500}
	id := fx.request(t, bounds)[0]

	if got := fx.render(t, bounds); got.Ready() || got.Failed() {
		t.Fatalf("render before the worker ran = %+v, want pending", got)
	}
	if err := fx.renders.process(id); err != nil {
		t.Fatal(err)
	}
	render := fx.render(t, bounds)
	if !render.Ready() || render.Key == "" {
		t.Fatalf("render after the worker ran = %+v, want ready", render)
	}
	probe := fx.renderedProbe(t, fx.store, render)
	if strings.Count(render.Key, "/") != 1 {
		t.Fatalf("render key %q exposes an internal record path", render.Key)
	}
	assertSeconds(t, probe, 1.5)
	if probe.VideoCodec != "h264" || probe.AudioCodec != "aac" {
		t.Fatalf("rendered codecs = %q/%q, want h264/aac", probe.VideoCodec, probe.AudioCodec)
	}
}

func TestRequestsForTheSameStretchShareOneRender(t *testing.T) {
	fx := setupClipRenders(t)
	clip := fx.createClip(t, CreateVideoClipRequest{VideoId: fx.video.Id, StartMs: 500, EndMs: 3500, PosterMs: 1000})
	bounds := ClipBounds{ClipId: clip.Id, StartMs: 500, EndMs: 3500}

	first := fx.request(t, bounds)[0]
	if err := fx.renders.process(first); err != nil {
		t.Fatal(err)
	}
	rendered := fx.render(t, bounds)
	again := fx.request(t, bounds, bounds)
	if again[0] != first || again[1] != first {
		t.Fatalf("repeat requests got renders %v, want the shared render %d", again, first)
	}
	if got := fx.render(t, bounds); got.Key != rendered.Key || !got.Ready() {
		t.Fatalf("shared render after a repeat request = %+v, want the ready %q", got, rendered.Key)
	}

	trimmed := fx.request(t, ClipBounds{ClipId: clip.Id, StartMs: 500, EndMs: 3000})[0]
	if trimmed == first {
		t.Fatal("different bounds shared a render")
	}
}

func TestFrozenEndPastTheVideoIsTrimmed(t *testing.T) {
	fx := setupClipRenders(t)
	clip := fx.createClip(t, CreateVideoClipRequest{VideoId: fx.video.Id, StartMs: 500, EndMs: 3500, PosterMs: 1000})
	if fx.video.DurationMs != 4000 {
		t.Fatalf("test video is %dms, want 4000", fx.video.DurationMs)
	}

	pastTheEnd := ClipBounds{ClipId: clip.Id, StartMs: 3000, EndMs: 6000}
	tooShort := ClipBounds{ClipId: clip.Id, StartMs: 3700, EndMs: 6000}
	ids := fx.request(t, pastTheEnd, tooShort)
	for _, id := range ids {
		if err := fx.renders.process(id); err != nil {
			t.Fatal(err)
		}
	}

	render := fx.render(t, pastTheEnd)
	if !render.Ready() {
		t.Fatalf("render past the end = %+v, want ready", render)
	}
	assertSeconds(t, fx.renderedProbe(t, fx.store, render), 1.0)

	if short := fx.render(t, tooShort); !short.Failed() || short.Key != "" {
		t.Fatalf("render with 0.3s left = %+v, want failed with no file", short)
	}
}

func TestClipRenderRetriesAFewTimesThenFails(t *testing.T) {
	fx := setupClipRenders(t)
	clip := fx.createClip(t, CreateVideoClipRequest{VideoId: fx.video.Id, StartMs: 500, EndMs: 3500, PosterMs: 1000})
	bounds := ClipBounds{ClipId: clip.Id, StartMs: 500, EndMs: 3500}
	id := fx.request(t, bounds)[0]

	fx.renders.tools.ffmpeg = "false"
	for i := 1; i < maxClipRenderAttempts; i++ {
		if err := fx.renders.process(id); !errors.Is(err, errRetryLater) {
			t.Fatalf("failed attempt %d = %v, want retry later", i, err)
		}
		if got := fx.render(t, bounds); got.Failed() {
			t.Fatalf("render failed for good after %d attempts", i)
		}
	}
	if err := fx.renders.process(id); err != nil {
		t.Fatalf("last failed attempt = %v, want the job dropped", err)
	}
	if got := fx.render(t, bounds); !got.Failed() {
		t.Fatalf("render after %d failed attempts = %+v, want failed", maxClipRenderAttempts, got)
	}
}

func TestClipRenderWorkerPicksUpMissingRendersAtStart(t *testing.T) {
	fx := setupClipRenders(t)
	clip := fx.createClip(t, CreateVideoClipRequest{VideoId: fx.video.Id, StartMs: 500, EndMs: 3500, PosterMs: 1000})
	bounds := ClipBounds{ClipId: clip.Id, StartMs: 1000, EndMs: 2000}
	fx.request(t, bounds)

	fx.renders.begin()
	t.Cleanup(func() {
		ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
		defer cancel()
		fx.renders.stopWait(ctx)
	})
	deadline := time.Now().Add(30 * time.Second)
	for !fx.render(t, bounds).Ready() {
		if time.Now().After(deadline) {
			t.Fatalf("render left at start = %+v, never made", fx.render(t, bounds))
		}
		time.Sleep(20 * time.Millisecond)
	}
}

func TestClipRendersWaitForTheirVideoToBeReady(t *testing.T) {
	fx := setupVideoWorker(t)
	waiting := newClipRenderWorker(fx.db, fx.worker.tools, t.TempDir())
	previous := globalClipRenderWorker
	globalClipRenderWorker = waiting
	t.Cleanup(func() { globalClipRenderWorker = previous })

	data := makeClip(t, fx.worker.tools, "restored.mp4",
		"-f", "lavfi", "-i", "testsrc=size=320x240:rate=30", "-t", "2", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-f", "mp4")
	video := fx.upload(t, "restored.mp4", "video/mp4", data)
	clip := VideoClip{FamilyId: fx.familyId, SourceImageId: video.Id, StartMs: 0, EndMs: 1000, PosterMs: 500, Revision: 1}
	var renderId int
	vbolt.WithWriteTx(fx.db, func(tx *vbolt.Tx) {
		clip.Id = vbolt.NextIntId(tx, VideoClipBkt)
		writeVideoClipTx(tx, clip)
		renderId = requestClipRenderTx(tx, ClipBounds{ClipId: clip.Id, StartMs: 0, EndMs: 1000})
		vbolt.TxCommit(tx)
	})
	if err := waiting.process(renderId); err != nil {
		t.Fatal(err)
	}

	if err := fx.worker.process(video.Id); err != nil {
		t.Fatal(err)
	}
	if !waiting.has(renderId) {
		t.Fatal("render of a newly ready video was not queued")
	}
}

func TestClipRendersDoNotCountTowardTheUploadAllowance(t *testing.T) {
	fx := setupClipRenders(t)
	clip := fx.createClip(t, CreateVideoClipRequest{VideoId: fx.video.Id, StartMs: 500, EndMs: 3500, PosterMs: 1000})
	before := fx.usage(t)
	id := fx.request(t, ClipBounds{ClipId: clip.Id, StartMs: 500, EndMs: 3500})[0]
	if err := fx.renders.process(id); err != nil {
		t.Fatal(err)
	}
	if got := fx.usage(t); got != before {
		t.Fatalf("usage = %d after a render, want unchanged %d", got, before)
	}
}

// keepRenders stands in for the live records that refer to renders.
func keepRenders(t *testing.T, kept *[]ClipBounds) {
	t.Helper()
	previous := clipRenderUsers
	clipRenderUsers = append(append([]func(*vbolt.Tx) []ClipBounds{}, previous...), func(*vbolt.Tx) []ClipBounds { return *kept })
	t.Cleanup(func() { clipRenderUsers = previous })
}

func TestCleanupRemovesRendersNothingLiveRefersTo(t *testing.T) {
	fx := setupClipRenders(t)
	clip := fx.createClip(t, CreateVideoClipRequest{VideoId: fx.video.Id, StartMs: 500, EndMs: 3500, PosterMs: 1000})
	kept := ClipBounds{ClipId: clip.Id, StartMs: 500, EndMs: 2000}
	dropped := ClipBounds{ClipId: clip.Id, StartMs: 2000, EndMs: 3500}
	live := []ClipBounds{kept}
	keepRenders(t, &live)
	for _, id := range fx.request(t, kept, dropped) {
		if err := fx.renders.process(id); err != nil {
			t.Fatal(err)
		}
	}
	keptRender, droppedRender := fx.render(t, kept), fx.render(t, dropped)

	if result := sweepMedia(fx.db, fx.store, time.Now()); result.Deleted != 1 {
		t.Fatalf("cleanup removed %d objects, want the unreferenced render", result.Deleted)
	}
	if _, found := fx.renderFound(t, dropped); found {
		t.Fatal("unreferenced render still recorded after cleanup")
	}
	if _, err := fx.store.Stat(context.Background(), droppedRender.Key); !errors.Is(err, ErrMediaNotFound) {
		t.Fatalf("unreferenced render's file after cleanup: %v", err)
	}
	if got := fx.render(t, kept); got.Key != keptRender.Key || !got.Ready() {
		t.Fatalf("referenced render after cleanup = %+v", got)
	}
	fx.renderedProbe(t, fx.store, keptRender)

	live = nil
	if result := sweepMedia(fx.db, fx.store, time.Now()); result.Deleted != 1 {
		t.Fatalf("cleanup removed %d objects once the last reference went, want 1", result.Deleted)
	}
	if _, err := fx.store.Stat(context.Background(), keptRender.Key); !errors.Is(err, ErrMediaNotFound) {
		t.Fatalf("render's file after its last reference went: %v", err)
	}
}

func TestDeletedClipTakesItsRendersWithIt(t *testing.T) {
	fx := setupClipRenders(t)
	clip := fx.createClip(t, CreateVideoClipRequest{VideoId: fx.video.Id, StartMs: 500, EndMs: 3500, PosterMs: 1000})
	bounds := ClipBounds{ClipId: clip.Id, StartMs: 500, EndMs: 3500}
	live := []ClipBounds{bounds}
	keepRenders(t, &live)
	if err := fx.renders.process(fx.request(t, bounds)[0]); err != nil {
		t.Fatal(err)
	}
	key := fx.render(t, bounds).Key

	if _, err := callAs(t, fx.resultsFixture, DeleteVideoClip, DeleteVideoClipRequest{Id: clip.Id, Revision: clip.Revision}); err != nil {
		t.Fatal(err)
	}
	sweepMedia(fx.db, fx.store, time.Now())
	if _, found := fx.renderFound(t, bounds); found {
		t.Fatal("deleted clip's render still recorded")
	}
	if _, err := fx.store.Stat(context.Background(), key); !errors.Is(err, ErrMediaNotFound) {
		t.Fatalf("deleted clip's render file after cleanup: %v", err)
	}
}

func TestRenderFinishedAfterCleanupLeavesNothingBehind(t *testing.T) {
	fx := setupClipRenders(t)
	clip := fx.createClip(t, CreateVideoClipRequest{VideoId: fx.video.Id, StartMs: 500, EndMs: 3500, PosterMs: 1000})
	bounds := ClipBounds{ClipId: clip.Id, StartMs: 500, EndMs: 3500}
	id := fx.request(t, bounds)[0]

	fx.renders.beforeSave = func() { sweepMedia(fx.db, fx.store, time.Now()) }
	if err := fx.renders.process(id); err != nil {
		t.Fatal(err)
	}
	if _, found := fx.renderFound(t, bounds); found {
		t.Fatal("a render cleaned up mid-way was recorded again")
	}
	if result := sweepMedia(fx.db, fx.store, time.Now()); result.Deleted != 1 {
		t.Fatalf("cleanup removed %d objects, want the orphaned render file", result.Deleted)
	}
}

func (fx clipRenderFixture) renderFound(t *testing.T, b ClipBounds) (render ClipRender, found bool) {
	t.Helper()
	vbolt.WithReadTx(fx.db, func(tx *vbolt.Tx) { render, found = getClipRender(tx, b) })
	return
}

func TestClipRenderOnTheBucket(t *testing.T) {
	fx := setupClipRenders(t)
	clip := fx.createClip(t, CreateVideoClipRequest{VideoId: fx.video.Id, StartMs: 500, EndMs: 3500, PosterMs: 1000})

	bucket := newFakeS3Store(t)
	if err := putFile(context.Background(), bucket, fx.video.PlaybackKey, fx.playbackPath(t), playbackContentType); err != nil {
		t.Fatal(err)
	}
	mediaStore = bucket

	bounds := ClipBounds{ClipId: clip.Id, StartMs: 1000, EndMs: 3000}
	if err := fx.renders.process(fx.request(t, bounds)[0]); err != nil {
		t.Fatal(err)
	}
	render := fx.render(t, bounds)
	if !render.Ready() {
		t.Fatalf("render on the bucket = %+v, want ready", render)
	}
	assertSeconds(t, fx.renderedProbe(t, bucket, render), 2.0)

	if result := sweepMedia(fx.db, bucket, time.Now()); result.Deleted != 1 {
		t.Fatalf("cleanup removed %d objects from the bucket, want the unreferenced render", result.Deleted)
	}
	if _, err := bucket.Stat(context.Background(), render.Key); !errors.Is(err, ErrMediaNotFound) {
		t.Fatalf("render in the bucket after cleanup: %v", err)
	}
}

func (fx clipRenderFixture) playbackPath(t *testing.T) string {
	t.Helper()
	path, err := fx.store.localPath(fx.video.PlaybackKey)
	if err != nil {
		t.Fatal(err)
	}
	return path
}

func TestClipStillIsTheFrameAtItsTime(t *testing.T) {
	fx := setupClipRenders(t)
	clip := fx.createClip(t, CreateVideoClipRequest{VideoId: fx.video.Id, StartMs: 500, EndMs: 3500, PosterMs: 1000})
	still := clipStill(clip.Id, 1500)
	ids := fx.request(t, still, still)
	if ids[0] != ids[1] {
		t.Fatalf("repeat requests for one still got renders %v, want one", ids)
	}
	if stretch := fx.request(t, ClipBounds{ClipId: clip.Id, StartMs: 500, EndMs: 3500})[0]; stretch == ids[0] {
		t.Fatal("a still shared a render with a stretch")
	}
	if err := fx.renders.process(ids[0]); err != nil {
		t.Fatal(err)
	}
	render := fx.render(t, still)
	if !render.Ready() || render.Key == "" {
		t.Fatalf("still after the worker ran = %+v, want ready", render)
	}
	body, err := fx.store.Open(context.Background(), render.Key)
	if err != nil {
		t.Fatal(err)
	}
	defer body.Close()
	img, err := jpeg.Decode(body)
	if err != nil {
		t.Fatalf("still is not a JPEG: %v", err)
	}
	if size := img.Bounds().Size(); size.X != 320 || size.Y != 240 {
		t.Fatalf("still is %v, want the video's 320x240 frame", size)
	}

	pastTheEnd := clipStill(clip.Id, 5000)
	if err := fx.renders.process(fx.request(t, pastTheEnd)[0]); err != nil {
		t.Fatal(err)
	}
	if got := fx.render(t, pastTheEnd); !got.Failed() {
		t.Fatalf("still past the video's end = %+v, want failed", got)
	}
}

func TestRequestingAFailedRenderTriesAgain(t *testing.T) {
	fx := setupClipRenders(t)
	clip := fx.createClip(t, CreateVideoClipRequest{VideoId: fx.video.Id, StartMs: 500, EndMs: 3500, PosterMs: 1000})
	stretch := ClipBounds{ClipId: clip.Id, StartMs: 500, EndMs: 3500}
	still := clipStill(clip.Id, 1000)

	ffmpeg := fx.renders.tools.ffmpeg
	fx.renders.tools.ffmpeg = "false"
	for _, id := range fx.request(t, stretch, still) {
		for i := 0; i < maxClipRenderAttempts; i++ {
			fx.renders.process(id)
		}
	}
	for _, b := range []ClipBounds{stretch, still} {
		if got := fx.render(t, b); !got.Failed() {
			t.Fatalf("render %+v after failing every attempt = %+v, want failed", b, got)
		}
	}

	fx.renders.tools.ffmpeg = ffmpeg
	for _, id := range fx.request(t, stretch, still) {
		if err := fx.renders.process(id); err != nil {
			t.Fatal(err)
		}
	}
	for _, b := range []ClipBounds{stretch, still} {
		if got := fx.render(t, b); !got.Ready() || got.Key == "" {
			t.Fatalf("render %+v requested again after failing = %+v, want ready", b, got)
		}
	}
}

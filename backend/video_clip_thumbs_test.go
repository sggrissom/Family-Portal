package backend

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"image/jpeg"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"go.hasen.dev/vbolt"
)

type clipThumbFixture struct {
	videoWorkerFixture
	thumbs *clipThumbWorker
	video  Image
}

func setupClipThumbs(t *testing.T) clipThumbFixture {
	t.Helper()
	fx := clipThumbFixture{videoWorkerFixture: setupVideoWorker(t)}
	fx.thumbs = newClipThumbWorker(fx.db, fx.worker.tools, t.TempDir())
	data := makeClip(t, fx.worker.tools, "counter.mp4",
		"-f", "lavfi", "-i", "testsrc=size=320x240:rate=30", "-f", "lavfi", "-i", "sine=frequency=440",
		"-t", "4", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", "-f", "mp4")
	uploaded := fx.upload(t, "counter.mp4", "video/mp4", data)
	if err := fx.worker.process(uploaded.Id); err != nil {
		t.Fatal(err)
	}
	fx.video = imageForTest(t, fx.db, uploaded.Id)
	if fx.video.Status != PhotoReady {
		t.Fatalf("test video not ready: %q", fx.video.ProcessingError)
	}
	return fx
}

func (fx clipThumbFixture) fetchThumb(t *testing.T, user User, clip VideoClip) *httptest.ResponseRecorder {
	t.Helper()
	path := clip.ThumbUrl
	if path == "" {
		path = fmt.Sprintf("/api/photo/%d/clip/%d/0", clip.SourceImageId, clip.Id)
	}
	req := httptest.NewRequest(http.MethodGet, path, nil)
	req = req.WithContext(context.WithValue(req.Context(), UserContextKey, user))
	rec := httptest.NewRecorder()
	servePhotoHandler(rec, req)
	return rec
}

func (fx clipThumbFixture) listedClip(t *testing.T, id int) VideoClip {
	t.Helper()
	for _, c := range fx.listClips(t, fx.video.Id) {
		if c.Id == id {
			return c
		}
	}
	t.Fatalf("clip %d not listed", id)
	return VideoClip{}
}

func (fx clipThumbFixture) movePoster(t *testing.T, clipId, posterMs int) {
	t.Helper()
	clip := fx.listedClip(t, clipId)
	_, err := callAs(t, fx.resultsFixture, UpdateVideoClip, UpdateVideoClipRequest{
		Id: clip.Id, Revision: clip.Revision, StartMs: clip.StartMs, EndMs: clip.EndMs, PosterMs: posterMs, Title: clip.Title,
	})
	if err != nil {
		t.Fatal(err)
	}
}

func decodeThumb(t *testing.T, rec *httptest.ResponseRecorder) []byte {
	t.Helper()
	if rec.Code != http.StatusOK || rec.Header().Get("Content-Type") != "image/jpeg" {
		t.Fatalf("thumb fetch = %d %q", rec.Code, rec.Header().Get("Content-Type"))
	}
	if _, err := jpeg.Decode(bytes.NewReader(rec.Body.Bytes())); err != nil {
		t.Fatalf("thumb is not a jpeg: %v", err)
	}
	return rec.Body.Bytes()
}

func TestClipThumbnailIsGrabbedAtThePosterAndReplacedWhenItMoves(t *testing.T) {
	fx := setupClipThumbs(t)
	usageBefore := fx.usage(t)

	clip := fx.createClip(t, CreateVideoClipRequest{VideoId: fx.video.Id, StartMs: 500, EndMs: 3500, PosterMs: 1000})
	if clip.ThumbUrl != "" {
		t.Fatalf("new clip already has a thumbnail %q", clip.ThumbUrl)
	}
	if rec := fx.fetchThumb(t, fx.owner, clip); rec.Code != http.StatusNotFound {
		t.Fatalf("thumb before it exists = %d, want not found", rec.Code)
	}

	if err := fx.thumbs.process(clip.Id); err != nil {
		t.Fatal(err)
	}
	first := fx.listedClip(t, clip.Id)
	if first.ThumbUrl == "" {
		t.Fatal("no thumbnail after the worker ran")
	}
	firstFrame := decodeThumb(t, fx.fetchThumb(t, fx.owner, first))

	fx.movePoster(t, clip.Id, 3000)
	if err := fx.thumbs.process(clip.Id); err != nil {
		t.Fatal(err)
	}
	second := fx.listedClip(t, clip.Id)
	if second.ThumbUrl == "" || second.ThumbUrl == first.ThumbUrl {
		t.Fatalf("thumb url after moving the poster = %q, was %q", second.ThumbUrl, first.ThumbUrl)
	}
	if bytes.Equal(decodeThumb(t, fx.fetchThumb(t, fx.owner, second)), firstFrame) {
		t.Fatal("thumbnail did not change with the poster time")
	}

	if got := fx.usage(t); got != usageBefore {
		t.Fatalf("usage = %d after clips and thumbnails, want unchanged %d", got, usageBefore)
	}

	var stored []string
	walkStore := func() {
		stored = nil
		vbolt.WithReadTx(fx.db, func(tx *vbolt.Tx) {
			vbolt.IterateAll(tx, MediaDeletionBkt, func(_ int, d MediaDeletion) bool {
				stored = append(stored, d.Key)
				return true
			})
		})
	}
	walkStore()
	if len(stored) != 1 {
		t.Fatalf("queued deletions = %v, want the replaced thumbnail", stored)
	}
	oldKey := stored[0]
	if _, err := fx.store.Stat(context.Background(), oldKey); err != nil {
		t.Fatalf("old thumbnail gone before the cleanup job: %v", err)
	}
	sweepMedia(fx.db, fx.store, time.Now())
	if _, err := fx.store.Stat(context.Background(), oldKey); !errors.Is(err, ErrMediaNotFound) {
		t.Fatalf("old thumbnail after cleanup: %v", err)
	}
	decodeThumb(t, fx.fetchThumb(t, fx.owner, second))
}

func TestClipThumbnailWaitsForAMovedPoster(t *testing.T) {
	fx := setupClipThumbs(t)
	clip := fx.createClip(t, CreateVideoClipRequest{VideoId: fx.video.Id, StartMs: 500, EndMs: 3500, PosterMs: 1000})

	fx.thumbs.beforeSave = func(clipId int) { fx.movePoster(t, clipId, 2000) }
	if err := fx.thumbs.process(clip.Id); err != nil {
		t.Fatal(err)
	}
	fx.thumbs.beforeSave = nil
	if got := fx.listedClip(t, clip.Id); got.ThumbUrl != "" {
		t.Fatalf("kept a frame for a poster time that moved: %q", got.ThumbUrl)
	}
	if err := fx.thumbs.process(clip.Id); err != nil {
		t.Fatal(err)
	}
	if got := fx.listedClip(t, clip.Id); got.ThumbUrl == "" {
		t.Fatal("no thumbnail for the new poster time")
	}
}

func TestClipsGetThumbnailsOnceTheirVideoIsReady(t *testing.T) {
	fx := setupVideoWorker(t)
	waiting := newClipThumbWorker(fx.db, fx.worker.tools, t.TempDir())
	previous := globalClipThumbWorker
	globalClipThumbWorker = waiting
	t.Cleanup(func() { globalClipThumbWorker = previous })

	data := makeClip(t, fx.worker.tools, "restored.mp4",
		"-f", "lavfi", "-i", "testsrc=size=320x240:rate=30", "-t", "2", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-f", "mp4")
	video := fx.upload(t, "restored.mp4", "video/mp4", data)
	clip := VideoClip{FamilyId: fx.familyId, SourceImageId: video.Id, StartMs: 0, EndMs: 1000, PosterMs: 500, Revision: 1}
	vbolt.WithWriteTx(fx.db, func(tx *vbolt.Tx) {
		clip.Id = vbolt.NextIntId(tx, VideoClipBkt)
		writeVideoClipTx(tx, clip)
		vbolt.TxCommit(tx)
	})

	if err := fx.worker.process(video.Id); err != nil {
		t.Fatal(err)
	}
	if !waiting.has(clip.Id) {
		t.Fatal("clip of a newly ready video was not queued for a thumbnail")
	}
}

func TestClipThumbnailFollowsVideoAccess(t *testing.T) {
	fx := setupClipThumbs(t)
	clip := fx.createClip(t, CreateVideoClipRequest{VideoId: fx.video.Id, StartMs: 500, EndMs: 2500, PosterMs: 1500})
	if err := fx.thumbs.process(clip.Id); err != nil {
		t.Fatal(err)
	}
	clip = fx.listedClip(t, clip.Id)

	viewer := fx.member(t, "viewer-thumbs@example.com", AccessView)
	decodeThumb(t, fx.fetchThumb(t, viewer.owner, clip))

	if rec := fx.fetchThumb(t, fx.outsiderUser(t), clip); rec.Code != http.StatusNotFound {
		t.Fatalf("other family fetched a clip thumbnail: %d", rec.Code)
	}

	vbolt.WithWriteTx(fx.db, func(tx *vbolt.Tx) {
		if membership, found := FindMembership(tx, viewer.owner.Id, fx.familyId); found {
			deleteMembershipTx(tx, membership)
		}
		vbolt.TxCommit(tx)
	})
	if rec := fx.fetchThumb(t, viewer.owner, clip); rec.Code != http.StatusNotFound {
		t.Fatalf("revoked member fetched a clip thumbnail: %d", rec.Code)
	}

	other := fx.addReadyVideo(t, "other.mov", 10_000)
	wrongVideo := clip
	wrongVideo.ThumbUrl = fmt.Sprintf("/api/photo/%d/clip/%d/1500", other.Id, clip.Id)
	if rec := fx.fetchThumb(t, fx.owner, wrongVideo); rec.Code != http.StatusNotFound {
		t.Fatalf("clip thumbnail served under another video: %d", rec.Code)
	}
}

func TestDeletedClipLeavesNoThumbnail(t *testing.T) {
	fx := setupClipThumbs(t)
	clip := fx.createClip(t, CreateVideoClipRequest{VideoId: fx.video.Id, StartMs: 500, EndMs: 2500, PosterMs: 1500})
	if err := fx.thumbs.process(clip.Id); err != nil {
		t.Fatal(err)
	}
	clip = fx.listedClip(t, clip.Id)
	decodeThumb(t, fx.fetchThumb(t, fx.owner, clip))

	if _, err := callAs(t, fx.resultsFixture, DeleteVideoClip, DeleteVideoClipRequest{Id: clip.Id, Revision: clip.Revision}); err != nil {
		t.Fatal(err)
	}
	if rec := fx.fetchThumb(t, fx.owner, clip); rec.Code != http.StatusNotFound {
		t.Fatalf("deleted clip's thumbnail = %d", rec.Code)
	}
	if result := sweepMedia(fx.db, fx.store, time.Now()); result.Deleted != 1 {
		t.Fatalf("cleanup removed %d objects, want the clip's thumbnail", result.Deleted)
	}
}

func storedClips(t *testing.T, db *vbolt.DB, videoId int) (records, indexed int) {
	t.Helper()
	vbolt.WithReadTx(db, func(tx *vbolt.Tx) {
		vbolt.IterateAll(tx, VideoClipBkt, func(_ int, clip VideoClip) bool {
			records++
			return true
		})
		vbolt.ReadTermCount(tx, VideoClipBySourceIndex, &videoId, &indexed)
	})
	return
}

func TestDeletedVideoTakesItsClipsAndThumbnails(t *testing.T) {
	fx := setupClipThumbs(t)
	first := fx.createClip(t, CreateVideoClipRequest{VideoId: fx.video.Id, StartMs: 500, EndMs: 2500, PosterMs: 1500})
	second := fx.createClip(t, CreateVideoClipRequest{VideoId: fx.video.Id, StartMs: 1000, EndMs: 3500, PosterMs: 3000})
	var thumbKeys []string
	for _, id := range []int{first.Id, second.Id} {
		if err := fx.thumbs.process(id); err != nil {
			t.Fatal(err)
		}
		vbolt.WithReadTx(fx.db, func(tx *vbolt.Tx) {
			var clip VideoClip
			vbolt.Read(tx, VideoClipBkt, id, &clip)
			thumbKeys = append(thumbKeys, clip.ThumbKey)
		})
	}
	for _, key := range thumbKeys {
		if _, err := fx.store.Stat(context.Background(), key); err != nil {
			t.Fatalf("thumbnail %q missing before the delete: %v", key, err)
		}
	}

	if _, err := callAs(t, fx.resultsFixture, DeletePhoto, DeletePhotoRequest{Id: fx.video.Id}); err != nil {
		t.Fatalf("DeletePhoto error = %v", err)
	}

	if records, indexed := storedClips(t, fx.db, fx.video.Id); records != 0 || indexed != 0 {
		t.Fatalf("after deleting the video: %d clip records, %d index entries", records, indexed)
	}
	sweepMedia(fx.db, fx.store, time.Now())
	for _, key := range thumbKeys {
		if _, err := fx.store.Stat(context.Background(), key); !errors.Is(err, ErrMediaNotFound) {
			t.Fatalf("thumbnail %q after cleanup: %v", key, err)
		}
	}
}

func TestClipThumbnailRetriesAFailedGrabAFewTimes(t *testing.T) {
	fx := setupClipThumbs(t)
	clip := fx.createClip(t, CreateVideoClipRequest{VideoId: fx.video.Id, StartMs: 500, EndMs: 3500, PosterMs: 1000})

	tools := fx.thumbs.tools
	fx.thumbs.tools.ffmpeg = "false"
	for i := 1; i < maxClipThumbAttempts; i++ {
		if err := fx.thumbs.process(clip.Id); !errors.Is(err, errRetryLater) {
			t.Fatalf("failed attempt %d = %v, want retry later", i, err)
		}
	}
	if err := fx.thumbs.process(clip.Id); err != nil {
		t.Fatalf("last failed attempt = %v, want the job dropped", err)
	}

	fx.thumbs.tools = tools
	if err := fx.thumbs.process(clip.Id); err != nil {
		t.Fatal(err)
	}
	if got := fx.listedClip(t, clip.Id); got.ThumbUrl == "" {
		t.Fatal("no thumbnail once ffmpeg works again")
	}
}

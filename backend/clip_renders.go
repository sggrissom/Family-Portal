package backend

import (
	"context"
	"family/cfg"
	"fmt"
	"os"
	"path/filepath"
	"time"

	"go.hasen.dev/vbolt"
	"go.hasen.dev/vpack"
)

// A clip render is a clip's frozen stretch cut into its own playback file, for
// sharing outside the family (ADR 0005). Renders are keyed by clip and bounds,
// so every request for the same stretch shares one file. A zero-length render
// is a still: the frame at that time, kept as a frozen poster.

const maxClipRenderAttempts = 3

type ClipBounds struct {
	ClipId  int
	StartMs int
	EndMs   int
}

type ClipRenderStatus int

const (
	ClipRenderPending ClipRenderStatus = iota
	ClipRenderReady
	ClipRenderFailed
)

type ClipRender struct {
	Id        int
	ClipId    int
	StartMs   int
	EndMs     int
	Status    ClipRenderStatus
	Key       string
	CreatedAt time.Time
}

func clipStill(clipId, ms int) ClipBounds {
	return ClipBounds{ClipId: clipId, StartMs: ms, EndMs: ms}
}

func (b ClipBounds) still() bool { return b.StartMs == b.EndMs }

func (r ClipRender) Ready() bool  { return r.Status == ClipRenderReady }
func (r ClipRender) Failed() bool { return r.Status == ClipRenderFailed }

func (r ClipRender) bounds() ClipBounds {
	return ClipBounds{ClipId: r.ClipId, StartMs: r.StartMs, EndMs: r.EndMs}
}

func PackClipRender(self *ClipRender, buf *vpack.Buffer) {
	vpack.Version(1, buf)
	vpack.Int(&self.Id, buf)
	vpack.Int(&self.ClipId, buf)
	vpack.Int(&self.StartMs, buf)
	vpack.Int(&self.EndMs, buf)
	vpack.IntEnum(&self.Status, buf)
	vpack.String(&self.Key, buf)
	vpack.Time(&self.CreatedAt, buf)
}

var ClipRenderBkt = vbolt.Bucket(&cfg.Info, "clip_renders", vpack.FInt, PackClipRender)
var ClipRenderByClipIndex = vbolt.Index(&cfg.Info, "clip_renders_by_clip", vpack.FInt, vpack.FInt)

func clipRendersOf(tx *vbolt.Tx, clipId int) []ClipRender {
	var ids []int
	vbolt.ReadTermTargets(tx, ClipRenderByClipIndex, clipId, &ids, vbolt.Window{})
	renders := []ClipRender{}
	if len(ids) > 0 {
		vbolt.ReadSlice(tx, ClipRenderBkt, ids, &renders)
	}
	return renders
}

func getClipRender(tx *vbolt.Tx, b ClipBounds) (ClipRender, bool) {
	for _, r := range clipRendersOf(tx, b.ClipId) {
		if r.bounds() == b {
			return r, true
		}
	}
	return ClipRender{}, false
}

func writeClipRenderTx(tx *vbolt.Tx, r *ClipRender) {
	vbolt.Write(tx, ClipRenderBkt, r.Id, r)
	vbolt.SetTargetSingleTerm(tx, ClipRenderByClipIndex, r.Id, r.ClipId)
}

// requestClipRenderTx returns the render for these bounds, recording a new
// one when there is none and retrying one that failed. Pass the id to
// queueClipRenders after committing.
func requestClipRenderTx(tx *vbolt.Tx, b ClipBounds) int {
	if r, ok := getClipRender(tx, b); ok {
		if r.Failed() {
			r.Status = ClipRenderPending
			writeClipRenderTx(tx, &r)
		}
		return r.Id
	}
	r := ClipRender{Id: vbolt.NextIntId(tx, ClipRenderBkt), ClipId: b.ClipId, StartMs: b.StartMs, EndMs: b.EndMs, CreatedAt: time.Now()}
	writeClipRenderTx(tx, &r)
	return r.Id
}

// clipRenderUsers each name the renders a live record still needs. The media
// cleanup job removes every other render.
var clipRenderUsers []func(tx *vbolt.Tx) []ClipBounds

func releaseUnusedClipRendersTx(tx *vbolt.Tx) (released int) {
	used := map[ClipBounds]bool{}
	for _, user := range clipRenderUsers {
		for _, b := range user(tx) {
			used[b] = true
		}
	}
	var unused []ClipRender
	vbolt.IterateAll(tx, ClipRenderBkt, func(_ int, r ClipRender) bool {
		if !used[r.bounds()] || !vbolt.HasKey(tx, VideoClipBkt, r.ClipId) {
			unused = append(unused, r)
		}
		return true
	})
	for _, r := range unused {
		queueMediaDeletionTx(tx, r.Key)
		vbolt.Delete(tx, ClipRenderBkt, r.Id)
		vbolt.DeleteTargetTerms(tx, ClipRenderByClipIndex, r.Id)
	}
	return len(unused)
}

func queueClipRenders(ids ...int) {
	if globalClipRenderWorker != nil {
		globalClipRenderWorker.add(ids...)
	}
}

type clipRenderWorker struct {
	*backlogWorker[int]
	db       *vbolt.DB
	tools    mediaTools
	scratch  string
	ctx      context.Context
	cancel   context.CancelFunc
	failures map[int]int

	beforeSave func()
}

var globalClipRenderWorker *clipRenderWorker

func newClipRenderWorker(db *vbolt.DB, tools mediaTools, scratch string) *clipRenderWorker {
	ctx, cancel := context.WithCancel(context.Background())
	w := &clipRenderWorker{db: db, tools: tools, scratch: scratch, ctx: ctx, cancel: cancel, failures: map[int]int{}}
	w.backlogWorker = newBacklogWorker("Clip render worker", w.process)
	return w
}

func startClipRenderWorker(db *vbolt.DB, tools mediaTools, scratch string) {
	w := newClipRenderWorker(db, tools, scratch)
	globalClipRenderWorker = w
	w.begin()
}

func (w *clipRenderWorker) begin() {
	w.run(func() []int { return pendingClipRenders(w.db) })
}

func stopClipRenderWorker(ctx context.Context) bool {
	if globalClipRenderWorker == nil {
		return true
	}
	globalClipRenderWorker.cancel()
	return globalClipRenderWorker.stopWait(ctx)
}

func pendingClipRenders(db *vbolt.DB) (ids []int) {
	vbolt.WithReadTx(db, func(tx *vbolt.Tx) {
		vbolt.IterateAll(tx, ClipRenderBkt, func(id int, r ClipRender) bool {
			if r.Status == ClipRenderPending {
				ids = append(ids, id)
			}
			return true
		})
	})
	return
}

func queueClipRendersFor(db *vbolt.DB, videoId int) {
	if globalClipRenderWorker == nil {
		return
	}
	var ids []int
	vbolt.WithReadTx(db, func(tx *vbolt.Tx) {
		for _, clip := range storedVideoClips(tx, videoId) {
			for _, r := range clipRendersOf(tx, clip.Id) {
				if r.Status == ClipRenderPending {
					ids = append(ids, r.Id)
				}
			}
		}
	})
	globalClipRenderWorker.add(ids...)
}

func (w *clipRenderWorker) process(renderId int) error {
	var render ClipRender
	var video Image
	vbolt.WithReadTx(w.db, func(tx *vbolt.Tx) {
		vbolt.Read(tx, ClipRenderBkt, renderId, &render)
		var clip VideoClip
		vbolt.Read(tx, VideoClipBkt, render.ClipId, &clip)
		video = GetImageById(tx, clip.SourceImageId)
	})
	if render.Id == 0 || render.Status != ClipRenderPending || !video.IsVideo() || video.Status != PhotoReady || video.PlaybackKey == "" {
		return nil
	}
	still := render.bounds().still()
	endMs := min(render.EndMs, video.DurationMs)
	if still && render.StartMs >= video.DurationMs {
		w.fail(renderId, "the still is past the end of the video")
		return nil
	}
	if !still && endMs-render.StartMs < minClipMs {
		w.fail(renderId, "nothing playable is left of the clip")
		return nil
	}
	store := activeMediaStore()
	if store == nil {
		return errRetryLater
	}
	source, err := playbackSource(store, video.PlaybackKey)
	if err != nil {
		return errRetryLater
	}
	workDir, err := os.MkdirTemp(w.scratch, "render-")
	if err != nil {
		return errRetryLater
	}
	defer os.RemoveAll(workDir)

	out, ext, contentType := filepath.Join(workDir, "render.mp4"), ".mp4", playbackContentType
	if still {
		out, ext, contentType = filepath.Join(workDir, "still.jpg"), ".jpg", "image/jpeg"
		err = w.tools.extractStill(w.ctx, source, out, render.StartMs)
	} else {
		err = w.tools.cutClip(w.ctx, source, out, render.StartMs, endMs)
	}
	if w.ctx.Err() != nil {
		return nil
	}
	if err != nil {
		w.failures[renderId]++
		if w.failures[renderId] < maxClipRenderAttempts {
			return errRetryLater
		}
		delete(w.failures, renderId)
		w.fail(renderId, err.Error())
		return nil
	}
	delete(w.failures, renderId)
	id, err := newMediaId()
	if err != nil {
		return errRetryLater
	}
	key := "renders/" + id + ext
	if err := putFile(w.ctx, store, key, out, contentType); err != nil {
		return errRetryLater
	}
	if w.beforeSave != nil {
		w.beforeSave()
	}
	orphaned := false
	vbolt.WithWriteTx(w.db, func(tx *vbolt.Tx) {
		var current ClipRender
		vbolt.Read(tx, ClipRenderBkt, renderId, &current)
		if orphaned = current.Id == 0 || current.Status != ClipRenderPending; orphaned {
			queueMediaDeletionTx(tx, key)
		} else {
			current.Status, current.Key = ClipRenderReady, key
			writeClipRenderTx(tx, &current)
		}
		vbolt.TxCommit(tx)
	})
	if orphaned {
		kickMediaJanitor()
	}
	return nil
}

func (w *clipRenderWorker) fail(renderId int, reason string) {
	vbolt.WithWriteTx(w.db, func(tx *vbolt.Tx) {
		var current ClipRender
		vbolt.Read(tx, ClipRenderBkt, renderId, &current)
		if current.Id != 0 {
			current.Status = ClipRenderFailed
			writeClipRenderTx(tx, &current)
		}
		vbolt.TxCommit(tx)
	})
	LogWarn(LogCategoryWorker, "Clip render failed", map[string]interface{}{"renderId": renderId, "reason": reason})
}

func (t mediaTools) extractStill(ctx context.Context, src, dst string, ms int) error {
	_, err := t.run(ctx, clipThumbTimeout, t.ffmpeg, "-nostdin", "-v", "error", "-y",
		"-ss", fmt.Sprintf("%.3f", float64(ms)/1000), "-i", src, "-frames:v", "1",
		"-vf", fmt.Sprintf("scale='min(%d,iw)':-2", XLargeSize.MaxWidth), "-q:v", "3", dst)
	if err == nil {
		if info, statErr := os.Stat(dst); statErr != nil || info.Size() == 0 {
			err = fmt.Errorf("no frame at %dms", ms)
		}
	}
	return err
}

func (t mediaTools) cutClip(ctx context.Context, src, dst string, startMs, endMs int) error {
	seconds := func(ms int) string { return fmt.Sprintf("%.3f", float64(ms)/1000) }
	args := []string{"-nostdin", "-v", "error", "-y", "-threads", "2", "-filter_threads", "1",
		"-ss", seconds(startMs), "-i", src, "-t", seconds(endMs - startMs),
		"-map", "0:v:0", "-map", "0:a:0?",
		"-c:v", "libx264", "-preset", "fast", "-crf", "22", "-pix_fmt", "yuv420p", "-threads", "2",
		"-c:a", "aac", "-b:a", "160k",
		"-movflags", "+faststart", "-f", "mp4", dst}
	duration := time.Duration(endMs-startMs) * time.Millisecond
	_, err := t.run(ctx, max(2*time.Minute, 3*duration), t.ffmpeg, args...)
	return err
}

package backend

import (
	"context"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"time"

	"go.hasen.dev/vbolt"
)

const (
	clipThumbTimeout     = time.Minute
	maxClipThumbAttempts = 3
)

type clipThumbWorker struct {
	*backlogWorker[int]
	db         *vbolt.DB
	tools      mediaTools
	scratch    string
	ctx        context.Context
	cancel     context.CancelFunc
	beforeSave func(clipId int)
	failures   map[int]int
}

var globalClipThumbWorker *clipThumbWorker

func newClipThumbWorker(db *vbolt.DB, tools mediaTools, scratch string) *clipThumbWorker {
	ctx, cancel := context.WithCancel(context.Background())
	w := &clipThumbWorker{db: db, tools: tools, scratch: scratch, ctx: ctx, cancel: cancel, failures: map[int]int{}}
	w.backlogWorker = newBacklogWorker("Clip thumbnail worker", w.process)
	return w
}

func startClipThumbWorker(db *vbolt.DB, tools mediaTools, scratch string) {
	w := newClipThumbWorker(db, tools, scratch)
	globalClipThumbWorker = w
	w.run(func() []int { return clipsNeedingThumbs(db) })
}

func stopClipThumbWorker(ctx context.Context) bool {
	if globalClipThumbWorker == nil {
		return true
	}
	globalClipThumbWorker.cancel()
	return globalClipThumbWorker.stopWait(ctx)
}

// queueClipThumb asks for a fresh thumbnail; call it after committing a clip
// whose posterMs is new or changed.
func queueClipThumb(clipId int) {
	if globalClipThumbWorker != nil {
		globalClipThumbWorker.add(clipId)
	}
}

// removeClipThumbTx queues the clip's thumbnail for the media cleanup job.
// Kick the janitor after committing.
func removeClipThumbTx(tx *vbolt.Tx, clip VideoClip) {
	queueMediaDeletionTx(tx, clip.ThumbKey)
}

func queueClipThumbsFor(db *vbolt.DB, videoId int) {
	if globalClipThumbWorker == nil {
		return
	}
	var ids []int
	vbolt.WithReadTx(db, func(tx *vbolt.Tx) {
		for _, clip := range GetVideoClips(tx, videoId) {
			if clipThumbStale(clip) {
				ids = append(ids, clip.Id)
			}
		}
	})
	globalClipThumbWorker.add(ids...)
}

func clipThumbStale(clip VideoClip) bool {
	return clip.ThumbKey == "" || clip.ThumbMs != clip.PosterMs
}

func withThumbUrl(clip VideoClip) VideoClip {
	clip.ThumbUrl = ""
	if clip.ThumbKey != "" {
		clip.ThumbUrl = fmt.Sprintf("/api/photo/%d/clip/%d/%d", clip.SourceImageId, clip.Id, clip.ThumbMs)
	}
	return clip
}

func clipsNeedingThumbs(db *vbolt.DB) (ids []int) {
	vbolt.WithReadTx(db, func(tx *vbolt.Tx) {
		vbolt.IterateAll(tx, VideoClipBkt, func(id int, clip VideoClip) bool {
			if clipThumbStale(clip) {
				ids = append(ids, id)
			}
			return true
		})
	})
	return
}

func (w *clipThumbWorker) process(clipId int) error {
	var clip VideoClip
	var video Image
	vbolt.WithReadTx(w.db, func(tx *vbolt.Tx) {
		vbolt.Read(tx, VideoClipBkt, clipId, &clip)
		video = GetImageById(tx, clip.SourceImageId)
	})
	if clip.Id == 0 || !clipThumbStale(clip) || !video.IsVideo() || video.Status != PhotoReady || video.PlaybackKey == "" {
		delete(w.failures, clipId)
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
	workDir, err := os.MkdirTemp(w.scratch, "clip-")
	if err != nil {
		return errRetryLater
	}
	defer os.RemoveAll(workDir)

	posterMs := clip.PosterMs
	frame := filepath.Join(workDir, "frame.jpg")
	_, err = w.tools.run(w.ctx, clipThumbTimeout, w.tools.ffmpeg, "-nostdin", "-v", "error", "-y",
		"-ss", fmt.Sprintf("%.3f", float64(posterMs)/1000), "-i", source, "-frames:v", "1", "-q:v", "2", frame)
	if w.ctx.Err() != nil {
		return nil
	}
	thumb := filepath.Join(workDir, "thumb.jpg")
	if err == nil {
		_, err = writeFrameThumb(frame, thumb)
	}
	if err != nil {
		w.failures[clipId]++
		if w.failures[clipId] < maxClipThumbAttempts {
			return errRetryLater
		}
		delete(w.failures, clipId)
		LogWarn(LogCategoryWorker, "Clip thumbnail could not be made", map[string]interface{}{"clipId": clipId, "error": err.Error()})
		return nil
	}
	delete(w.failures, clipId)
	id, err := newMediaId()
	if err != nil {
		return errRetryLater
	}
	key := "clips/" + strconv.Itoa(clip.Id) + "/" + id + ".jpg"
	if err := putFile(w.ctx, store, key, thumb, "image/jpeg"); err != nil {
		return errRetryLater
	}

	if w.beforeSave != nil {
		w.beforeSave(clipId)
	}
	vbolt.WithWriteTx(w.db, func(tx *vbolt.Tx) {
		var current VideoClip
		vbolt.Read(tx, VideoClipBkt, clipId, &current)
		if current.Id == 0 || current.PosterMs != posterMs {
			queueMediaDeletionTx(tx, key)
		} else {
			removeClipThumbTx(tx, current)
			current.ThumbKey, current.ThumbMs = key, posterMs
			writeVideoClipTx(tx, current)
		}
		vbolt.TxCommit(tx)
	})
	kickMediaJanitor()
	return nil
}

// playbackSource gives ffmpeg the playback file: a path for local storage,
// otherwise a short-lived URL it can seek in.
func playbackSource(store MediaStore, key string) (string, error) {
	if lp, ok := store.(localPather); ok {
		return lp.localPath(key)
	}
	url, _, err := store.PlaybackURL(key, MediaURLOptions{ContentType: playbackContentType, TTL: 10 * time.Minute})
	return url, err
}

func serveClipThumb(w http.ResponseWriter, r *http.Request, video Image, clipPart string) {
	clipId, err := strconv.Atoi(clipPart)
	store := activeMediaStore()
	if err != nil || store == nil {
		http.Error(w, "Not found", http.StatusNotFound)
		return
	}
	var clip VideoClip
	vbolt.WithReadTx(appDb, func(tx *vbolt.Tx) { vbolt.Read(tx, VideoClipBkt, clipId, &clip) })
	if clip.Id == 0 || clip.SourceImageId != video.Id || clip.ThumbKey == "" {
		http.Error(w, "Not found", http.StatusNotFound)
		return
	}
	body, err := store.Open(r.Context(), clip.ThumbKey)
	if err != nil {
		http.Error(w, "Not found", http.StatusNotFound)
		return
	}
	defer body.Close()
	w.Header().Set("Content-Type", "image/jpeg")
	w.Header().Set("Cache-Control", "private, max-age=86400")
	io.Copy(w, body)
}

package backend

import (
	"context"
	"errors"
	"fmt"
	"os"
	"sync"
	"time"

	"go.hasen.dev/vbolt"
)

const maxRecentPhotoAttempts = 20

type PhotoAttempt struct {
	Time       time.Time `json:"time"`
	ImageId    int       `json:"imageId"`
	Reprocess  bool      `json:"reprocess"`
	Success    bool      `json:"success"`
	DurationMs int       `json:"durationMs"`
	Reason     string    `json:"reason"`
}

// PhotoWorker renders a photo's variants from the original on disk. Its
// backlog holds image ids only, so anything left Processing by a restart is
// found again by the startup sweep.
type PhotoWorker struct {
	*backlogWorker[int]
	db       *vbolt.DB
	attempts attemptLog[PhotoAttempt]

	reprocessMu sync.Mutex
	reprocess   map[int]bool
}

var globalPhotoWorker *PhotoWorker

var errPhotoRecordGone = errors.New("photo record no longer exists")

func InitializePhotoWorker(db *vbolt.DB) {
	if globalPhotoWorker != nil {
		LogInfo(LogCategoryWorker, "Photo worker already initialized, skipping")
		return
	}
	pw := newPhotoWorker(db)
	globalPhotoWorker = pw
	pw.run(func() []int { return photosNeedingProcessing(db) })
	LogInfo(LogCategoryWorker, "Photo processing worker started")
}

func newPhotoWorker(db *vbolt.DB) *PhotoWorker {
	pw := &PhotoWorker{db: db, reprocess: map[int]bool{}}
	pw.backlogWorker = newBacklogWorker("Photo worker", func(id int) error {
		pw.processPhoto(id)
		return nil
	})
	return pw
}

func photosNeedingProcessing(db *vbolt.DB) (ids []int) {
	vbolt.WithReadTx(db, func(tx *vbolt.Tx) {
		awaiting := archiveMediaAwaitingFiles(tx)
		vbolt.IterateAll(tx, ImagesBkt, func(_ int, image Image) bool {
			if !image.IsVideo() && image.Status == PhotoProcessing && !awaiting[image.Id] {
				ids = append(ids, image.Id)
			}
			return true
		})
	})
	return
}

func activePhotoWorker() *PhotoWorker {
	pw := globalPhotoWorker
	if pw == nil || !pw.isRunning() {
		return nil
	}
	return pw
}

// QueuePhotoProcessing never fails: a photo the worker can't take now stays
// Processing and the next startup sweep picks it up.
func QueuePhotoProcessing(imageIds ...int) {
	if globalPhotoWorker != nil {
		globalPhotoWorker.add(imageIds...)
	}
}

// QueuePhotoReprocessing also clears the old variants and analyses faces
// again. A restart forgets the request and the photo is processed normally.
func QueuePhotoReprocessing(imageIds ...int) {
	pw := globalPhotoWorker
	if pw == nil {
		return
	}
	pw.reprocessMu.Lock()
	for _, id := range imageIds {
		pw.reprocess[id] = true
	}
	pw.reprocessMu.Unlock()
	pw.add(imageIds...)
}

func (pw *PhotoWorker) takeReprocess(imageId int) bool {
	pw.reprocessMu.Lock()
	defer pw.reprocessMu.Unlock()
	wanted := pw.reprocess[imageId]
	delete(pw.reprocess, imageId)
	return wanted
}

func StopPhotoWorker(ctx context.Context) bool {
	if globalPhotoWorker == nil {
		return true
	}
	return globalPhotoWorker.stopWait(ctx)
}

func GetQueueLength() int {
	if globalPhotoWorker == nil {
		return 0
	}
	return globalPhotoWorker.length()
}

func (pw *PhotoWorker) processPhoto(imageId int) {
	startTime := time.Now()
	reprocess := pw.takeReprocess(imageId)

	outcome := func(success bool, reason string) {
		now := time.Now()
		pw.attempts.record(now, success, reason, PhotoAttempt{
			Time:       now,
			ImageId:    imageId,
			Reprocess:  reprocess,
			Success:    success,
			DurationMs: int(time.Since(startTime).Milliseconds()),
			Reason:     reason,
		}, maxRecentPhotoAttempts)
		if !success {
			LogWarn(LogCategoryPhoto, "Photo processing failed", map[string]interface{}{
				"photoId":   imageId,
				"reprocess": reprocess,
				"reason":    reason,
			})
		}
	}

	var image Image
	vbolt.WithReadTx(pw.db, func(tx *vbolt.Tx) { image = GetImageById(tx, imageId) })
	if image.Id == 0 || image.IsVideo() || (!reprocess && image.Status != PhotoProcessing) {
		return
	}

	err := pw.updatePhotoStatus(imageId, PhotoProcessing)
	if err != nil {
		if errors.Is(err, errPhotoRecordGone) {
			pw.discardFiles(image)
			return
		}
		outcome(false, "could not mark the photo as processing: "+err.Error())
		return
	}

	sourceData, err := os.ReadFile(photoOriginalPath(image.FilePath))
	if err != nil {
		pw.updatePhotoStatus(imageId, PhotoFailed)
		outcome(false, "original file is missing: "+err.Error())
		return
	}

	if reprocess {
		removePhotoVariants(image.FilePath)
	}

	processedImages, processedWidth, processedHeight, err := ProcessAndSaveMultipleSizes(sourceData, image.MimeType)
	if err != nil {
		pw.updatePhotoStatus(imageId, PhotoFailed)
		outcome(false, "could not decode or re-encode the image: "+err.Error())
		return
	}

	_, err = writeImageVariants(image.FilePath, processedImages)
	if err != nil {
		pw.updatePhotoStatus(imageId, PhotoFailed)
		outcome(false, "could not write the variants to disk: "+err.Error())
		return
	}

	err = pw.updatePhotoComplete(imageId, processedWidth, processedHeight)
	if err != nil {
		if errors.Is(err, errPhotoRecordGone) {
			pw.discardFiles(image)
			return
		}
		pw.updatePhotoStatus(imageId, PhotoFailed)
		outcome(false, "could not mark the photo complete: "+err.Error())
		return
	}

	// An imported photo arrives with its faces already analysed and decided.
	analyse := reprocess
	if !analyse {
		vbolt.WithReadTx(pw.db, func(tx *vbolt.Tx) { analyse = imageNeedsAnalysis(GetImageById(tx, imageId)) })
	}
	if analyse {
		QueuePhotoAnalysis(PhotoAnalysisJob{ImageId: imageId, FamilyId: image.FamilyId})
	}
	QueuePhotoFeatures(imageId)
	QueuePhotoEmbedding(imageId)

	outcome(true, "")
}

func (pw *PhotoWorker) discardFiles(image Image) {
	if err := deletePhotoFiles(Image{FilePath: image.FilePath}); err != nil {
		LogErrorSimple(LogCategoryWorker, "Failed to discard files for a deleted photo", map[string]interface{}{
			"photoId": image.Id,
			"error":   err.Error(),
		})
	}
}

func (pw *PhotoWorker) updatePhotoStatus(imageId int, status int) error {
	if pw.db == nil {
		return fmt.Errorf("photo worker database not initialized")
	}

	var updateError error
	vbolt.WithWriteTx(pw.db, func(tx *vbolt.Tx) {
		image := GetImageById(tx, imageId)
		if image.Id == 0 {
			updateError = errPhotoRecordGone
			return
		}

		image.Status = status
		saveImage(tx, &image)
		vbolt.TxCommit(tx)
	})

	return updateError
}

func (pw *PhotoWorker) updatePhotoComplete(imageId int, width, height int) error {
	if pw.db == nil {
		return fmt.Errorf("photo worker database not initialized")
	}

	var updateError error
	vbolt.WithWriteTx(pw.db, func(tx *vbolt.Tx) {
		image := GetImageById(tx, imageId)
		if image.Id == 0 {
			updateError = errPhotoRecordGone
			return
		}

		image.Status = PhotoReady
		if width > 0 {
			image.Width = width
		}
		if height > 0 {
			image.Height = height
		}

		saveImage(tx, &image)
		vbolt.TxCommit(tx)
	})

	return updateError
}

type ProcessingStats struct {
	QueueLength     int            `json:"queueLength"`
	IsRunning       bool           `json:"isRunning"`
	Processed       int            `json:"processed"`
	Failed          int            `json:"failed"`
	LastProcessedAt time.Time      `json:"lastProcessedAt"`
	LastError       string         `json:"lastError"`
	LastErrorAt     time.Time      `json:"lastErrorAt"`
	RecentAttempts  []PhotoAttempt `json:"recentAttempts"`
}

func GetProcessingStats() ProcessingStats {
	if globalPhotoWorker == nil {
		return ProcessingStats{RecentAttempts: []PhotoAttempt{}}
	}

	pw := globalPhotoWorker
	stats := pw.attempts.stats()
	return ProcessingStats{
		QueueLength:     pw.length(),
		IsRunning:       pw.isRunning(),
		Processed:       stats.succeeded,
		Failed:          stats.failed,
		LastProcessedAt: stats.lastSuccess,
		LastError:       stats.lastError,
		LastErrorAt:     stats.lastErrorAt,
		RecentAttempts:  stats.recent,
	}
}

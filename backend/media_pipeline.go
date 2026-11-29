package backend

import "go.hasen.dev/vbolt"

// The media pipeline is the only code that moves an image between
// Processing, Ready and Failed. It routes queued media to the photo or video
// worker, decides what runs after each step, and finds media that fell out of
// the queues. Callers admit media inside the transaction that writes it and
// enqueue it once that transaction commits.

func admitMedia(image *Image) {
	image.Status = PhotoProcessing
	image.ProcessingError = ""
}

func mediaReady(image *Image) {
	image.Status = PhotoReady
	image.ProcessingError = ""
}

func mediaFailed(image *Image, reason string) {
	image.Status = PhotoFailed
	image.ProcessingError = reason
}

// EnqueueMedia can't fail: media a worker can't take now stays Processing and
// the next startup sweep finds it.
func EnqueueMedia(images ...Image) {
	for _, image := range images {
		if image.IsVideo() {
			queueVideoProcessing(image.Id)
		} else {
			queuePhotoProcessing(image.Id)
		}
	}
}

func mediaQueued(image Image) bool {
	if image.IsVideo() {
		return globalVideoWorker != nil && globalVideoWorker.has(image.Id)
	}
	return globalPhotoWorker != nil && globalPhotoWorker.has(image.Id)
}

func mediaWorkerFor(image Image) bool {
	if image.IsVideo() {
		return globalVideoWorker != nil
	}
	return globalPhotoWorker != nil
}

// stuckMediaCheck reports media marked Processing that no worker is holding
// and no import is still placing, which after the startup sweep means
// something went wrong.
func stuckMediaCheck(tx *vbolt.Tx) func(Image) bool {
	awaiting := archiveMediaAwaitingFiles(tx)
	return func(image Image) bool {
		return image.Status == PhotoProcessing && !awaiting[image.Id] && !mediaQueued(image)
	}
}

// RecoverStuckMedia queues the stuck media a worker exists to take, and
// returns how many.
func RecoverStuckMedia(tx *vbolt.Tx) int {
	stuck := stuckMediaCheck(tx)
	var again []Image
	vbolt.IterateAll(tx, ImagesBkt, func(_ int, image Image) bool {
		if stuck(image) && mediaWorkerFor(image) {
			again = append(again, image)
		}
		return true
	})
	EnqueueMedia(again...)
	return len(again)
}

// RetryMedia starts media over. Pass what it returns to EnqueueMedia once tx
// commits.
func RetryMedia(tx *vbolt.Tx, ids ...int) []Image {
	var again []Image
	for _, id := range ids {
		image := GetImageById(tx, id)
		if image.Id == 0 {
			continue
		}
		admitMedia(&image)
		if image.IsVideo() {
			image.DerivedBytes = image.FileSize + videoPosterAllowance
		}
		saveImage(tx, &image)
		again = append(again, image)
	}
	return again
}

type mediaStep int

const (
	photoProcessed mediaStep = iota
	photoReprocessed
	videoProcessed
	videoFramesStored
)

// mediaStepDone is the one table of what runs after each step.
func mediaStepDone(step mediaStep, image Image) {
	switch step {
	case photoProcessed, photoReprocessed:
		if step == photoReprocessed || imageNeedsAnalysis(image) {
			QueuePhotoAnalysis(PhotoAnalysisJob{ImageId: image.Id, FamilyId: image.FamilyId})
		}
		QueuePhotoFeatures(image.Id)
		QueuePhotoEmbedding(image.Id)
	case videoProcessed:
		QueuePhotoEmbedding(image.Id)
		QueueVideoAnalysis(image.Id)
	case videoFramesStored:
		QueuePhotoEmbedding(image.Id)
	}
}

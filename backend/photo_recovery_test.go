package backend

import (
	"encoding/json"
	"family/cfg"
	"slices"
	"testing"

	"go.hasen.dev/vbolt"
)

func TestAPhotoLeftProcessingIsFinishedWhenTheWorkerStarts(t *testing.T) {
	if globalPhotoWorker != nil {
		globalPhotoWorker.stopImmediately()
	}
	globalPhotoWorker = nil

	db := vbolt.Open(t.TempDir() + "/recovery.db")
	vbolt.InitBuckets(db, &cfg.Info)
	t.Cleanup(func() { _ = db.Close() })

	photo := Image{FamilyId: 1, FilePath: "photos/recovery_left_behind.png", MimeType: "image/png", Status: PhotoProcessing}
	vbolt.WithWriteTx(db, func(tx *vbolt.Tx) {
		createImage(tx, &photo)
		vbolt.TxCommit(tx)
	})
	if err := writePhotoOriginal(photo.FilePath, createTestImageData(64, 64)); err != nil {
		t.Fatalf("writePhotoOriginal() error = %v", err)
	}
	t.Cleanup(func() { _ = deletePhotoFiles(photo) })

	InitializePhotoWorker(db)
	t.Cleanup(func() {
		globalPhotoWorker.stopImmediately()
		globalPhotoWorker = nil
	})

	waitFor(t, func() bool {
		var status int
		vbolt.WithReadTx(db, func(tx *vbolt.Tx) { status = GetImageById(tx, photo.Id).Status })
		return status == PhotoReady
	})
}

func TestAPhotoQueuedWhileNoWorkerRunsIsFinishedOnStart(t *testing.T) {
	if globalPhotoWorker != nil {
		globalPhotoWorker.stopImmediately()
	}
	globalPhotoWorker = nil

	db := vbolt.Open(t.TempDir() + "/recovery_queued.db")
	vbolt.InitBuckets(db, &cfg.Info)
	t.Cleanup(func() { _ = db.Close() })

	photo := Image{FamilyId: 1, FilePath: "photos/recovery_queued.png", MimeType: "image/png", Status: PhotoProcessing}
	vbolt.WithWriteTx(db, func(tx *vbolt.Tx) {
		createImage(tx, &photo)
		vbolt.TxCommit(tx)
	})
	if err := writePhotoOriginal(photo.FilePath, createTestImageData(64, 64)); err != nil {
		t.Fatalf("writePhotoOriginal() error = %v", err)
	}
	t.Cleanup(func() { _ = deletePhotoFiles(photo) })

	QueuePhotoProcessing(photo.Id)

	InitializePhotoWorker(db)
	t.Cleanup(func() {
		globalPhotoWorker.stopImmediately()
		globalPhotoWorker = nil
	})

	waitFor(t, func() bool {
		var status int
		vbolt.WithReadTx(db, func(tx *vbolt.Tx) { status = GetImageById(tx, photo.Id).Status })
		return status == PhotoReady
	})
}

func TestTheStartupSweepLeavesPhotosAnImportIsStillPlacing(t *testing.T) {
	db := vbolt.Open(t.TempDir() + "/recovery_placing.db")
	vbolt.InitBuckets(db, &cfg.Info)
	t.Cleanup(func() { _ = db.Close() })

	waiting := Image{FamilyId: 1, FilePath: "photos/not_placed_yet.png", MimeType: "image/png", Status: PhotoProcessing}
	left := Image{FamilyId: 1, FilePath: "photos/left_behind.png", MimeType: "image/png", Status: PhotoProcessing}
	vbolt.WithWriteTx(db, func(tx *vbolt.Tx) {
		createImage(tx, &waiting)
		createImage(tx, &left)
		followUp, _ := json.Marshal(archiveImported{Photos: []importedPhoto{{ImageId: waiting.Id}}})
		job := ArchiveImport{Id: vbolt.NextIntId(tx, ArchiveImportBkt), FamilyId: 1, State: ArchiveImportPlacing, Imported: true, FollowUp: string(followUp)}
		writeArchiveImport(tx, &job)
		vbolt.TxCommit(tx)
	})

	swept := photosNeedingProcessing(db)
	if slices.Contains(swept, waiting.Id) {
		t.Error("the sweep queued a photo whose original an import has not placed yet")
	}
	if !slices.Contains(swept, left.Id) {
		t.Error("the sweep skipped a photo left Processing")
	}
}

func TestAPhotoThatIsNoLongerProcessingIsNotRenderedAgain(t *testing.T) {
	db := vbolt.Open(t.TempDir() + "/recovery_finished.db")
	vbolt.InitBuckets(db, &cfg.Info)
	t.Cleanup(func() { _ = db.Close() })

	photo := Image{FamilyId: 1, FilePath: "photos/already_done.png", MimeType: "image/png", Status: PhotoReady}
	vbolt.WithWriteTx(db, func(tx *vbolt.Tx) {
		createImage(tx, &photo)
		vbolt.TxCommit(tx)
	})

	pw := newPhotoWorker(db)
	pw.processPhoto(photo.Id)

	if stats := pw.attempts.stats(); stats.succeeded+stats.failed != 0 {
		t.Errorf("the worker processed a photo that was already ready: %+v", stats)
	}
}

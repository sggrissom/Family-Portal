package backend

import (
	"family/cfg"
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

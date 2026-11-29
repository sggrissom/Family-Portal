package backend

import (
	"bytes"
	"errors"
	"family/cfg"
	"image"
	"image/png"
	"os"
	"testing"

	"go.hasen.dev/vbolt"
)

func createTestImageData(width, height int) []byte {
	img := image.NewRGBA(image.Rect(0, 0, width, height))
	for y := 0; y < height; y++ {
		for x := 0; x < width; x++ {
			if (x+y)%2 == 0 {
				img.Set(x, y, image.Black)
			} else {
				img.Set(x, y, image.White)
			}
		}
	}

	var buf bytes.Buffer
	png.Encode(&buf, img)
	return buf.Bytes()
}

func TestUpdatePhotoStatus(t *testing.T) {
	testDBPath := "test_update_status.db"
	db := vbolt.Open(testDBPath)
	vbolt.InitBuckets(db, &cfg.Info)
	defer os.Remove(testDBPath)
	defer db.Close()

	worker := &PhotoWorker{db: db}

	testImage := Image{
		Id:       1,
		FamilyId: 1,
		Status:   0,
	}

	vbolt.WithWriteTx(db, func(tx *vbolt.Tx) {
		vbolt.Write(tx, ImagesBkt, testImage.Id, &testImage)
		vbolt.TxCommit(tx)
	})

	t.Run("Update status successfully", func(t *testing.T) {
		err := worker.updatePhotoStatus(testImage.Id, 1)
		if err != nil {
			t.Errorf("Expected no error, got %v", err)
		}

		vbolt.WithReadTx(db, func(tx *vbolt.Tx) {
			updated := GetImageById(tx, testImage.Id)
			if updated.Status != 1 {
				t.Errorf("Expected status 1, got %d", updated.Status)
			}
		})
	})

	t.Run("Update non-existent image", func(t *testing.T) {
		err := worker.updatePhotoStatus(999, 1)
		if err == nil {
			t.Fatal("Expected error for non-existent image")
		}

		if !errors.Is(err, errPhotoRecordGone) {
			t.Errorf("Expected errPhotoRecordGone, got '%v'", err)
		}
	})

	t.Run("Worker without database", func(t *testing.T) {
		workerNoDB := &PhotoWorker{db: nil}

		err := workerNoDB.updatePhotoStatus(1, 1)
		if err == nil {
			t.Error("Expected error when worker has no database")
		}

		expectedError := "photo worker database not initialized"
		if err.Error() != expectedError {
			t.Errorf("Expected error '%s', got '%s'", expectedError, err.Error())
		}
	})
}

func TestUpdatePhotoComplete(t *testing.T) {
	testDBPath := "test_update_complete.db"
	db := vbolt.Open(testDBPath)
	vbolt.InitBuckets(db, &cfg.Info)
	defer os.Remove(testDBPath)
	defer db.Close()

	worker := &PhotoWorker{db: db}

	testImage := Image{
		Id:       1,
		FamilyId: 1,
		Status:   1,
		Width:    0,
		Height:   0,
	}

	vbolt.WithWriteTx(db, func(tx *vbolt.Tx) {
		vbolt.Write(tx, ImagesBkt, testImage.Id, &testImage)
		vbolt.TxCommit(tx)
	})

	t.Run("Mark as complete with dimensions", func(t *testing.T) {
		err := worker.updatePhotoComplete(testImage.Id, 800, 600)
		if err != nil {
			t.Errorf("Expected no error, got %v", err)
		}

		vbolt.WithReadTx(db, func(tx *vbolt.Tx) {
			updated := GetImageById(tx, testImage.Id)
			if updated.Status != 0 {
				t.Errorf("Expected status 0, got %d", updated.Status)
			}
			if updated.Width != 800 {
				t.Errorf("Expected width 800, got %d", updated.Width)
			}
			if updated.Height != 600 {
				t.Errorf("Expected height 600, got %d", updated.Height)
			}
		})
	})

	t.Run("Mark as complete with zero dimensions", func(t *testing.T) {
		vbolt.WithWriteTx(db, func(tx *vbolt.Tx) {
			testImage.Status = 1
			testImage.Width = 100
			testImage.Height = 100
			vbolt.Write(tx, ImagesBkt, testImage.Id, &testImage)
			vbolt.TxCommit(tx)
		})

		err := worker.updatePhotoComplete(testImage.Id, 0, 0)
		if err != nil {
			t.Errorf("Expected no error, got %v", err)
		}

		vbolt.WithReadTx(db, func(tx *vbolt.Tx) {
			updated := GetImageById(tx, testImage.Id)
			if updated.Status != 0 {
				t.Errorf("Expected status 0, got %d", updated.Status)
			}
			if updated.Width != 100 {
				t.Errorf("Expected width to remain 100, got %d", updated.Width)
			}
			if updated.Height != 100 {
				t.Errorf("Expected height to remain 100, got %d", updated.Height)
			}
		})
	})
}

func TestAPhotoDeletedBeforeItsTurnLeavesNothingBehind(t *testing.T) {
	db := vbolt.Open(t.TempDir() + "/worker_deleted.db")
	vbolt.InitBuckets(db, &cfg.Info)
	t.Cleanup(func() { _ = db.Close() })

	newPhotoWorker(db).processPhoto(4242)

	vbolt.WithReadTx(db, func(tx *vbolt.Tx) {
		if GetImageById(tx, 4242).Id != 0 {
			t.Error("the worker recreated a deleted photo record")
		}
	})
}

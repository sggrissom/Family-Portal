package backend

import (
	"bytes"
	"family/cfg"
	"image"
	"image/png"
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

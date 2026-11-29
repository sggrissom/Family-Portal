package backend

import (
	"encoding/json"
	"family/cfg"
	"go/ast"
	"go/parser"
	"go/token"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"go.hasen.dev/vbolt"
)

func mediaPipelineFixture(t *testing.T) *vbolt.DB {
	t.Helper()
	db := vbolt.Open(t.TempDir() + "/pipeline.db")
	vbolt.InitBuckets(db, &cfg.Info)
	t.Cleanup(func() { _ = db.Close() })

	previousPhoto, previousVideo := globalPhotoWorker, globalVideoWorker
	globalPhotoWorker = newPhotoWorker(db)
	globalVideoWorker = nil
	t.Cleanup(func() { globalPhotoWorker, globalVideoWorker = previousPhoto, previousVideo })
	return db
}

func admitTestMedia(t *testing.T, db *vbolt.DB, image Image) Image {
	t.Helper()
	vbolt.WithWriteTx(db, func(tx *vbolt.Tx) {
		admitMedia(&image)
		createImage(tx, &image)
		vbolt.TxCommit(tx)
	})
	return image
}

func isStuck(db *vbolt.DB, image Image) (stuck bool) {
	vbolt.WithReadTx(db, func(tx *vbolt.Tx) { stuck = stuckMediaCheck(tx)(image) })
	return
}

func TestMediaNobodyIsWorkingOnIsStuck(t *testing.T) {
	db := mediaPipelineFixture(t)
	photo := admitTestMedia(t, db, Image{FamilyId: 1, FilePath: "photos/stuck.jpg", CreatedAt: time.Now()})

	if !isStuck(db, photo) {
		t.Error("a photo left Processing with no job is not stuck")
	}
	EnqueueMedia(photo)
	if isStuck(db, photo) {
		t.Error("a queued photo counts as stuck")
	}
}

func TestAnImportedPhotoIsNotStuckWhileItWaitsItsTurn(t *testing.T) {
	db := mediaPipelineFixture(t)
	photo := admitTestMedia(t, db, Image{FamilyId: 1, FilePath: "photos/imported.jpg", CreatedAt: time.Now().AddDate(-3, 0, 0)})
	EnqueueMedia(photo)

	if isStuck(db, photo) {
		t.Error("a queued photo with an old CreatedAt counts as stuck")
	}
}

func TestMediaAnImportIsStillPlacingIsNotStuck(t *testing.T) {
	db := mediaPipelineFixture(t)
	photo := admitTestMedia(t, db, Image{FamilyId: 1, FilePath: "photos/placing.jpg"})
	vbolt.WithWriteTx(db, func(tx *vbolt.Tx) {
		followUp, _ := json.Marshal(archiveImported{Photos: []importedPhoto{{ImageId: photo.Id}}})
		job := ArchiveImport{Id: vbolt.NextIntId(tx, ArchiveImportBkt), FamilyId: 1, State: ArchiveImportFailed, Imported: true, FollowUp: string(followUp)}
		writeArchiveImport(tx, &job)
		vbolt.TxCommit(tx)
	})

	if isStuck(db, photo) {
		t.Error("a photo waiting for its import to place its file counts as stuck")
	}
	var recovered int
	vbolt.WithReadTx(db, func(tx *vbolt.Tx) { recovered = RecoverStuckMedia(tx) })
	if recovered != 0 || globalPhotoWorker.has(photo.Id) {
		t.Error("recovery queued a photo whose file isn't in place")
	}
}

func TestRecoveryLeavesVideosWhenNothingCanProcessThem(t *testing.T) {
	db := mediaPipelineFixture(t)
	admitTestMedia(t, db, Image{FamilyId: 1, MediaKind: MediaVideo})

	var recovered int
	vbolt.WithReadTx(db, func(tx *vbolt.Tx) { recovered = RecoverStuckMedia(tx) })
	if recovered != 0 {
		t.Errorf("recovered %d videos with no video worker", recovered)
	}
}

func TestOnlyProcessingMediaCanBeStuck(t *testing.T) {
	db := mediaPipelineFixture(t)
	ready := admitTestMedia(t, db, Image{FamilyId: 1, FilePath: "photos/ready.jpg"})
	mediaReady(&ready)
	failed := admitTestMedia(t, db, Image{FamilyId: 1, FilePath: "photos/failed.jpg"})
	mediaFailed(&failed, "")

	if isStuck(db, ready) || isStuck(db, failed) {
		t.Error("a ready or failed photo counts as stuck")
	}
}

func TestRecoveringStuckMediaQueuesPhotosAndVideos(t *testing.T) {
	db := mediaPipelineFixture(t)
	videoWorker := newVideoWorker(db, mediaTools{}, t.TempDir())
	globalVideoWorker = videoWorker

	stuckPhoto := admitTestMedia(t, db, Image{FamilyId: 1, FilePath: "photos/a.jpg"})
	queuedPhoto := admitTestMedia(t, db, Image{FamilyId: 1, FilePath: "photos/b.jpg"})
	stuckVideo := admitTestMedia(t, db, Image{FamilyId: 1, MediaKind: MediaVideo})
	ready := admitTestMedia(t, db, Image{FamilyId: 1, FilePath: "photos/c.jpg"})
	vbolt.WithWriteTx(db, func(tx *vbolt.Tx) {
		mediaReady(&ready)
		saveImage(tx, &ready)
		vbolt.TxCommit(tx)
	})
	EnqueueMedia(queuedPhoto)

	var recovered int
	vbolt.WithReadTx(db, func(tx *vbolt.Tx) { recovered = RecoverStuckMedia(tx) })

	if recovered != 2 {
		t.Errorf("recovered %d, want the stuck photo and the stuck video", recovered)
	}
	for _, image := range []Image{stuckPhoto, queuedPhoto, stuckVideo} {
		if isStuck(db, image) {
			t.Errorf("image %d is still stuck after recovery", image.Id)
		}
	}
	if isStuck(db, ready) || globalPhotoWorker.has(ready.Id) {
		t.Error("recovery queued a ready photo")
	}
}

func TestRetryingFailedMediaStartsItOver(t *testing.T) {
	db := mediaPipelineFixture(t)
	globalVideoWorker = newVideoWorker(db, mediaTools{}, t.TempDir())

	video := admitTestMedia(t, db, Image{FamilyId: 1, MediaKind: MediaVideo, OriginalKey: "originals/v"})
	vbolt.WithWriteTx(db, func(tx *vbolt.Tx) {
		mediaFailed(&video, "ffmpeg crashed")
		saveImage(tx, &video)
		vbolt.TxCommit(tx)
	})

	var again []Image
	vbolt.WithWriteTx(db, func(tx *vbolt.Tx) {
		again = RetryMedia(tx, video.Id)
		vbolt.TxCommit(tx)
	})
	EnqueueMedia(again...)

	var retried Image
	vbolt.WithReadTx(db, func(tx *vbolt.Tx) { retried = GetImageById(tx, video.Id) })
	if retried.Status != PhotoProcessing || retried.ProcessingError != "" {
		t.Errorf("retried video is status %d with error %q", retried.Status, retried.ProcessingError)
	}
	if isStuck(db, retried) {
		t.Error("a retried video was not queued")
	}
}

var mediaStatuses = map[string]bool{"PhotoProcessing": true, "PhotoReady": true, "PhotoFailed": true}

func TestOnlyTheMediaPipelineSetsMediaStatus(t *testing.T) {
	files, err := filepath.Glob("*.go")
	if err != nil {
		t.Fatal(err)
	}
	fset := token.NewFileSet()
	for _, file := range files {
		if strings.HasSuffix(file, "_test.go") || file == "media_pipeline.go" {
			continue
		}
		parsed, err := parser.ParseFile(fset, file, nil, 0)
		if err != nil {
			t.Fatalf("parse %s: %v", file, err)
		}
		compared := map[*ast.Ident]bool{}
		ast.Inspect(parsed, func(n ast.Node) bool {
			switch n := n.(type) {
			case *ast.GenDecl:
				return n.Tok != token.CONST
			case *ast.BinaryExpr:
				if n.Op == token.EQL || n.Op == token.NEQ {
					for _, side := range []ast.Expr{n.X, n.Y} {
						if id, ok := side.(*ast.Ident); ok {
							compared[id] = true
						}
					}
				}
			case *ast.CaseClause:
				for _, value := range n.List {
					if id, ok := value.(*ast.Ident); ok {
						compared[id] = true
					}
				}
			case *ast.Ident:
				if mediaStatuses[n.Name] && !compared[n] {
					t.Errorf("%s sets a media status with %s; use the media pipeline", fset.Position(n.Pos()), n.Name)
				}
			}
			return true
		})
	}
}

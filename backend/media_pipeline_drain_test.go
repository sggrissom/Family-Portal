package backend

import (
	"encoding/json"
	"errors"
	"net"
	"net/http"
	"path/filepath"
	"slices"
	"testing"

	"go.hasen.dev/vbolt"
)

// pipelineHarness installs stopped workers for every media stage, so drain
// can run queued work one step at a time. Face analysis talks to a fake
// daemon; embeddings and video analysis need daemons the tests don't have, so
// they only record what reached them.
type pipelineHarness struct {
	db            *vbolt.DB
	embedded      []int
	videoAnalysed []int
}

func newPipelineHarness(t *testing.T, db *vbolt.DB) *pipelineHarness {
	t.Helper()
	h := &pipelineHarness{db: db}

	photo, video, analysis := globalPhotoWorker, globalVideoWorker, globalAnalysisWorker
	features, vision, videoAnalysis := globalFeaturesWorker, globalVisionWorker, globalVideoAnalysisWorker
	t.Cleanup(func() {
		globalPhotoWorker, globalVideoWorker, globalAnalysisWorker = photo, video, analysis
		globalFeaturesWorker, globalVisionWorker, globalVideoAnalysisWorker = features, vision, videoAnalysis
	})

	globalPhotoWorker = newPhotoWorker(db)
	globalVideoWorker = nil
	globalAnalysisWorker = nil
	globalFeaturesWorker = newBacklogWorker("features", func(id int) error {
		analyzePhotoFeatures(db, id)
		return nil
	})
	globalVisionWorker = newBacklogWorker("vision", func(id int) error {
		h.embedded = append(h.embedded, id)
		return nil
	})
	globalVideoAnalysisWorker = &videoAnalysisWorker{backlogWorker: newBacklogWorker("video analysis", func(id int) error {
		h.videoAnalysed = append(h.videoAnalysed, id)
		return nil
	})}
	return h
}

func (h *pipelineHarness) useVideoWorker(w *videoWorker) {
	globalVideoWorker = w
}

func (h *pipelineHarness) useFaceDaemon(t *testing.T, response recognizeResponse) {
	aw := &photoAnalysisWorker{db: h.db, client: newFaceClient(serveFakeFaceDaemon(t, response))}
	aw.backlogWorker = newBacklogWorker("analysis", aw.processAnalysisJob)
	globalAnalysisWorker = aw
}

func drainStep[T comparable](t *testing.T, w *backlogWorker[T]) bool {
	job, ok := w.pop()
	if !ok {
		return false
	}
	err := w.process(job)
	w.finish()
	if errors.Is(err, errRetryLater) {
		t.Fatalf("%s asked to retry %v later", w.name, job)
	}
	return true
}

// drain runs queued stages one after another until none has work left.
func (h *pipelineHarness) drain(t *testing.T) {
	t.Helper()
	for steps := 0; ; steps++ {
		if steps > 10000 {
			t.Fatal("the media pipeline never ran dry")
		}
		ran := drainStep(t, globalPhotoWorker.backlogWorker) ||
			(globalVideoWorker != nil && drainStep(t, globalVideoWorker.backlogWorker)) ||
			(globalAnalysisWorker != nil && drainStep(t, globalAnalysisWorker.backlogWorker)) ||
			drainStep(t, globalFeaturesWorker) ||
			drainStep(t, globalVisionWorker) ||
			drainStep(t, globalVideoAnalysisWorker.backlogWorker)
		if !ran {
			return
		}
	}
}

func serveFakeFaceDaemon(t *testing.T, response recognizeResponse) string {
	t.Helper()
	socket := filepath.Join(t.TempDir(), "face.sock")
	listener, err := net.Listen("unix", socket)
	if err != nil {
		t.Fatal(err)
	}
	server := &http.Server{Handler: http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		json.NewEncoder(w).Encode(response)
	})}
	go server.Serve(listener)
	t.Cleanup(func() { server.Close() })
	return socket
}

var oneFace = recognizeResponse{Source: "data", Faces: []recognizedFace{
	{Descriptor: make([]float32, 128), Rect: [4]int{20, 0, 40, 30}},
}}

func TestAnUploadedPhotoRunsThroughEveryStep(t *testing.T) {
	fx := setupArchiveFixture(t)
	h := newPipelineHarness(t, fx.db)
	h.useFaceDaemon(t, oneFace)

	photo := fx.uploadPhoto(t, fx.owner, "garden.png", createTestImageData(320, 240))
	h.drain(t)

	got := imageForTest(t, fx.db, photo.Id)
	if got.Status != PhotoReady || !hasModernVariant(got.FilePath) {
		t.Fatalf("photo is status %d, variants %v", got.Status, hasModernVariant(got.FilePath))
	}
	if got.AnalysisStatus != AnalysisDone {
		t.Errorf("face analysis status %d, want done", got.AnalysisStatus)
	}
	vbolt.WithReadTx(fx.db, func(tx *vbolt.Tx) {
		if _, ok := GetPhotoFeatures(tx, photo.Id); !ok {
			t.Error("no features were recorded for the photo")
		}
	})
	if !slices.Contains(h.embedded, photo.Id) {
		t.Error("the photo was never sent for an embedding")
	}
	if isStuck(fx.db, got) {
		t.Error("a finished photo counts as stuck")
	}
}

func TestAnUploadedVideoRunsThroughEveryStep(t *testing.T) {
	fx := setupVideoWorker(t)
	h := newPipelineHarness(t, fx.db)
	h.useVideoWorker(fx.worker)

	clip := makeClip(t, fx.worker.tools, "clip.mp4",
		"-f", "lavfi", "-i", "testsrc=size=320x240:rate=30", "-t", "1",
		"-c:v", "libx264", "-pix_fmt", "yuv420p", "-f", "mp4")
	video := fx.upload(t, "clip.mp4", "video/mp4", clip)
	h.drain(t)

	got := imageForTest(t, fx.db, video.Id)
	if got.Status != PhotoReady || got.PlaybackKey == "" {
		t.Fatalf("video is status %d with playback %q (%s)", got.Status, got.PlaybackKey, got.ProcessingError)
	}
	if !slices.Contains(h.embedded, video.Id) || !slices.Contains(h.videoAnalysed, video.Id) {
		t.Errorf("embedded %v, analysed %v; want the video in both", h.embedded, h.videoAnalysed)
	}
}

func TestImportedPhotosRunThroughEveryStepAndKeepTheirFaces(t *testing.T) {
	fx := setupArchiveFixture(t)
	source := readArchiveContents(t, fx.db, fx.familyId)
	bundle := fx.downloadArchive(t, fx.owner, "everything")

	h := newPipelineHarness(t, fx.db)
	h.useFaceDaemon(t, oneFace)
	restorer := fx.newUser(t, "restorer")
	if rec := postImportArchive(t, restorer, bundle, importEverything); rec.Code != http.StatusOK {
		t.Fatalf("import = %d %s", rec.Code, rec.Body.String())
	}
	vbolt.WithReadTx(fx.db, func(tx *vbolt.Tx) {
		stuck := stuckMediaCheck(tx)
		for _, img := range GetFamilyImages(tx, restorer.FamilyId) {
			t.Cleanup(func() { deletePhotoFiles(img) })
			if !img.IsVideo() && stuck(img) {
				t.Errorf("imported %q counts as stuck while it waits its turn", img.Title)
			}
		}
	})
	h.drain(t)

	vbolt.WithReadTx(fx.db, func(tx *vbolt.Tx) {
		for _, img := range GetFamilyImages(tx, restorer.FamilyId) {
			if img.IsVideo() {
				continue
			}
			if img.Status != PhotoReady || !hasModernVariant(img.FilePath) {
				t.Errorf("imported photo %q is status %d with no resized variants", img.Title, img.Status)
			}
			if img.AnalysisStatus != AnalysisDone {
				t.Errorf("imported photo %q has analysis status %d", img.Title, img.AnalysisStatus)
			}
			if !slices.Contains(h.embedded, img.Id) {
				t.Errorf("imported photo %q was never sent for an embedding", img.Title)
			}
		}
	})
	readArchiveContents(t, fx.db, fx.familyId) // fails if the import took the source photos' files
	restored := readArchiveContents(t, fx.db, restorer.FamilyId)
	for _, face := range source["photo_faces"] {
		found := false
		for _, got := range restored["photo_faces"] {
			found = found || got.String() == face.String()
		}
		if !found {
			t.Errorf("imported face %s was overwritten; the family now has %v", face, restored["photo_faces"])
		}
	}
}

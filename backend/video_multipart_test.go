package backend

import (
	"context"
	"errors"
	"net/http"
	"net/url"
	"strings"
	"testing"
	"time"

	"github.com/minio/minio-go/v7"
	"go.hasen.dev/vbolt"
)

func TestVideoMultipartResumeAndComplete(t *testing.T) {
	fx := setupVideoFixture(t)
	bucket := newFakeS3Store(t)
	mediaStore = bucket
	const size = videoMultipartThreshold + 1
	begun, err := callAs(t, fx.resultsFixture, BeginVideoUpload, BeginVideoUploadRequest{
		Filename: "test.mp4", Size: size, PreferMultipart: true,
	})
	if err != nil || !begun.Multipart || begun.Upload.URL != "" {
		t.Fatalf("begin multipart = %+v, %v", begun, err)
	}
	req := CompleteVideoUploadRequest{UploadId: begun.UploadId}
	if _, err := callAs(t, fx.resultsFixture, CompleteVideoUpload, req); !errors.Is(err, ErrVideoUploadMissing) {
		t.Fatalf("completion without parts: %v", err)
	}
	plan, err := callAs(t, fx.resultsFixture, ResumeVideoUpload, req)
	if err != nil || plan.PartBytes != videoPartBytes || len(plan.Missing) != 7 {
		t.Fatalf("initial plan = %+v, %v", plan, err)
	}
	partURL, err := url.Parse(plan.Missing[0].URL)
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(partURL.Query().Get("X-Amz-SignedHeaders"), "content-length") {
		t.Fatal("part URL must sign the expected Content-Length")
	}
	buffer := make([]byte, videoPartBytes)
	put := func(part VideoUploadPart) {
		t.Helper()
		length := min(videoPartBytes, size-(part.Number-1)*videoPartBytes)
		inst := UploadInstructions{Method: http.MethodPut, URL: part.URL}
		if code := sendInstructions(t, "", inst, buffer[:length]); code != http.StatusOK {
			t.Fatalf("part %d: HTTP %d", part.Number, code)
		}
	}
	put(plan.Missing[0])

	plan, err = callAs(t, fx.resultsFixture, ResumeVideoUpload, req)
	if err != nil || len(plan.Missing) != 6 || plan.Missing[0].Number != 2 {
		t.Fatalf("resume plan = %+v, %v", plan, err)
	}
	for _, part := range plan.Missing {
		put(part)
	}

	// Simulate the storage completion succeeding before the server could
	// save it or return a response.
	var upload VideoUpload
	vbolt.WithReadTx(fx.db, func(tx *vbolt.Tx) { upload = getVideoUpload(tx, req.UploadId) })
	if obj, err := bucket.finishVideoMultipart(context.Background(), upload); err != nil || obj.Size != size {
		t.Fatalf("storage completion = %+v, %v", obj, err)
	}
	plan, err = callAs(t, fx.resultsFixture, ResumeVideoUpload, req)
	if err != nil || len(plan.Missing) != 0 {
		t.Fatalf("resume after storage completion = %+v, %v", plan, err)
	}
	done, err := callAs(t, fx.resultsFixture, CompleteVideoUpload, req)
	if err != nil || done.Image.Id == 0 || done.Image.FileSize != size {
		t.Fatalf("complete = %+v, %v", done, err)
	}
	again, err := callAs(t, fx.resultsFixture, CompleteVideoUpload, req)
	if err != nil || again.Image.Id != done.Image.Id {
		t.Fatalf("repeated completion = %+v, %v", again, err)
	}
}

func TestVideoMultipartCleanupAndLegacyClient(t *testing.T) {
	fx := setupVideoFixture(t)
	bucket := newFakeS3Store(t)
	mediaStore = bucket
	const size = videoMultipartThreshold + 1

	legacy, err := fx.begin(t, size)
	if err != nil || legacy.Multipart || legacy.Upload.URL == "" {
		t.Fatalf("legacy client = %+v, %v", legacy, err)
	}
	begun, err := callAs(t, fx.resultsFixture, BeginVideoUpload, BeginVideoUploadRequest{
		Filename: "test.mp4", Size: size, PreferMultipart: true,
	})
	if err != nil || !begun.Multipart {
		t.Fatalf("begin multipart = %+v, %v", begun, err)
	}
	var upload VideoUpload
	vbolt.WithReadTx(fx.db, func(tx *vbolt.Tx) { upload = getVideoUpload(tx, begun.UploadId) })
	_, err = callAs(t, fx.resultsFixture, CancelVideoUpload, CancelVideoUploadRequest{UploadId: begun.UploadId})
	if err != nil {
		t.Fatal(err)
	}
	if result := sweepMedia(fx.db, bucket, time.Now()); result.SessionsFreed != 1 || result.DeleteFailed != 0 {
		t.Fatalf("sweep = %+v", result)
	}
	if _, err := bucket.videoMultipartParts(context.Background(), upload); minio.ToErrorResponse(err).Code != "NoSuchUpload" {
		t.Fatalf("cancel did not abort bucket upload: %v", err)
	}
}

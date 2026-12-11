package backend

import (
	"context"
	"errors"
	"net/http"
	"net/url"
	"strconv"
	"time"

	"github.com/minio/minio-go/v7"
	"go.hasen.dev/vbeam"
	"go.hasen.dev/vbolt"
)

const (
	videoMultipartThreshold = 100 << 20
	videoPartBytes          = 16 << 20
	videoBucketTimeout      = 15 * time.Second
)

func (u VideoUpload) partCount() int {
	return (u.DeclaredBytes + videoPartBytes - 1) / videoPartBytes
}

func (u VideoUpload) partSize(number int) int {
	return min(videoPartBytes, u.DeclaredBytes-(number-1)*videoPartBytes)
}

func startVideoMultipart(db *vbolt.DB, store *s3MediaStore, upload VideoUpload) error {
	ctx, cancel := context.WithTimeout(context.Background(), videoBucketTimeout)
	defer cancel()
	core := minio.Core{Client: store.client}
	id, err := core.NewMultipartUpload(ctx, store.bucket, upload.Key, minio.PutObjectOptions{
		ContentType: upload.ContentType,
	})
	saved := false
	vbolt.WithWriteTx(db, func(tx *vbolt.Tx) {
		current := getVideoUpload(tx, upload.Id)
		if current.Id == 0 || current.State != VideoUploadPending {
			return
		}
		if err != nil {
			current.State = VideoUploadAbandoned
		} else {
			current.MultipartId = id
			saved = true
		}
		writeVideoUpload(tx, &current)
		vbolt.TxCommit(tx)
	})
	if saved {
		return nil
	}
	if id != "" {
		cleanupCtx, cancel := context.WithTimeout(context.Background(), videoBucketTimeout)
		defer cancel()
		upload.MultipartId = id
		if abortErr := store.abortVideoMultipart(cleanupCtx, upload); abortErr != nil {
			logMediaDeleteFailure(upload.Key, abortErr)
		}
	}
	kickMediaJanitor()
	return ErrVideoUnavailable
}

func (s *s3MediaStore) abortVideoMultipart(ctx context.Context, upload VideoUpload) error {
	core := minio.Core{Client: s.client}
	err := core.AbortMultipartUpload(ctx, s.bucket, upload.Key, upload.MultipartId)
	if minio.ToErrorResponse(err).Code == "NoSuchUpload" {
		return nil
	}
	return err
}

func (s *s3MediaStore) videoMultipartParts(ctx context.Context, upload VideoUpload) (map[int]minio.CompletePart, error) {
	core := minio.Core{Client: s.client}
	// The 1 GiB upload cap limits this to 64 parts, below the S3 page size.
	result, err := core.ListObjectParts(ctx, s.bucket, upload.Key, upload.MultipartId, 0, 1000)
	if err != nil {
		return nil, err
	}
	if result.IsTruncated {
		return nil, errors.New("too many video upload parts")
	}
	parts := make(map[int]minio.CompletePart, len(result.ObjectParts))
	for _, part := range result.ObjectParts {
		number := part.PartNumber
		if number >= 1 && number <= upload.partCount() && part.Size == int64(upload.partSize(number)) && part.ETag != "" {
			parts[number] = minio.CompletePart{PartNumber: number, ETag: part.ETag}
		}
	}
	return parts, nil
}

type VideoUploadPart struct {
	Number int    `json:"number"`
	URL    string `json:"url"`
}

type ResumeVideoUploadResponse struct {
	PartBytes int               `json:"partBytes"`
	Missing   []VideoUploadPart `json:"missing"`
}

func ResumeVideoUpload(ctx *vbeam.Context, req CompleteVideoUploadRequest) (resp ResumeVideoUploadResponse, err error) {
	user, authErr := GetAuthUser(ctx)
	if authErr != nil {
		return resp, ErrAuthFailure
	}
	upload := getVideoUpload(ctx.Tx, req.UploadId)
	if upload.Id == 0 || upload.UserId != user.Id || upload.MultipartId == "" ||
		!CanAccessFamily(ctx.Tx, user, upload.FamilyId, AccessContribute) {
		return resp, ErrVideoUploadNotFound
	}
	resp.PartBytes = videoPartBytes
	resp.Missing = []VideoUploadPart{}
	if upload.State == VideoUploadCompleted {
		if GetImageById(ctx.Tx, upload.ImageId).Id == 0 {
			return resp, ErrVideoUploadNotFound
		}
		return resp, nil
	}
	if upload.State != VideoUploadPending || time.Now().After(upload.ExpiresAt.Add(videoCompletionGrace)) {
		return resp, ErrVideoUploadExpired
	}
	store, ok := activeMediaStore().(*s3MediaStore)
	if !ok {
		return resp, ErrVideoUnavailable
	}
	db := ctx.Tx.DB()
	if !ctx.Tx.Writable() {
		vbolt.TxClose(ctx.Tx)
		ctx.Tx = nil
	}
	bucketCtx, cancel := context.WithTimeout(context.Background(), videoBucketTimeout)
	defer cancel()
	parts, err := store.videoMultipartParts(bucketCtx, upload)
	if minio.ToErrorResponse(err).Code == "NoSuchUpload" {
		// Complete may have reached storage before the app saved the record.
		// Also check for a concurrent completion whose worker moved the source.
		if _, statErr := store.Stat(bucketCtx, upload.Key); statErr == nil {
			return resp, nil
		} else if !errors.Is(statErr, ErrMediaNotFound) {
			return resp, ErrVideoUnavailable
		}
		var completed bool
		vbolt.WithReadTx(db, func(tx *vbolt.Tx) {
			completed = getVideoUpload(tx, upload.Id).State == VideoUploadCompleted
		})
		if completed {
			return resp, nil
		}
		return resp, ErrVideoUploadExpired
	}
	if err != nil {
		return resp, ErrVideoUnavailable
	}
	if len(parts) == upload.partCount() {
		return resp, nil
	}
	ttl := time.Until(upload.ExpiresAt)
	if ttl < time.Second {
		return resp, ErrVideoUploadExpired
	}
	for number := 1; number <= upload.partCount(); number++ {
		if _, uploaded := parts[number]; uploaded {
			continue
		}
		params := url.Values{"partNumber": {strconv.Itoa(number)}, "uploadId": {upload.MultipartId}}
		// The browser supplies Content-Length itself when sending a Blob.
		headers := http.Header{"Content-Length": {strconv.Itoa(upload.partSize(number))}}
		partURL, signErr := store.client.PresignHeader(bucketCtx, http.MethodPut, store.bucket, upload.Key, ttl, params, headers)
		if signErr != nil {
			return resp, ErrVideoUnavailable
		}
		resp.Missing = append(resp.Missing, VideoUploadPart{Number: number, URL: partURL.String()})
	}
	return resp, nil
}

func (s *s3MediaStore) finishVideoMultipart(ctx context.Context, upload VideoUpload) (MediaObject, error) {
	parts, err := s.videoMultipartParts(ctx, upload)
	if err == nil {
		ordered := make([]minio.CompletePart, 0, upload.partCount())
		for number := 1; number <= upload.partCount(); number++ {
			part, ok := parts[number]
			if !ok {
				return MediaObject{}, ErrVideoUploadMissing
			}
			ordered = append(ordered, part)
		}
		core := minio.Core{Client: s.client}
		_, err = core.CompleteMultipartUpload(ctx, s.bucket, upload.Key, upload.MultipartId, ordered, minio.PutObjectOptions{})
	}
	// A lost response or a concurrent request can leave the object assembled
	// even when ListParts or CompleteMultipartUpload reports an error.
	obj, statErr := s.Stat(ctx, upload.Key)
	if statErr == nil {
		return obj, nil
	}
	if err != nil {
		return MediaObject{}, err
	}
	return MediaObject{}, statErr
}

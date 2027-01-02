package backend

import (
	"archive/zip"
	"compress/flate"
	"context"
	"encoding/json"
	"errors"
	"family/cfg"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"time"

	"go.hasen.dev/vbeam"
	"go.hasen.dev/vbolt"
)

const incompleteArchiveEntry = "INCOMPLETE-EXPORT.txt"

const (
	archiveKindRecords    = "records"
	archiveKindEverything = "everything"
)

func RegisterExportMethods(app *vbeam.Application) {
	vbeam.RegisterProc(app, GetArchiveExportSizes)
	app.HandleFunc("GET /api/archive", AuthMiddleware(archiveDownloadHandler))
}

// familyExport is a family archive ready to write: the records, and for an
// Everything archive the media files beside them. missing names the files
// the archive should hold but can't, because no media store is set up.
type familyExport struct {
	kind    string
	records archiveRecords
	media   []archiveMediaFile
	missing []string
}

type archiveMediaFile struct {
	name  string
	size  int
	video bool
	open  func(ctx context.Context) (io.ReadCloser, error)
}

// planArchive reads everything an archive of kind needs from tx, so that
// writing it afterwards needs no transaction.
func planArchive(tx *vbolt.Tx, familyId int, kind string) (familyExport, error) {
	records, err := buildExportData(tx, familyId)
	export := familyExport{kind: kind, records: records}
	if err != nil || kind != archiveKindEverything {
		return export, err
	}
	export.records.Photos = buildPhotoExportMetadata(tx, familyId)
	export.records.Clips = buildClipExport(tx, export.records.Videos)
	export.records.Highlights = buildHighlightExport(tx, familyId)
	images := map[int]Image{}
	for _, img := range GetFamilyImages(tx, familyId) {
		images[img.Id] = img
	}
	for _, photo := range export.records.Photos {
		path := filepath.Join(cfg.StaticDir, photo.ZipPath)
		export.media = append(export.media, archiveMediaFile{
			name: photo.ZipPath, size: images[photo.Id].FileSize,
			open: func(context.Context) (io.ReadCloser, error) { return os.Open(path) },
		})
	}
	store := activeMediaStore()
	for _, video := range export.records.Videos {
		if store == nil {
			export.missing = append(export.missing, video.zipPath())
			continue
		}
		key := images[video.Id].OriginalKey
		export.media = append(export.media, archiveMediaFile{
			name: video.zipPath(), size: video.FileSize, video: true,
			open: func(ctx context.Context) (io.ReadCloser, error) { return store.Open(ctx, key) },
		})
	}
	return export, nil
}

// recordsOnly is the Records file of an Everything archive.
func (e familyExport) recordsOnly() familyExport {
	records := e.records
	records.Photos = nil
	records.Clips = nil
	records.Highlights = nil
	return familyExport{kind: archiveKindRecords, records: records}
}

func encodeRecords(w io.Writer, records archiveRecords) error {
	enc := json.NewEncoder(w)
	enc.SetIndent("", "  ")
	return enc.Encode(records)
}

// write streams the archive. An Everything archive whose stream fails
// part-way is left without its zip directory, so it can't be mistaken for a
// whole archive.
func (e familyExport) write(ctx context.Context, w io.Writer) error {
	if e.kind == archiveKindRecords {
		return encodeRecords(w, e.records)
	}
	zw := zip.NewWriter(w)
	entry, err := zw.Create("data.json")
	if err == nil {
		err = encodeRecords(entry, e.records)
	}
	if err != nil {
		return fmt.Errorf("write data.json: %w", err)
	}
	missing := slices.Clone(e.missing)
	for _, file := range e.media {
		rc, err := file.open(ctx)
		if err != nil {
			missing = append(missing, file.name)
			LogWarn(LogCategoryPhoto, "Export skipped an original it couldn't read", map[string]interface{}{"file": file.name, "error": err.Error()})
			continue
		}
		header := &zip.FileHeader{Name: file.name, Method: zip.Deflate}
		if file.video {
			header.Method = zip.Store
		}
		entry, err := zw.CreateHeader(header)
		if err == nil {
			_, err = io.Copy(entry, rc)
		}
		rc.Close()
		if err != nil {
			return fmt.Errorf("write %s: %w", file.name, err)
		}
	}
	if len(missing) > 0 {
		entry, err := zw.Create(incompleteArchiveEntry)
		if err == nil {
			_, err = io.WriteString(entry, "This Family Record archive is incomplete. The following originals could not be read:\n\n"+strings.Join(missing, "\n")+"\n")
		}
		if err != nil {
			return fmt.Errorf("write the list of missing originals: %w", err)
		}
	}
	return zw.Close()
}

const zipEntryOverhead = 150

// size is the Records file's exact size, or an Everything archive's size
// estimated from its compressed records and its media files' sizes.
func (e familyExport) size() (int, error) {
	var out countingWriter
	if e.kind == archiveKindRecords {
		err := encodeRecords(&out, e.records)
		return out.n, err
	}
	fw, _ := flate.NewWriter(&out, flate.DefaultCompression)
	if err := encodeRecords(fw, e.records); err != nil {
		return 0, err
	}
	fw.Close()
	n := out.n + zipEntryOverhead
	for _, file := range e.media {
		n += file.size + zipEntryOverhead
	}
	return n, nil
}

type countingWriter struct{ n int }

func (c *countingWriter) Write(p []byte) (int, error) {
	c.n += len(p)
	return len(p), nil
}

func archiveDownloadHandler(w http.ResponseWriter, r *http.Request) {
	user, ok := GetUserFromContext(r)
	if !ok {
		RespondAuthError(w, r, "Authentication required")
		return
	}
	kind := r.URL.Query().Get("kind")
	if kind != archiveKindRecords && kind != archiveKindEverything {
		RespondValidationError(w, r, "Choose either the Records file or the Everything archive.", kind)
		return
	}
	var requestedFamilyId int
	if familyIdStr := r.URL.Query().Get("familyId"); familyIdStr != "" {
		parsed, convErr := strconv.Atoi(familyIdStr)
		if convErr != nil {
			RespondValidationError(w, r, "That family could not be identified.", convErr.Error())
			return
		}
		requestedFamilyId = parsed
	}

	var export familyExport
	var err error
	vbolt.WithReadTx(appDb, func(tx *vbolt.Tx) {
		var familyId int
		if familyId, err = ResolveActingFamily(tx, user, requestedFamilyId, AccessView); err == nil {
			export, err = planArchive(tx, familyId, kind)
		}
	})
	if err != nil {
		if errors.Is(err, ErrFamilyAccessDenied) || errors.Is(err, ErrNoFamily) {
			RespondForbiddenError(w, r, "You do not have access to that family's records.")
			return
		}
		RespondUnexpectedError(w, r, err)
		return
	}

	day := time.Now().Format("2006-01-02")
	filename, contentType := "family-records-"+day+".json", "application/json"
	if kind == archiveKindEverything {
		filename, contentType = "family-export-"+day+".zip", "application/zip"
	}
	w.Header().Set("Content-Disposition", fmt.Sprintf(`attachment; filename="%s"`, filename))
	w.Header().Set("Content-Type", contentType)
	if err := export.write(r.Context(), w); err != nil {
		LogErrorWithRequest(r, LogCategoryAPI, "Archive download stopped", map[string]interface{}{"kind": kind, "error": err.Error()})
	}
}

type GetArchiveExportSizesRequest struct {
	FamilyId int `json:"familyId,omitempty"`
}

type GetArchiveExportSizesResponse struct {
	RecordsBytes    int `json:"recordsBytes"`
	EverythingBytes int `json:"everythingBytes"`
	Photos          int `json:"photos"`
	Videos          int `json:"videos"`
}

func GetArchiveExportSizes(ctx *vbeam.Context, req GetArchiveExportSizesRequest) (resp GetArchiveExportSizesResponse, err error) {
	user, authErr := GetAuthUser(ctx)
	if authErr != nil {
		err = ErrAuthFailure
		return
	}
	familyId, err := ResolveActingFamily(ctx.Tx, user, req.FamilyId, AccessView)
	if err != nil {
		return
	}
	everything, err := planArchive(ctx.Tx, familyId, archiveKindEverything)
	if err != nil {
		return
	}
	if resp.RecordsBytes, err = everything.recordsOnly().size(); err != nil {
		return
	}
	if resp.EverythingBytes, err = everything.size(); err != nil {
		return
	}
	for _, file := range everything.media {
		if file.video {
			resp.Videos++
		} else {
			resp.Photos++
		}
	}
	return
}

func buildExportData(tx *vbolt.Tx, familyId int) (archiveRecords, error) {
	exportData := archiveRecords{}

	tags := getTagsByFamily(tx, familyId)
	tagIdToName := make(map[int]string, len(tags))
	for _, tag := range tags {
		tagIdToName[tag.Id] = tag.Name
	}
	exportTags := exportTagRecords(tags)

	people := GetFamilyOwnPeople(tx, familyId)
	recorderOf := exportRecorders(tx)
	exportData.People = exportPeople(tx, familyId, people)
	exportData.FormatVersion = exportData.writtenVersion()
	heights, weights := exportMeasurements(tx, familyId, people, recorderOf)

	exportMilestones := buildMilestoneExport(tx, familyId, people, tagIdToName, recorderOf)

	personNames := make(map[int]string, len(people))
	for _, person := range people {
		personNames[person.Id] = person.Name
	}

	exportData.Relations = buildRelationExport(tx, people, personNames)

	exportData.Videos = buildVideoExport(tx, familyId)
	exportData.Family = exportFamilySettings(tx, familyId)

	exportData.Activities = buildActivityExport(tx, familyId, personNames)

	exportData.Books = buildBookExport(tx, familyId)

	exportData.InterviewQuestions, exportData.Interviews = buildInterviewExport(tx, familyId)
	exportData.InterviewCadence = exportInterviewCadence(tx, familyId)
	exportData.Places = buildPlaceExport(tx, familyId)
	exportData.InterviewDismissed = familyQuestionList(tx, familyId).DismissedKeys

	exportData.Heights = heights
	exportData.Weights = weights
	exportData.Milestones = exportMilestones
	exportData.Tags = exportTags
	exportData.ExportDate = time.Now().Truncate(time.Second)

	return exportData, nil
}

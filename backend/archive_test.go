package backend

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"family/cfg"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"reflect"
	"strconv"
	"strings"
	"testing"

	"go.hasen.dev/vbeam"
	"go.hasen.dev/vbolt"
)

func TestEveryBucketIsClassifiedForTheArchive(t *testing.T) {
	registered := map[string]bool{}
	for _, name := range cfg.Info.BucketList {
		registered[name] = true
		entry, ok := archiveBuckets[name]
		switch {
		case !ok:
			t.Errorf("bucket %q is not classified in archiveBuckets as archived, derived or excluded", name)
		case entry.Class != BucketArchived && entry.Reason == "":
			t.Errorf("bucket %q is derived or excluded without a reason", name)
		case entry.Class == BucketArchived && archiveReaders[name] == nil:
			t.Errorf("archived bucket %q has no reader in archiveReaders", name)
		}
	}
	for name := range archiveBuckets {
		if !registered[name] {
			t.Errorf("archiveBuckets classifies %q, which is not a registered bucket", name)
		}
	}
}

func TestArchiveFieldPolicyNamesRealFields(t *testing.T) {
	fx := setupArchiveFixture(t)
	rowTypes := map[string]reflect.Type{}
	vbolt.WithReadTx(fx.db, func(tx *vbolt.Tx) {
		for bucket, read := range archiveReaders {
			if rows := read(tx, fx.familyId); len(rows) > 0 {
				rowTypes[bucket] = reflect.TypeOf(rows[0])
			}
		}
	})
	check := func(list string, fields map[string]string) {
		for key, reason := range fields {
			bucket, field, _ := strings.Cut(key, ".")
			typ, ok := rowTypes[bucket]
			switch {
			case archiveBuckets[bucket].Class != BucketArchived:
				t.Errorf("%s names %q, but %q is not an archived bucket", list, key, bucket)
			case !ok:
				t.Errorf("%s names %q, but the archive seed has no %s row to check it on", list, key, bucket)
			case reason == "":
				t.Errorf("%s gives no reason for %q", list, key)
			default:
				if _, found := typ.FieldByName(field); !found {
					t.Errorf("%s names %q, but %s has no field %s", list, key, typ.Name(), field)
				}
			}
		}
	}
	check("archiveExcludedFields", archiveExcludedFields)
	check("archiveDerivedFields", archiveDerivedFields)
	for key := range archiveDerivedFields {
		if _, both := archiveExcludedFields[key]; both {
			t.Errorf("%q is both excluded and derived", key)
		}
	}
}

func TestArchiveSeedFillsEveryArchivedBucket(t *testing.T) {
	fx := setupArchiveFixture(t)
	contents := readArchiveContents(t, fx.db, fx.familyId)
	for name, entry := range archiveBuckets {
		if entry.Class == BucketArchived && len(contents[name]) == 0 {
			t.Errorf("the archive seed leaves %q empty", name)
		}
	}
}

func isVideoRow(row archiveRow) bool { return strings.HasPrefix(row["Media"], "video:") }

func TestFamilyArchiveRoundTrip(t *testing.T) {
	fx := setupArchiveFixture(t)
	source := readArchiveContents(t, fx.db, fx.familyId)

	bundle := fx.downloadArchive(t, fx.owner, "everything")
	restorer := fx.newUser(t, "restorer")
	fx.importArchive(t, restorer, bundle, importEverything)
	restored := readArchiveContents(t, fx.db, restorer.FamilyId)
	assertArchiveMatches(t, source, restored)

	fx.importArchive(t, restorer, bundle, importEverything)
	reimported := readArchiveContents(t, fx.db, restorer.FamilyId)
	assertArchiveMatches(t, restored, reimported)
}

func TestRecordsThenEverythingRestoresMediaLinks(t *testing.T) {
	fx := setupArchiveFixture(t)
	source := readArchiveContents(t, fx.db, fx.familyId)
	records := fx.downloadArchive(t, fx.owner, "records")
	everything := fx.downloadArchive(t, fx.owner, "everything")
	restorer := fx.newUser(t, "restorer")

	fx.importArchive(t, restorer, records, importEverything)
	fx.importArchive(t, restorer, everything, importEverything)
	restored := readArchiveContents(t, fx.db, restorer.FamilyId)
	fx.importArchive(t, restorer, everything, importEverything)
	assertArchiveMatches(t, restored, readArchiveContents(t, fx.db, restorer.FamilyId))

	if books := restored["books"]; len(books) != 1 || books[0]["Revision"] != "2" {
		t.Fatalf("filling the restored book should increment its revision once: %v", books)
	}
	if appearances := restored["appearances"]; len(appearances) != 1 || appearances[0]["Revision"] != "2" {
		t.Fatalf("linking the restored performance's photos should increment its revision once: %v", appearances)
	}
	// The first restore created the book and performance; the second changed their media.
	restored["books"][0]["Revision"] = source["books"][0]["Revision"]
	restored["appearances"][0]["Revision"] = source["appearances"][0]["Revision"]
	assertArchiveMatches(t, source, restored)
}

func TestFormatV1ArchiveImports(t *testing.T) {
	fx := setupArchiveFixture(t)
	data, err := os.ReadFile("testdata/archive_v1.json")
	if err != nil {
		t.Fatal(err)
	}
	var legacy archiveRecords
	if err := json.Unmarshal(data, &legacy); err != nil {
		t.Fatal(err)
	}

	moments := 0
	for _, m := range legacy.Milestones {
		if m.InterviewId == 0 {
			moments++
		}
	}

	restorer := fx.newUser(t, "restorer")
	var resp ImportDataResponse
	fx.call(t, restorer, func(ctx *vbeam.Context) {
		resp, err = ImportData(ctx, ImportDataRequest{
			JsonData: string(data), ImportMilestones: true, ImportActivities: true,
		})
	})
	if err != nil {
		t.Fatal(err)
	}
	if len(resp.Errors) > 0 {
		t.Errorf("import errors: %v", resp.Errors)
	}
	if resp.section("people").Imported != len(legacy.People) ||
		resp.section("measurements").Imported != len(legacy.Heights)+len(legacy.Weights) ||
		resp.section("milestones").Imported != moments ||
		resp.section("relations").Imported != len(legacy.Relations) ||
		resp.section("books").Imported != len(legacy.Books) ||
		resp.section("interviews").Imported != len(legacy.Interviews) ||
		resp.section("activities").Imported != len(legacy.Activities) {
		t.Errorf("imported %+v from a fixture of %d people, %d measurements, %d moments, %d relations, %d books, %d interviews, %d activities",
			resp, len(legacy.People), len(legacy.Heights)+len(legacy.Weights), moments,
			len(legacy.Relations), len(legacy.Books), len(legacy.Interviews), len(legacy.Activities))
	}

	restored := readArchiveContents(t, fx.db, restorer.FamilyId)
	for _, bucket := range []string{"people", "growth_data", "milestones", "tags", "activities", "interviews", "books"} {
		if len(restored[bucket]) == 0 {
			t.Errorf("the v1 fixture imported nothing into %s", bucket)
		}
	}
}

// downloadArchive fetches a family archive from db the way the settings page does.
func downloadArchive(t *testing.T, db *vbolt.DB, user User, kind string, familyId int) *httptest.ResponseRecorder {
	t.Helper()
	previous := appDb
	appDb = db
	defer func() { appDb = previous }()
	target := "/api/archive?kind=" + kind
	if familyId != 0 {
		target += "&familyId=" + strconv.Itoa(familyId)
	}
	req := httptest.NewRequest(http.MethodGet, target, nil)
	req = req.WithContext(context.WithValue(req.Context(), UserContextKey, user))
	rec := httptest.NewRecorder()
	archiveDownloadHandler(rec, req)
	return rec
}

func (fx *archiveFixture) downloadArchive(t *testing.T, user User, kind string) []byte {
	t.Helper()
	rec := downloadArchive(t, fx.db, user, kind, 0)
	if rec.Code != http.StatusOK {
		t.Fatalf("download %s = %d %s", kind, rec.Code, rec.Body.String())
	}
	return rec.Body.Bytes()
}

func downloadRecords(t *testing.T, db *vbolt.DB, user User) (records archiveRecords) {
	t.Helper()
	rec := downloadArchive(t, db, user, "records", 0)
	if rec.Code != http.StatusOK {
		t.Fatalf("download records = %d %s", rec.Code, rec.Body.String())
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &records); err != nil {
		t.Fatal(err)
	}
	return
}

var importEverything = ImportDataRequest{ImportMilestones: true, ImportActivities: true}

func (fx *archiveFixture) importArchive(t *testing.T, user User, bundle []byte, options ImportDataRequest) ImportDataResponse {
	t.Helper()
	rec := postImportArchive(t, user, bundle, options)
	var resp ImportDataResponse
	if rec.Code != http.StatusOK {
		t.Fatalf("import = %d %s", rec.Code, rec.Body.String())
	}
	if err := json.NewDecoder(rec.Body).Decode(&resp); err != nil {
		t.Fatal(err)
	}
	for _, job := range drainPhotoJobs() {
		t.Cleanup(func() { deletePhotoFiles(Image{FilePath: job.FilePath}) })
	}
	return resp
}

// postImportBundle imports a zip the way the import page does: begin, PUT to
// the signed URL, complete, then wait for the job. It answers like an HTTP
// endpoint so callers can check the outcome by status code.
func postImportArchive(t *testing.T, user User, bundle []byte, options ImportDataRequest) *httptest.ResponseRecorder {
	t.Helper()
	useArchiveUploadStore(t)
	rec := httptest.NewRecorder()
	fail := func(err error) *httptest.ResponseRecorder {
		rec.WriteHeader(http.StatusBadRequest)
		rec.WriteString(err.Error())
		return rec
	}
	begun, err := callProc(t, user, BeginArchiveImport, BeginArchiveImportRequest{
		FamilyId: options.FamilyId, Filename: archiveFilename(bundle), Size: len(bundle),
	})
	if err != nil {
		return fail(err)
	}
	if put := sendUpload(activeMediaStore().(*localMediaStore), begun.Upload, bundle); put.Code != http.StatusOK {
		return put
	}
	status, err := runArchiveImport(t, user, begun.ImportId, options)
	if err != nil {
		return fail(err)
	}
	if status.State != "done" {
		return fail(errors.New(status.Error))
	}
	rec.WriteHeader(http.StatusOK)
	json.NewEncoder(rec).Encode(status.Result)
	return rec
}

func archiveFilename(archive []byte) string {
	if bytes.HasPrefix(archive, []byte("{")) {
		return "family-records.json"
	}
	return "family.zip"
}

// runArchiveImport completes an uploaded archive and waits for its job.
func runArchiveImport(t *testing.T, user User, importId int, options ImportDataRequest) (ArchiveImportStatus, error) {
	t.Helper()
	if _, err := callProc(t, user, CompleteArchiveImport, CompleteArchiveImportRequest{ImportId: importId, Options: options}); err != nil {
		return ArchiveImportStatus{}, err
	}
	waitForArchiveImports()
	return callProc(t, user, GetArchiveImportStatus, GetArchiveImportStatusRequest{ImportId: importId})
}

// useArchiveUploadStore gives a test without a media store a local one whose
// uploads are gated the way the server gates them.
func useArchiveUploadStore(t *testing.T) {
	t.Helper()
	store, ok := activeMediaStore().(*localMediaStore)
	if !ok {
		var err error
		if store, err = newLocalMediaStore(filepath.Join(t.TempDir(), "media"), []byte("archive-upload-test-key")); err != nil {
			t.Fatal(err)
		}
		previousStore, previousFree := mediaStore, freeDiskBytes
		mediaStore = store
		freeDiskBytes = func(string) (int64, error) { return 1 << 50, nil }
		t.Cleanup(func() { mediaStore, freeDiskBytes = previousStore, previousFree })
	}
	store.gate = mediaUploadGate(appDb)
}

func callProc[Req any, Resp any](t *testing.T, user User, proc func(*vbeam.Context, Req) (Resp, error), req Req) (resp Resp, err error) {
	t.Helper()
	token := testAuthToken(t, user)
	vbolt.WithWriteTx(appDb, func(tx *vbolt.Tx) {
		resp, err = proc(&vbeam.Context{Tx: tx, Token: token}, req)
		vbolt.TxCommit(tx)
	})
	return
}

func drainPhotoJobs() (photos []Image) {
	pw := globalPhotoWorker
	vbolt.WithReadTx(pw.db, func(tx *vbolt.Tx) {
		for id, ok := pw.pop(); ok; id, ok = pw.pop() {
			photos = append(photos, GetImageById(tx, id))
		}
	})
	return
}

func TestImportReportsEverySection(t *testing.T) {
	fx := setupArchiveFixture(t)
	interviews := len(readArchiveContents(t, fx.db, fx.familyId)["interviews"])
	bundle := fx.downloadArchive(t, fx.owner, "everything")
	restorer := fx.newUser(t, "restorer")

	first := fx.importArchive(t, restorer, bundle, importEverything)
	want := []ImportSection{
		{Section: "people", Imported: 3},
		{Section: "tags", Imported: 1},
		{Section: "measurements", Imported: 3}, // a height, a weight and Ada's birth weight
		{Section: "relations", Imported: 1},
		{Section: "milestones", Imported: 1},
		{Section: "photos", Imported: 2},
		{Section: "videos", Imported: 1},
		{Section: "clips", Imported: 1},
		{Section: "interviews", Imported: interviews},
		{Section: "activities", Imported: 1},
		{Section: "seasons", Imported: 1},
		{Section: "events", Imported: 1},
		{Section: "entries", Imported: 1},
		{Section: "appearances", Imported: 1},
		{Section: "results", Imported: 1},
		{Section: "highlights", Imported: 2},
		{Section: "books", Imported: 1},
	}
	if !reflect.DeepEqual(first.Sections, want) {
		t.Errorf("first import sections:\n got %+v\nwant %+v", first.Sections, want)
	}

	second := fx.importArchive(t, restorer, bundle, importEverything)
	var again []ImportSection
	for _, s := range want {
		again = append(again, ImportSection{Section: s.Section, Merged: s.Imported})
	}
	if !reflect.DeepEqual(second.Sections, again) {
		t.Errorf("re-import sections:\n got %+v\nwant %+v", second.Sections, again)
	}
}

func (r ImportDataResponse) section(name string) ImportSection {
	for _, s := range r.Sections {
		if s.Section == name {
			return s
		}
	}
	return ImportSection{Section: name}
}

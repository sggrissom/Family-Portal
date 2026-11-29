package backend

import (
	"archive/zip"
	"bytes"
	"encoding/json"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

	"go.hasen.dev/vbeam"
	"go.hasen.dev/vbolt"
)

func (fx *archiveFixture) exportRecords(t *testing.T, user User) string {
	t.Helper()
	var resp ExportDataResponse
	var err error
	fx.call(t, user, func(ctx *vbeam.Context) { resp, err = ExportData(ctx, ExportDataRequest{}) })
	if err != nil {
		t.Fatal(err)
	}
	return resp.JsonData
}

func (fx *archiveFixture) importRecords(t *testing.T, user User, req ImportDataRequest) (resp ImportDataResponse, err error) {
	t.Helper()
	fx.call(t, user, func(ctx *vbeam.Context) { resp, err = ImportData(ctx, req) })
	return
}

func bundleRecords(t *testing.T, bundle []byte) []byte {
	t.Helper()
	zr, err := zip.NewReader(bytes.NewReader(bundle), int64(len(bundle)))
	if err != nil {
		t.Fatal(err)
	}
	for _, zf := range zr.File {
		if zf.Name == "data.json" {
			rc, _ := zf.Open()
			defer rc.Close()
			data, _ := io.ReadAll(rc)
			return data
		}
	}
	t.Fatal("bundle has no data.json")
	return nil
}

var perImportFields = []archiveMask{
	{"families", "", "each restorer has its own family"},
}

func TestRecordsAndZipImportsGiveTheSameFamily(t *testing.T) {
	fx := setupArchiveFixture(t)
	records := fx.exportRecords(t, fx.owner)
	bundle := fx.exportBundle(t, fx.owner, "records")

	fromRecords := fx.newUser(t, "records")
	if _, err := fx.importRecords(t, fromRecords, ImportDataRequest{JsonData: records, ImportMilestones: true, ImportActivities: true}); err != nil {
		t.Fatal(err)
	}
	fromZip := fx.newUser(t, "zip")
	fx.importBundle(t, fromZip, bundle, importEverything)

	a := readArchiveContents(t, fx.db, fromRecords.FamilyId).without(perImportFields)
	b := readArchiveContents(t, fx.db, fromZip.FamilyId).without(perImportFields)
	if len(a["people"]) == 0 || len(a["milestones"]) == 0 {
		t.Fatal("the records import brought nothing across")
	}
	for _, d := range diffArchiveContents(a, b) {
		t.Errorf("zip and records imports differ: %s", d)
	}
}

func TestZipImportHonoursTheImportOptions(t *testing.T) {
	fx := setupArchiveFixture(t)
	bundle := fx.exportBundle(t, fx.owner, "everything")
	var records archiveRecords
	if err := json.Unmarshal(bundleRecords(t, bundle), &records); err != nil {
		t.Fatal(err)
	}
	chosen := records.People[0]

	restorer := fx.newUser(t, "restorer")
	resp := fx.importBundle(t, restorer, bundle, ImportDataRequest{FilterPersonIds: []int{chosen.Id}})
	if resp.section("people").Imported != 1 || resp.section("milestones").Imported != 0 || resp.section("activities").Imported != 0 {
		t.Errorf("imported %+v; want only %s, without moments or activities", resp, chosen.Name)
	}
	inScope := 0
	for _, photo := range records.Photos {
		if len(photo.PersonIds) == 0 || slices.Contains(photo.PersonIds, chosen.Id) {
			inScope++
		}
	}
	if resp.section("photos").Imported != inScope || inScope == len(records.Photos) {
		t.Errorf("imported %d of %d photos; want the %d of or without %s", resp.section("photos").Imported, len(records.Photos), inScope, chosen.Name)
	}
	restored := readArchiveContents(t, fx.db, restorer.FamilyId)
	if len(restored["people"]) != 1 || len(restored["milestones"]) != 0 || len(restored["activities"]) != 0 {
		t.Errorf("restored %d people, %d moments, %d activities; want 1, 0, 0",
			len(restored["people"]), len(restored["milestones"]), len(restored["activities"]))
	}
}

func TestZipImportPreviewAndDryRunWriteNothing(t *testing.T) {
	fx := setupArchiveFixture(t)
	bundle := fx.exportBundle(t, fx.owner, "everything")
	restorer := fx.newUser(t, "restorer")
	before := readArchiveContents(t, fx.db, restorer.FamilyId)
	photoDir := filepath.Dir(photoOriginalPath("photos/x.jpg"))
	filesBefore, _ := os.ReadDir(photoDir)

	preview := fx.importBundle(t, restorer, bundle, ImportDataRequest{PreviewOnly: true})
	if len(preview.MatchedPeople) == 0 || len(preview.AvailablePeople) != len(preview.MatchedPeople) {
		t.Errorf("preview listed %d people with %d matches", len(preview.AvailablePeople), len(preview.MatchedPeople))
	}

	dry := importEverything
	dry.DryRun = true
	dryResp := fx.importBundle(t, restorer, bundle, dry)
	for _, d := range diffArchiveContents(before, readArchiveContents(t, fx.db, restorer.FamilyId)) {
		t.Errorf("a preview or dry run changed the family: %s", d)
	}
	if filesAfter, _ := os.ReadDir(photoDir); len(filesAfter) != len(filesBefore) {
		t.Errorf("a dry run wrote %d photo files", len(filesAfter)-len(filesBefore))
	}

	real := fx.importBundle(t, restorer, bundle, importEverything)
	dryResp.PersonIdMapping, real.PersonIdMapping = nil, nil
	dryJSON, _ := json.Marshal(dryResp)
	realJSON, _ := json.Marshal(real)
	if real.section("photos").Imported == 0 || string(dryJSON) != string(realJSON) {
		t.Errorf("dry run reported\n%s\nbut the import reported\n%s", dryJSON, realJSON)
	}
}

func TestRecordsImportReportsTheMediaItLeftOut(t *testing.T) {
	fx := setupArchiveFixture(t)
	data := bundleRecords(t, fx.exportBundle(t, fx.owner, "everything"))
	var records archiveRecords
	if err := json.Unmarshal(data, &records); err != nil {
		t.Fatal(err)
	}
	if len(records.Photos) == 0 || len(records.Videos) == 0 {
		t.Fatalf("the seed exported %d photos and %d videos", len(records.Photos), len(records.Videos))
	}

	restorer := fx.newUser(t, "restorer")
	resp, err := fx.importRecords(t, restorer, ImportDataRequest{JsonData: string(data), ImportMilestones: true})
	if err != nil {
		t.Fatal(err)
	}
	if resp.section("photos").Imported != 0 || resp.section("photos").Skipped != len(records.Photos) || resp.section("videos").Skipped != len(records.Videos) {
		t.Errorf("imported %d photos, skipped %d photos and %d videos; want 0, %d, %d",
			resp.section("photos").Imported, resp.section("photos").Skipped, resp.section("videos").Skipped, len(records.Photos), len(records.Videos))
	}
	if !strings.Contains(strings.Join(resp.Warnings, "\n"), "files aren't in this file") {
		t.Errorf("no warning about the missing media in %v", resp.Warnings)
	}
	if n := len(readArchiveContents(t, fx.db, restorer.FamilyId)["images"]); n != 0 {
		t.Errorf("a records import created %d media records without files", n)
	}
}

func TestImportingRecordsTwiceChangesNothing(t *testing.T) {
	fx := setupArchiveFixture(t)
	records := fx.exportRecords(t, fx.owner)
	restorer := fx.newUser(t, "restorer")
	req := ImportDataRequest{JsonData: records, ImportMilestones: true, ImportActivities: true}

	first, err := fx.importRecords(t, restorer, req)
	if err != nil {
		t.Fatal(err)
	}
	once := readArchiveContents(t, fx.db, restorer.FamilyId)
	again, err := fx.importRecords(t, restorer, req)
	if err != nil {
		t.Fatal(err)
	}
	for _, d := range diffArchiveContents(once, readArchiveContents(t, fx.db, restorer.FamilyId)) {
		t.Errorf("the second import changed the family: %s", d)
	}
	if again.section("people").Imported != 0 || again.section("people").Merged != first.section("people").Imported ||
		again.section("measurements").Imported != 0 || again.section("measurements").Merged != first.section("measurements").Imported ||
		again.section("milestones").Imported != 0 || again.section("milestones").Merged != first.section("milestones").Imported {
		t.Errorf("second import reported %+v after a first of %+v", again, first)
	}
}

func TestImportRejectsFilesItCannotRead(t *testing.T) {
	fx := setupArchiveFixture(t)
	var records map[string]any
	if err := json.Unmarshal([]byte(fx.exportRecords(t, fx.owner)), &records); err != nil {
		t.Fatal(err)
	}
	records["formatVersion"] = archiveFormatVersion + 1
	newer, _ := json.Marshal(records)

	restorer := fx.newUser(t, "restorer")
	for name, data := range map[string]string{"newer format": string(newer), "not json": "not a backup"} {
		if _, err := fx.importRecords(t, restorer, ImportDataRequest{JsonData: data}); err == nil {
			t.Errorf("%s: imported without an error", name)
		}
	}
	if n := len(readArchiveContents(t, fx.db, restorer.FamilyId)["people"]); n != 0 {
		t.Errorf("a rejected file left %d people", n)
	}
}

func TestImportRejectsRecordsThatDontHoldTogether(t *testing.T) {
	fx := setupArchiveFixture(t)
	born := time.Date(2015, 7, 11, 0, 0, 0, 0, time.UTC)
	ruth := ImportPerson{Id: 1, Name: "Ruth", Birthday: time.Date(1985, 3, 2, 0, 0, 0, 0, time.UTC)}
	nora := ImportPerson{Id: 2, Name: "Nora", Birthday: born}
	cases := []struct {
		name    string
		records archiveRecords
		want    string
	}{
		{"no people", archiveRecords{}, "No people found"},
		{"a person with no name", archiveRecords{People: []ImportPerson{{Id: 1, Birthday: born}}}, "has no name"},
		{"a person with no birthday", archiveRecords{People: []ImportPerson{{Id: 1, Name: "Nora"}}}, "invalid birthday"},
		{"a relation to someone not in the file", archiveRecords{
			People: []ImportPerson{ruth, nora}, Relations: []ExportRelation{{FromId: 1, ToId: 99, Kind: "parent"}},
		}, "unknown person"},
		{"a person related to themselves", archiveRecords{
			People: []ImportPerson{ruth, nora}, Relations: []ExportRelation{{FromId: 1, ToId: 1, Kind: "sibling"}},
		}, "themselves"},
		{"a relation of unknown kind", archiveRecords{
			People: []ImportPerson{ruth, nora}, Relations: []ExportRelation{{FromId: 1, ToId: 2, Kind: "godparent"}},
		}, "unknown kind"},
	}

	restorer := fx.newUser(t, "restorer")
	for _, c := range cases {
		data, _ := json.Marshal(c.records)
		_, err := fx.importRecords(t, restorer, ImportDataRequest{JsonData: string(data)})
		if err == nil || !strings.Contains(err.Error(), c.want) {
			t.Errorf("%s: import error = %v; want one mentioning %q", c.name, err, c.want)
		}
	}
	if n := len(readArchiveContents(t, fx.db, restorer.FamilyId)["people"]); n != 0 {
		t.Errorf("rejected files left %d people", n)
	}

	valid, _ := json.Marshal(archiveRecords{
		People: []ImportPerson{ruth, nora}, Relations: []ExportRelation{{FromId: 1, ToId: 2, Kind: "parent"}},
	})
	if resp, err := fx.importRecords(t, restorer, ImportDataRequest{JsonData: string(valid)}); err != nil || resp.section("relations").Imported != 1 {
		t.Errorf("a valid file: imported %d relations, error %v; want 1 and none", resp.section("relations").Imported, err)
	}
}

func TestZipImportCannotReachAnotherFamily(t *testing.T) {
	fx := setupArchiveFixture(t)
	bundle := fx.exportBundle(t, fx.owner, "records")
	outsider := fx.newUser(t, "outsider")
	before := readArchiveContents(t, fx.db, fx.familyId)

	rec := postImportBundle(t, outsider, bundle, ImportDataRequest{FamilyId: fx.familyId, ImportMilestones: true})
	if rec.Code == http.StatusOK {
		t.Fatalf("an outsider imported into another family: %s", rec.Body.String())
	}
	for _, d := range diffArchiveContents(before, readArchiveContents(t, fx.db, fx.familyId)) {
		t.Errorf("the refused import changed the family: %s", d)
	}
}

func TestBooksFindMomentsAndInterviewsAlreadyInTheFamily(t *testing.T) {
	fx := setupArchiveFixture(t)
	records := fx.exportRecords(t, fx.owner)
	var withoutBooks map[string]any
	if err := json.Unmarshal([]byte(records), &withoutBooks); err != nil {
		t.Fatal(err)
	}
	delete(withoutBooks, "books")
	momentsOnly, _ := json.Marshal(withoutBooks)

	restorer := fx.newUser(t, "restorer")
	if _, err := fx.importRecords(t, restorer, ImportDataRequest{JsonData: string(momentsOnly), ImportMilestones: true}); err != nil {
		t.Fatal(err)
	}
	resp, err := fx.importRecords(t, restorer, ImportDataRequest{JsonData: records})
	if err != nil {
		t.Fatal(err)
	}
	if resp.section("books").Imported == 0 {
		t.Fatal("no books imported")
	}
	source := readArchiveContents(t, fx.db, fx.familyId)["books"]
	restored := readArchiveContents(t, fx.db, restorer.FamilyId)["books"]
	if len(restored) != 1 {
		t.Fatalf("restored %d books, want 1", len(restored))
	}
	kept := map[string]bool{}
	for k, v := range restored[0] {
		if strings.HasPrefix(k, "Items.") && strings.HasSuffix(k, ".SourceId") {
			kept[v] = true
		}
	}
	for _, item := range []string{"Items.0", "Items.2"} {
		if want := source[0][item+".SourceId"]; want == "" || !kept[want] {
			t.Errorf("restored book %v lost the item %q", restored[0], want)
		}
	}
}

func TestFilteredOutMediaIsNotReportedAsSkipped(t *testing.T) {
	fx := setupArchiveFixture(t)
	bundle := fx.exportBundle(t, fx.owner, "everything")
	data := bundleRecords(t, bundle)
	var records archiveRecords
	if err := json.Unmarshal(data, &records); err != nil {
		t.Fatal(err)
	}
	chosen := records.People[0]
	wantPhotos, wantVideos := 0, 0
	for _, photo := range records.Photos {
		if len(photo.PersonIds) == 0 || slices.Contains(photo.PersonIds, chosen.Id) {
			wantPhotos++
		}
	}
	for _, video := range records.Videos {
		if len(video.PersonIds) == 0 || slices.Contains(video.PersonIds, chosen.Id) {
			wantVideos++
		}
	}
	if wantPhotos == len(records.Photos) && wantVideos == len(records.Videos) {
		t.Fatalf("the filter on %s leaves out no media", chosen.Name)
	}
	req := ImportDataRequest{FilterPersonIds: []int{chosen.Id}}

	fromZip := fx.importBundle(t, fx.newUser(t, "zip"), bundle, req)
	if fromZip.section("photos").Skipped != 0 || fromZip.section("videos").Skipped != 0 || fromZip.section("videos").Imported != wantVideos {
		t.Errorf("zip skipped %d photos and %d videos and imported %d videos; want 0, 0 and %d",
			fromZip.section("photos").Skipped, fromZip.section("videos").Skipped, fromZip.section("videos").Imported, wantVideos)
	}

	req.JsonData = string(data)
	fromRecords, err := fx.importRecords(t, fx.newUser(t, "records"), req)
	if err != nil {
		t.Fatal(err)
	}
	if fromRecords.section("photos").Skipped != wantPhotos || fromRecords.section("videos").Skipped != wantVideos {
		t.Errorf("records skipped %d photos and %d videos; want %d and %d",
			fromRecords.section("photos").Skipped, fromRecords.section("videos").Skipped, wantPhotos, wantVideos)
	}
}

func TestReimportMatchesPeopleWhoseBirthdayIsNotAtMidnight(t *testing.T) {
	fx := setupArchiveFixture(t)
	var records archiveRecords
	if err := json.Unmarshal([]byte(fx.exportRecords(t, fx.owner)), &records); err != nil {
		t.Fatal(err)
	}
	for i := range records.People {
		records.People[i].Birthday = records.People[i].Birthday.Add(15 * time.Hour)
	}
	data, err := json.Marshal(records)
	if err != nil {
		t.Fatal(err)
	}
	restorer := fx.newUser(t, "restorer")
	req := ImportDataRequest{JsonData: string(data)}
	first, err := fx.importRecords(t, restorer, req)
	if err != nil {
		t.Fatal(err)
	}
	again, err := fx.importRecords(t, restorer, req)
	if err != nil {
		t.Fatal(err)
	}
	if again.section("people").Imported != 0 || again.section("people").Merged != first.section("people").Imported {
		t.Errorf("second import added %d and merged %d people; want 0 and %d", again.section("people").Imported, again.section("people").Merged, first.section("people").Imported)
	}
}

func (fx *archiveFixture) listPeople(t *testing.T, user User) map[string]Person {
	t.Helper()
	var resp ListPeopleResponse
	var err error
	fx.call(t, user, func(ctx *vbeam.Context) { resp, err = ListPeople(ctx, Empty{}) })
	if err != nil {
		t.Fatal(err)
	}
	people := map[string]Person{}
	for _, p := range resp.People {
		people[p.Name] = p
	}
	return people
}

// withFutureBirthday moves one person's birthday a few months ahead and
// returns the file with formatVersion set to version (0 leaves it out).
func withFutureBirthday(t *testing.T, data []byte, name string, version int) string {
	t.Helper()
	var file map[string]any
	if err := json.Unmarshal(data, &file); err != nil {
		t.Fatal(err)
	}
	due := time.Now().AddDate(0, 4, 0).UTC().Truncate(24 * time.Hour)
	found := false
	for _, p := range file["people"].([]any) {
		person := p.(map[string]any)
		if person["Name"] == name {
			person["Birthday"] = due.Format(time.RFC3339)
			delete(person, "IsPregnancy")
			found = true
		}
	}
	if !found {
		t.Fatalf("no person %q in the file", name)
	}
	delete(file, "formatVersion")
	if version > 0 {
		file["formatVersion"] = version
	}
	out, err := json.Marshal(file)
	if err != nil {
		t.Fatal(err)
	}
	return string(out)
}

func TestLegacyFileWithAFutureBirthdayImportsItAsAPregnancy(t *testing.T) {
	fx := setupArchiveFixture(t)
	data, err := os.ReadFile("testdata/archive_v1.json")
	if err != nil {
		t.Fatal(err)
	}
	restorer := fx.newUser(t, "restorer")
	resp, err := fx.importRecords(t, restorer, ImportDataRequest{
		JsonData: withFutureBirthday(t, data, "Bump", 0), ImportMilestones: true, ImportActivities: true,
	})
	if err != nil {
		t.Fatal(err)
	}
	if resp.section("people").Imported != 3 || resp.section("measurements").Imported != 2 {
		t.Errorf("imported %d people and %d measurements; want 3 and 2", resp.section("people").Imported, resp.section("measurements").Imported)
	}
	if bump, ok := fx.listPeople(t, restorer)["Bump"]; !ok || !bump.IsPregnancy {
		t.Errorf("Bump = %+v; want a pregnancy", bump)
	}
	if !slices.ContainsFunc(resp.Warnings, func(w string) bool { return strings.Contains(w, "Bump") && strings.Contains(w, "pregnancy") }) {
		t.Errorf("warnings %q don't say Bump was imported as a pregnancy", resp.Warnings)
	}
}

func TestFutureBirthdayOnSomeoneNotExpectedIsRejected(t *testing.T) {
	fx := setupArchiveFixture(t)
	restorer := fx.newUser(t, "restorer")
	_, err := fx.importRecords(t, restorer, ImportDataRequest{
		JsonData: withFutureBirthday(t, []byte(fx.exportRecords(t, fx.owner)), "Ben", archiveFormatVersion),
	})
	if err == nil || !strings.Contains(err.Error(), "Ben") {
		t.Errorf("import err = %v; want Ben's future birthday rejected", err)
	}
	if people := fx.listPeople(t, restorer); len(people) != 0 {
		t.Errorf("rejected import still added %d people", len(people))
	}
}

func TestArchiveTimestampsFallBackWhenTheFileLacksThem(t *testing.T) {
	fx := setupArchiveFixture(t)
	var records archiveRecords
	if err := json.Unmarshal([]byte(fx.exportRecords(t, fx.owner)), &records); err != nil {
		t.Fatal(err)
	}
	tagged := time.Date(2024, 9, 2, 8, 0, 0, 0, time.UTC)
	answer := slices.IndexFunc(records.Milestones, func(m ExportMilestone) bool { return m.InterviewId != 0 })
	if answer < 0 || len(records.Interviews) == 0 || len(records.Books) == 0 || len(records.Tags) == 0 {
		t.Fatal("the seed has no interview answer, interview, book or tag")
	}
	tag := records.Tags[0].Name
	records.Milestones[answer].TagNames = []string{tag}
	records.Milestones[answer].TagsAddedAt = map[string]time.Time{strings.ToLower(tag): tagged}
	for i := range records.Interviews {
		records.Interviews[i].CreatedAt = time.Time{}
	}
	for i := range records.Books {
		records.Books[i].UpdatedAt, records.Books[i].ReviewedAt = time.Time{}, time.Time{}
	}
	data, err := json.Marshal(records)
	if err != nil {
		t.Fatal(err)
	}

	restorer := fx.newUser(t, "restorer")
	if _, err := fx.importRecords(t, restorer, ImportDataRequest{JsonData: string(data), ImportMilestones: true}); err != nil {
		t.Fatal(err)
	}
	restored := map[string][]any{}
	vbolt.WithReadTx(fx.db, func(tx *vbolt.Tx) {
		for _, bucket := range []string{"milestone_tags", "interviews", "books"} {
			restored[bucket] = archiveReaders[bucket](tx, restorer.FamilyId)
		}
	})
	answerTagged := false
	for _, row := range restored["milestone_tags"] {
		answerTagged = answerTagged || row.(MilestoneTag).CreatedAt.Equal(tagged)
	}
	if !answerTagged {
		t.Errorf("the interview answer's tag was not stamped with when the archive says it was added")
	}
	for _, row := range restored["interviews"] {
		if row.(Interview).CreatedAt.IsZero() {
			t.Errorf("interview %d was imported with no createdAt", row.(Interview).Id)
		}
	}
	for _, row := range restored["books"] {
		if book := row.(Book); book.UpdatedAt.IsZero() || book.ReviewedAt.IsZero() {
			t.Errorf("book %q was imported updated %v, reviewed %v", book.Title, book.UpdatedAt, book.ReviewedAt)
		}
	}
}

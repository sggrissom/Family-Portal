package backend

import (
	"encoding/json"
	"reflect"
	"testing"

	"go.hasen.dev/vbolt"
)

func (fx *archiveFixture) onlyEvent(t *testing.T, familyId int) (event Event) {
	t.Helper()
	vbolt.WithReadTx(fx.db, func(tx *vbolt.Tx) {
		events := GetFamilyEvents(tx, familyId)
		if len(events) != 1 {
			t.Fatalf("family %d has %d events, want 1", familyId, len(events))
		}
		event = events[0]
	})
	return
}

func setTitles(set EventHighlightSet) []string {
	titles := []string{}
	for _, clip := range set.Clips {
		titles = append(titles, clip.Title)
	}
	return titles
}

func (fx *archiveFixture) highlightsOf(t *testing.T, user User) EventHighlightsResponse {
	t.Helper()
	resp, err := callProc(t, user, GetEventHighlights, EventHighlightsRequest{EventId: fx.onlyEvent(t, user.FamilyId).Id})
	if err != nil {
		t.Fatalf("GetEventHighlights() error = %v", err)
	}
	return resp
}

func TestArchiveRestoresHighlightsInTheirOrder(t *testing.T) {
	fx := setupArchiveFixture(t)
	video := familyVideos(t, fx.db, fx.familyId)[0]
	splash := VideoClip{FamilyId: fx.familyId, SourceImageId: video.Id, StartMs: 0, EndMs: 600, PosterMs: 100, Title: "Splash", Revision: 1, CreatedAt: archiveSeedTime, UpdatedAt: archiveSeedTime}
	vbolt.WithWriteTx(fx.db, func(tx *vbolt.Tx) {
		splash.Id = vbolt.NextIntId(tx, VideoClipBkt)
		writeVideoClipTx(tx, splash)
		vbolt.TxCommit(tx)
	})
	source := fx.highlightsOf(t, fx.owner)
	ada := source.People[0]
	if _, err := callProc(t, fx.owner, SetHighlights, SetHighlightsRequest{
		EventId: source.EventId, PersonId: ada.PersonId, Revision: ada.Revision,
		ClipIds: []int{splash.Id, ada.Clips[0].Id},
	}); err != nil {
		t.Fatalf("SetHighlights() error = %v", err)
	}

	bundle := fx.downloadArchive(t, fx.owner, "everything")
	restorer := fx.newUser(t, "restorer")
	resp := fx.importArchive(t, restorer, bundle, importEverything)
	if got := resp.section("highlights"); got != (ImportSection{Section: "highlights", Imported: 2}) {
		t.Errorf("highlights section %+v, want 2 imported", got)
	}

	restored := fx.highlightsOf(t, restorer)
	if restored.EventId == source.EventId {
		t.Fatal("restored into the source event")
	}
	if got := setTitles(restored.Show); !reflect.DeepEqual(got, []string{"The big wave"}) {
		t.Errorf("restored show's highlights %v", got)
	}
	if len(restored.People) != 1 || restored.People[0].Name != "Ada" || restored.People[0].PersonId == ada.PersonId {
		t.Fatalf("restored people %+v, want the restored Ada", restored.People)
	}
	if got := setTitles(restored.People[0]); !reflect.DeepEqual(got, []string{"Splash", "The big wave"}) {
		t.Errorf("restored Ada's highlights %v, want Splash then The big wave", got)
	}

	again := fx.importArchive(t, restorer, bundle, importEverything)
	if got := again.section("highlights"); got != (ImportSection{Section: "highlights", Merged: 2}) {
		t.Errorf("reimport highlights section %+v, want 2 merged", got)
	}
	if got := setTitles(fx.highlightsOf(t, restorer).People[0]); !reflect.DeepEqual(got, []string{"Splash", "The big wave"}) {
		t.Errorf("Ada's highlights after reimport %v", got)
	}
}

func TestEmptiedHighlightsAreLeftOutOfTheArchiveAndRefilledOnImport(t *testing.T) {
	fx := setupArchiveFixture(t)
	source := fx.highlightsOf(t, fx.owner)
	ada := source.People[0]
	if _, err := callProc(t, fx.owner, SetHighlights, SetHighlightsRequest{EventId: source.EventId, PersonId: ada.PersonId, Revision: ada.Revision}); err != nil {
		t.Fatalf("SetHighlights() error = %v", err)
	}
	emptied := fx.downloadArchive(t, fx.owner, "everything")
	var records struct {
		Highlights []ExportHighlights `json:"highlights"`
	}
	if err := json.Unmarshal(bundleRecords(t, emptied), &records); err != nil {
		t.Fatal(err)
	}
	if len(records.Highlights) != 1 || records.Highlights[0].PersonId != 0 {
		t.Fatalf("exported highlights %+v, want only the show's set", records.Highlights)
	}

	restorer := fx.newUser(t, "restorer")
	full := fx.importArchive(t, restorer, emptied, importEverything)
	if got := full.section("highlights"); got != (ImportSection{Section: "highlights", Imported: 1}) {
		t.Errorf("highlights section %+v, want 1 imported", got)
	}

	if _, err := callProc(t, fx.owner, SetHighlights, SetHighlightsRequest{EventId: source.EventId, PersonId: ada.PersonId, Revision: ada.Revision + 1, ClipIds: clipIdsOf(ada.Clips)}); err != nil {
		t.Fatalf("SetHighlights(refill) error = %v", err)
	}
	refilled := fx.downloadArchive(t, fx.owner, "everything")
	restoredAda := fx.highlightsOf(t, restorer).People
	if len(restoredAda) != 1 {
		t.Fatalf("restored people %+v", restoredAda)
	}
	if _, err := callProc(t, restorer, SetHighlights, SetHighlightsRequest{EventId: fx.highlightsOf(t, restorer).EventId, PersonId: restoredAda[0].PersonId, Revision: restoredAda[0].Revision, ClipIds: []int{fx.highlightsOf(t, restorer).Clips[0].Id}}); err != nil {
		t.Fatalf("SetHighlights(restorer) error = %v", err)
	}
	if _, err := callProc(t, restorer, SetHighlights, SetHighlightsRequest{EventId: fx.highlightsOf(t, restorer).EventId, PersonId: restoredAda[0].PersonId, Revision: restoredAda[0].Revision + 1}); err != nil {
		t.Fatalf("SetHighlights(restorer clears) error = %v", err)
	}
	again := fx.importArchive(t, restorer, refilled, importEverything)
	if got := again.section("highlights"); got != (ImportSection{Section: "highlights", Imported: 1, Merged: 1}) {
		t.Errorf("reimport highlights section %+v, want Ada's emptied set imported and the show's merged", got)
	}
	after := fx.highlightsOf(t, restorer).People[0]
	if got := setTitles(after); !reflect.DeepEqual(got, setTitles(ada)) || after.Revision != restoredAda[0].Revision+3 {
		t.Errorf("Ada's restored highlights %v at revision %d, want %v at %d", got, after.Revision, setTitles(ada), restoredAda[0].Revision+3)
	}
}

func TestHighlightReferencesMissingFromTheArchiveAreDroppedAndCounted(t *testing.T) {
	fx := setupArchiveFixture(t)
	bundle := withRecords(t, fx.downloadArchive(t, fx.owner, "everything"), func(records map[string]any) {
		sets := records["highlights"].([]any)
		first := sets[0].(map[string]any)
		first["clipIds"] = append(first["clipIds"].([]any), 987_654)
		records["highlights"] = append(sets,
			map[string]any{"eventId": 987_654, "clipIds": first["clipIds"]},
			map[string]any{"eventId": first["eventId"], "personId": 987_654, "clipIds": first["clipIds"]},
		)
	})

	restorer := fx.newUser(t, "restorer")
	resp := fx.importArchive(t, restorer, bundle, importEverything)
	if got := resp.section("highlights"); got != (ImportSection{Section: "highlights", Imported: 2, Skipped: 2, ClipsDropped: 1}) {
		t.Errorf("highlights section %+v, want 2 imported, 2 skipped, 1 clip dropped", got)
	}
	restored := fx.highlightsOf(t, restorer)
	if got := setTitles(restored.Show); !reflect.DeepEqual(got, []string{"The big wave"}) {
		t.Errorf("restored show's highlights %v", got)
	}
}

func TestRecordsExportsCarryNoHighlights(t *testing.T) {
	fx := setupArchiveFixture(t)
	for name, data := range map[string][]byte{
		"records download":     fx.downloadArchive(t, fx.owner, "records"),
		"everything data.json": bundleRecords(t, fx.downloadArchive(t, fx.owner, "everything")),
	} {
		var records map[string]any
		if err := json.Unmarshal(data, &records); err != nil {
			t.Fatal(err)
		}
		_, has := records["highlights"]
		if want := name == "everything data.json"; has != want {
			t.Errorf("%s has highlights: %v, want %v", name, has, want)
		}
	}
}

func TestArchivesFromBeforeHighlightsImportWithNone(t *testing.T) {
	fx := setupArchiveFixture(t)
	bundle := withRecords(t, fx.downloadArchive(t, fx.owner, "everything"), func(records map[string]any) {
		delete(records, "highlights")
		for _, clip := range records["clips"].([]any) {
			delete(clip.(map[string]any), "id")
		}
	})

	restorer := fx.newUser(t, "restorer")
	resp := fx.importArchive(t, restorer, bundle, importEverything)
	if got := resp.section("highlights"); got != (ImportSection{Section: "highlights"}) {
		t.Errorf("highlights section %+v, want nothing", got)
	}
	if got := resp.section("clips"); got.Imported != 1 {
		t.Errorf("clips section %+v, want the clip imported", got)
	}
	if rows := readArchiveContents(t, fx.db, restorer.FamilyId)["highlight_sets"]; len(rows) != 0 {
		t.Errorf("restored highlights %v from an archive without any", rows)
	}
}

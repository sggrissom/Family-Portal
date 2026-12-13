package backend

import (
	"testing"

	"go.hasen.dev/vbolt"
)

func TestImportedActivitiesJoinTheOnesAFamilyHas(t *testing.T) {
	fx := setupArchiveFixture(t)
	records := fx.exportRecords(t, fx.owner)
	restorer := fx.newUser(t, "restorer")
	vbolt.WithWriteTx(fx.db, func(tx *vbolt.Tx) {
		existing := Activity{Id: vbolt.NextIntId(tx, ActivityBkt), FamilyId: restorer.FamilyId, Name: "swim club", Kind: ActivityKindSport}
		writeActivityTx(tx, &existing)
		vbolt.TxCommit(tx)
	})

	resp, err := fx.importRecords(t, restorer, ImportDataRequest{JsonData: records, ImportActivities: true})
	if err != nil {
		t.Fatal(err)
	}
	if resp.section("activities").Imported != 0 || resp.section("activities").Merged != 1 || resp.section("seasons").Imported != 1 {
		t.Errorf("imported %+v; want the season added to the family's own swim club", resp.Sections)
	}
	source := readArchiveContents(t, fx.db, fx.familyId)
	restored := readArchiveContents(t, fx.db, restorer.FamilyId)
	if len(restored["activities"]) != 1 || restored["activities"][0]["Name"] != "swim club" {
		t.Errorf("restored activities %v; want only the family's own", restored["activities"])
	}
	for _, bucket := range []string{"seasons", "activity_events", "activity_entries", "appearances", "activity_results"} {
		if len(restored[bucket]) != len(source[bucket]) {
			t.Errorf("restored %d %s; want %d", len(restored[bucket]), bucket, len(source[bucket]))
		}
	}
}

func TestEveryRoundOfABracketSurvivesReimport(t *testing.T) {
	fx := setupArchiveFixture(t)
	vbolt.WithWriteTx(fx.db, func(tx *vbolt.Tx) {
		heat := GetFamilyAppearances(tx, fx.familyId)[0]
		for _, round := range []struct{ name, opponent, outcome string }{
			{"Semifinal", "Lane 3", OutcomeWin}, {"Final", "Lane 5", OutcomeLoss},
		} {
			a := heat
			a.Id, a.Revision = vbolt.NextIntId(tx, AppearanceBkt), 0
			a.Round, a.Opponent, a.Outcome = round.name, round.opponent, round.outcome
			writeAppearanceTx(tx, &a)
		}
		vbolt.TxCommit(tx)
	})
	records := fx.exportRecords(t, fx.owner)
	restorer := fx.newUser(t, "restorer")
	req := ImportDataRequest{JsonData: records, ImportActivities: true}

	for range 2 {
		if _, err := fx.importRecords(t, restorer, req); err != nil {
			t.Fatal(err)
		}
	}
	want := readArchiveContents(t, fx.db, fx.familyId).without(perImportFields)["appearances"]
	got := readArchiveContents(t, fx.db, restorer.FamilyId).without(perImportFields)["appearances"]
	for _, d := range diffArchiveContents(archiveContents{"appearances": want}, archiveContents{"appearances": got}) {
		t.Errorf("after importing twice: %s", d)
	}
}

func TestPhotosRestoredOntoAnExistingPerformanceAdvanceItsRevision(t *testing.T) {
	fx := setupArchiveFixture(t)
	records := fx.downloadArchive(t, fx.owner, "records")
	everything := fx.downloadArchive(t, fx.owner, "everything")
	restorer := fx.newUser(t, "restorer")

	storedHeat := func() (appearance Appearance, photoIds []int) {
		vbolt.WithReadTx(fx.db, func(tx *vbolt.Tx) {
			appearances := GetFamilyAppearances(tx, restorer.FamilyId)
			if len(appearances) != 1 {
				t.Fatalf("restored %d performances; want the one heat", len(appearances))
			}
			appearance = appearances[0]
			photoIds = GetAppearancePhotoIds(tx, appearance.Id)
		})
		return
	}

	fx.importArchive(t, restorer, records, importEverything)
	before, photos := storedHeat()
	if len(photos) != 0 {
		t.Fatalf("a records import linked %d photos; want none", len(photos))
	}

	fx.importArchive(t, restorer, everything, importEverything)
	after, photos := storedHeat()
	if after.Id != before.Id || len(photos) != 2 {
		t.Fatalf("everything import: heat %d with %d photos; want heat %d with its photo and video", after.Id, len(photos), before.Id)
	}
	if after.Revision != before.Revision+1 {
		t.Errorf("revision = %d after the photos landed; want %d", after.Revision, before.Revision+1)
	}

	fx.importArchive(t, restorer, everything, importEverything)
	if again, _ := storedHeat(); again.Revision != after.Revision {
		t.Errorf("revision = %d after an import that changed nothing; want %d", again.Revision, after.Revision)
	}
}

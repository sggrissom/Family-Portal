package backend

import (
	"strings"
	"testing"

	"go.hasen.dev/vbolt"
)

func TestImportKeepsTheHouseholdsChoiceForPeopleItAlreadyHas(t *testing.T) {
	fx := setupArchiveFixture(t)
	records := fx.exportRecords(t, fx.owner)
	people := fx.listPeople(t, fx.owner)
	moveTo(t, fx.owner, fx.familyId, false, people["Ben"].Id)
	moveTo(t, fx.owner, fx.familyId, true, people["Ada"].Id)

	resp, err := fx.importRecords(t, fx.owner, ImportDataRequest{JsonData: records})
	if err != nil {
		t.Fatal(err)
	}
	if got := resp.section("people"); got.Imported != 0 || got.Merged != 3 {
		t.Fatalf("people section = %+v, want all 3 matched", got)
	}
	if got := listedExtended(t, fx.owner); got["Ben"] || !got["Ada"] {
		t.Errorf("extended after the import = %v, want only Ada", got)
	}
}

func TestArchiveWithoutTheChoiceImportsEveryoneAsImmediate(t *testing.T) {
	fx := setupArchiveFixture(t)
	records := fx.exportRecords(t, fx.owner)
	older := strings.Replace(records, `"Extended": true`, `"Unknown": true`, 1)
	if older == records {
		t.Fatal("the archive does not carry Ben as extended")
	}
	restorer := fx.newUser(t, "restorer")
	if _, err := fx.importRecords(t, restorer, ImportDataRequest{JsonData: older}); err != nil {
		t.Fatal(err)
	}
	got := listedExtended(t, restorer)
	if len(got) != 3 {
		t.Fatalf("restored %v, want 3 people", got)
	}
	for name, extended := range got {
		if extended {
			t.Errorf("%s imported as extended", name)
		}
	}
}

func TestLinkedPeopleStayOutOfTheArchive(t *testing.T) {
	fx := setupArchiveFixture(t)
	relative := fx.newUser(t, "relative")
	var linked Person
	vbolt.WithWriteTx(fx.db, func(tx *vbolt.Tx) {
		var err error
		linked, err = AddPersonTx(tx, AddPersonRequest{Name: "Cousin Cleo", Gender: int(Female), Birthdate: "2019-02-03"}, relative.FamilyId)
		if err != nil {
			t.Fatal(err)
		}
		EnsurePersonFamilyTx(tx, linked.Id, fx.familyId)
		vbolt.TxCommit(tx)
	})
	moveTo(t, fx.owner, fx.familyId, true, linked.Id)
	if !listedExtended(t, fx.owner)["Cousin Cleo"] {
		t.Fatal("the household does not see the linked person as extended")
	}

	if records := fx.exportRecords(t, fx.owner); strings.Contains(records, "Cleo") {
		t.Error("the archive names a linked person")
	}
	home := downloadRecords(t, fx.db, relative).People
	if len(home) != 1 || home[0].Name != "Cousin Cleo" || home[0].Extended {
		t.Errorf("home family's archive has %+v, want Cousin Cleo as immediate", home)
	}
}

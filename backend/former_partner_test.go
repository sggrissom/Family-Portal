package backend

import (
	"encoding/json"
	"testing"

	"go.hasen.dev/vbeam"
	"go.hasen.dev/vbolt"
)

func relationProc[Req any, Resp any](t *testing.T, fx relationFixture, proc func(*vbeam.Context, Req) (Resp, error), req Req) (resp Resp) {
	t.Helper()
	jwtKey = []byte("relation-test-secret-key-at-least-32")
	token := testAuthToken(t, fx.user)
	var err error
	vbolt.WithWriteTx(fx.db, func(tx *vbolt.Tx) {
		resp, err = proc(&vbeam.Context{Tx: tx, Token: token}, req)
	})
	if err != nil {
		t.Fatalf("proc error = %v", err)
	}
	return resp
}

func (fx relationFixture) state(t *testing.T, person Person, stated StatedRelation, anchor Person) GetPersonRelationsResponse {
	t.Helper()
	resp := relationProc(t, fx, AddRelation, AddRelationRequest{PersonId: person.Id, AnchorId: anchor.Id, Stated: stated})
	if !resp.Success {
		t.Fatalf("AddRelation: %s", resp.Error)
	}
	return resp.Relations
}

func (fx relationFixture) add(t *testing.T, name string, gender GenderType, stated StatedRelation, anchor Person, children ...int) Person {
	t.Helper()
	return relationProc(t, fx, AddPerson, AddPersonRequest{
		Name: name, Gender: int(gender), Birthdate: "1985-01-01",
		Stated: stated, AnchorId: anchor.Id, ChildIds: children,
	}).Person
}

func (fx relationFixture) labelsFor(t *testing.T, subject Person) map[int]string {
	t.Helper()
	labels := map[int]string{}
	for _, entry := range relationProc(t, fx, GetRelationLabels, GetRelationLabelsRequest{SubjectId: subject.Id}).Labels {
		labels[entry.PersonId] = entry.Label
	}
	return labels
}

func (fx relationFixture) edgesBetween(t *testing.T, a, b Person) (kinds []RelationKind) {
	t.Helper()
	for _, row := range relationProc(t, fx, ListPeople, Empty{}).Relations {
		if (row.FromId == a.Id && row.ToId == b.Id) || (row.FromId == b.Id && row.ToId == a.Id) {
			kinds = append(kinds, row.Kind)
		}
	}
	return
}

func wantOnlyEdge(t *testing.T, got []RelationKind, want RelationKind) {
	t.Helper()
	if len(got) != 1 || got[0] != want {
		t.Errorf("edges between the pair = %v, want only %v", got, want)
	}
}

func TestAPartnerCanBecomeAFormerPartnerAndBack(t *testing.T) {
	fx, cleanup := setupRelationFixture(t)
	defer cleanup()

	label := func(relations GetPersonRelationsResponse, other Person) (labels []string) {
		for _, row := range relations.Relations {
			if row.PersonId == other.Id {
				labels = append(labels, row.Label)
			}
		}
		return
	}

	for _, step := range []struct {
		person, anchor Person
		stated         StatedRelation
		kind           RelationKind
		label          string
	}{
		{fx.me, fx.partner, StatedFormerPartner, RelationFormerPartner, "former husband"},
		{fx.partner, fx.me, StatedFormerPartner, RelationFormerPartner, "former wife"},
		{fx.partner, fx.me, StatedPartner, RelationPartner, "wife"},
		{fx.partner, fx.me, StatedFormerPartner, RelationFormerPartner, "former wife"},
		{fx.me, fx.partner, StatedPartner, RelationPartner, "husband"},
	} {
		got := label(fx.state(t, step.person, step.stated, step.anchor), step.anchor)
		if len(got) != 1 || got[0] != step.label {
			t.Errorf("%s's relation to %s reads %q, want only %q", step.person.Name, step.anchor.Name, got, step.label)
		}
		wantOnlyEdge(t, fx.edgesBetween(t, fx.me, fx.partner), step.kind)
	}
}

func TestAddingAFormerPartnerAsAChildsOtherParent(t *testing.T) {
	fx, cleanup := setupRelationFixture(t)
	defer cleanup()

	for _, want := range []struct {
		gender GenderType
		label  string
	}{{Male, "former husband"}, {Female, "former wife"}, {Unknown, "former partner"}} {
		ex := fx.add(t, "Ex "+want.label, want.gender, StatedFormerPartner, fx.me, fx.kid.Id)
		if ex.Relationship != want.label {
			t.Errorf("added person's relationship = %q, want %q", ex.Relationship, want.label)
		}
		wantOnlyEdge(t, fx.edgesBetween(t, ex, fx.kid), RelationParent)
	}
}

func TestFormerPartnersBringNoStepOrInLawLabels(t *testing.T) {
	fx, cleanup := setupRelationFixture(t)
	defer cleanup()

	dana := fx.add(t, "Dana", Female, StatedPartner, fx.sister, fx.niece.Id)
	danasMother := fx.add(t, "Dee", Female, StatedParent, dana)
	danasBrother := fx.add(t, "Dov", Male, StatedSibling, dana)
	danasSon := fx.add(t, "Dan", Male, StatedChild, dana)

	married := []struct {
		subject, target Person
		label           string
	}{
		{fx.me, dana, "sister-in-law"},
		{dana, fx.me, "sister-in-law"},
		{fx.sister, danasMother, "mother-in-law"},
		{danasMother, fx.sister, "daughter-in-law"},
		{fx.sister, danasBrother, "brother-in-law"},
		{fx.sister, danasSon, "stepson"},
		{danasSon, fx.sister, "stepmother"},
	}
	for _, c := range married {
		if got := fx.labelsFor(t, c.subject)[c.target.Id]; got != c.label {
			t.Errorf("while married, %s is %s's %q, want %q", c.target.Name, c.subject.Name, got, c.label)
		}
	}

	fx.state(t, dana, StatedFormerPartner, fx.sister)

	for _, c := range married {
		if got := fx.labelsFor(t, c.subject)[c.target.Id]; got != "" {
			t.Errorf("after the divorce, %s is still %s's %q", c.target.Name, c.subject.Name, got)
		}
	}
	labels := fx.labelsFor(t, fx.niece)
	if labels[dana.Id] != "mother" || labels[fx.sister.Id] != "mother" {
		t.Errorf("Ada's parents read %q and %q, want both to be mothers", labels[dana.Id], labels[fx.sister.Id])
	}
	if labels[danasMother.Id] != "grandmother" || labels[danasSon.Id] != "brother" {
		t.Errorf("Ada lost relatives through a parent: %v", labels)
	}
}

func TestStepsiblingsEndWithTheMarriage(t *testing.T) {
	fx, cleanup := setupRelationFixture(t)
	defer cleanup()

	samsSon := fx.add(t, "Sid", Male, StatedChild, fx.partner)
	if got := fx.labelsFor(t, fx.kid)[samsSon.Id]; got != "stepbrother" {
		t.Fatalf("while married, Sid is Mia's %q, want stepbrother", got)
	}
	fx.state(t, fx.partner, StatedFormerPartner, fx.me)
	labels := fx.labelsFor(t, fx.kid)
	if labels[samsSon.Id] != "" || labels[fx.partner.Id] != "" {
		t.Errorf("after the divorce Mia still has %q and %q through Sam", labels[samsSon.Id], labels[fx.partner.Id])
	}
}

func TestMergingPeopleKeepsFormerPartners(t *testing.T) {
	for _, c := range []struct {
		name     string
		survivor StatedRelation
		merged   StatedRelation
		want     RelationKind
	}{
		{"only the merged person has one", StatedNone, StatedFormerPartner, RelationFormerPartner},
		{"the survivor's former partner is the other's partner", StatedFormerPartner, StatedPartner, RelationFormerPartner},
		{"the survivor's partner is the other's former partner", StatedPartner, StatedFormerPartner, RelationPartner},
	} {
		t.Run(c.name, func(t *testing.T) {
			fx, cleanup := setupRelationFixture(t)
			defer cleanup()
			survivor := fx.add(t, "Kim", Unknown, c.survivor, fx.sister)
			duplicate := fx.add(t, "Kim (dup)", Unknown, c.merged, fx.sister)

			resp := relationProc(t, fx, MergePeople, MergePeopleRequest{
				SourcePersonId: duplicate.Id, TargetPersonId: survivor.Id,
			})
			if !resp.Success {
				t.Fatalf("MergePeople = %+v", resp)
			}
			wantOnlyEdge(t, fx.edgesBetween(t, survivor, fx.sister), c.want)
		})
	}
}

func TestArchiveCarriesFormerPartners(t *testing.T) {
	fx := setupArchiveFixture(t)
	people := fx.listPeople(t, fx.owner)
	ada, ben := people["Ada"], people["Ben"]
	fx.stateAs(t, fx.owner, ben, StatedFormerPartner, ada)

	formerPartners := func(user User) (n int) {
		fx.call(t, user, func(ctx *vbeam.Context) {
			resp, err := ListPeople(ctx, Empty{})
			if err != nil {
				t.Fatal(err)
			}
			for _, row := range resp.Relations {
				if row.Kind == RelationFormerPartner {
					n++
				}
			}
		})
		return
	}

	records := fx.exportRecords(t, fx.owner)
	restorer := fx.newUser(t, "restorer")
	for range 2 {
		if _, err := fx.importRecords(t, restorer, ImportDataRequest{JsonData: records}); err != nil {
			t.Fatal(err)
		}
		if n := formerPartners(restorer); n != 1 {
			t.Errorf("restored family has %d former partners, want 1", n)
		}
	}
}

func TestImportLeavesAPairAsTheFamilyHasIt(t *testing.T) {
	fx := setupArchiveFixture(t)
	people := fx.listPeople(t, fx.owner)
	ada, ben := people["Ada"], people["Ben"]

	fx.stateAs(t, fx.owner, ben, StatedPartner, ada)
	before := fx.exportRecords(t, fx.owner)
	fx.stateAs(t, fx.owner, ben, StatedFormerPartner, ada)

	resp, err := fx.importRecords(t, fx.owner, ImportDataRequest{JsonData: before})
	if err != nil {
		t.Fatal(err)
	}
	if got := resp.section("relations"); got.Imported != 0 || got.Merged != 2 {
		t.Errorf("relations = %+v, want both already there", got)
	}
	var after archiveRecords
	if err := json.Unmarshal([]byte(fx.exportRecords(t, fx.owner)), &after); err != nil {
		t.Fatal(err)
	}
	for _, relation := range after.Relations {
		if relation.Kind == "partner" {
			t.Error("importing an older archive made former partners partners again")
		}
	}
}

func (fx *archiveFixture) stateAs(t *testing.T, user User, person Person, stated StatedRelation, anchor Person) {
	t.Helper()
	resp, err := callProc(t, user, AddRelation, AddRelationRequest{PersonId: person.Id, AnchorId: anchor.Id, Stated: stated})
	if err != nil || !resp.Success {
		t.Fatalf("AddRelation = %+v, %v", resp, err)
	}
}

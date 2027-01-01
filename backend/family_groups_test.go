package backend

import (
	"encoding/json"
	"fmt"
	"reflect"
	"slices"
	"testing"
	"time"

	"go.hasen.dev/vbolt"
	"go.hasen.dev/vpack"
)

func TestPeopleAreImmediateUntilAnAdminMovesThem(t *testing.T) {
	fx, cleanup := setupPersonFamilyFixture(t)
	defer cleanup()

	if got := listedExtended(t, fx.both); got["Dana"] {
		t.Fatal("a person nobody has moved is extended")
	}
	moveTo(t, fx.both, fx.famA, true, fx.shared.Id)
	if got := listedExtended(t, fx.both); !got["Dana"] {
		t.Error("Dana is still immediate after moving to extended")
	}
	moveTo(t, fx.both, fx.famA, false, fx.shared.Id)
	if got := listedExtended(t, fx.both); got["Dana"] {
		t.Error("Dana is still extended after moving back")
	}
}

func TestOnlyAHouseholdsAdminsChangeItsChoice(t *testing.T) {
	fx, cleanup := setupPersonFamilyFixture(t)
	defer cleanup()

	var contributor, viewer, outsider User
	var onlyInA Person
	vbolt.WithWriteTx(fx.db, func(tx *vbolt.Tx) {
		contributor = AddUserTx(tx, CreateAccountRequest{Name: "Nanny", Email: "fg-nanny@example.com"}, nil)
		viewer = AddUserTx(tx, CreateAccountRequest{Name: "Sitter", Email: "fg-sitter@example.com"}, nil)
		outsider = AddUserTx(tx, CreateAccountRequest{Name: "Out", Email: "fg-out@example.com"}, nil)
		EnsureMembershipTx(tx, contributor.Id, fx.famA, AccessContribute)
		EnsureMembershipTx(tx, viewer.Id, fx.famA, AccessView)
		var err error
		if onlyInA, err = AddPersonTx(tx, AddPersonRequest{Name: "Theo", Birthdate: "2015-01-01"}, fx.famA); err != nil {
			t.Fatal(err)
		}
		vbolt.TxCommit(tx)
	})

	// soloB is an admin of family B, which Dana is shared into from family A.
	for name, user := range map[string]User{
		"contributor": contributor, "viewer": viewer, "outsider": outsider, "linked household": fx.soloB,
	} {
		_, err := callProc(t, user, SetPeopleExtended, SetPeopleExtendedRequest{
			FamilyId: fx.famA, PersonIds: []int{fx.shared.Id}, Extended: true,
		})
		if err != ErrFamilyAccessDenied {
			t.Errorf("%s moving family A's person: err = %v, want access denied", name, err)
		}
	}

	_, err := callProc(t, fx.both, SetPeopleExtended, SetPeopleExtendedRequest{
		FamilyId: fx.famB, PersonIds: []int{fx.shared.Id, onlyInA.Id}, Extended: true,
	})
	if err != ErrPersonNotOnRoster {
		t.Errorf("moving someone off the roster: err = %v, want ErrPersonNotOnRoster", err)
	}

	for _, user := range []User{fx.both, fx.soloB} {
		for name, extended := range listedExtended(t, user) {
			if extended {
				t.Errorf("%s was moved by a refused call", name)
			}
		}
	}
}

func TestAnAdultDaughterCanBeInADifferentGroupInEachHousehold(t *testing.T) {
	fx, cleanup := setupPersonFamilyFixture(t)
	defer cleanup()

	moveTo(t, fx.both, fx.famB, true, fx.shared.Id)

	want := []HouseholdPeople{
		{FamilyId: fx.famA, Name: familyName(t, fx.famA), PersonIds: []int{fx.shared.Id}, ExtendedIds: []int{}},
		{FamilyId: fx.famB, Name: familyName(t, fx.famB), PersonIds: []int{fx.shared.Id}, ExtendedIds: []int{fx.shared.Id}},
	}
	if got := households(t, fx.both); !reflect.DeepEqual(got, want) {
		t.Errorf("households = %+v, want %+v", got, want)
	}
	if listedExtended(t, fx.both)["Dana"] {
		t.Error("Dana is extended for someone whose primary household has her as immediate")
	}
	if !listedExtended(t, fx.soloB)["Dana"] {
		t.Error("Dana is immediate for the household that moved her to extended")
	}

	moved := moveTo(t, fx.both, fx.famA, true, fx.shared.Id)
	if !reflect.DeepEqual(moved.Household.ExtendedIds, []int{fx.shared.Id}) {
		t.Errorf("response household = %+v, want Dana extended", moved.Household)
	}
	moveTo(t, fx.both, fx.famB, false, fx.shared.Id)
	if !listedExtended(t, fx.both)["Dana"] {
		t.Error("another household's choice overrode the primary household's")
	}
}

func TestPeopleOffThePrimaryRosterAreImmediateIfAnyHouseholdSaysSo(t *testing.T) {
	fx, cleanup := setupPersonFamilyFixture(t)
	defer cleanup()

	// The helper's own household is empty; they help in A and B.
	var helper User
	vbolt.WithWriteTx(fx.db, func(tx *vbolt.Tx) {
		helper = AddUserTx(tx, CreateAccountRequest{Name: "Helper", Email: "fg-helper@example.com"}, nil)
		EnsureMembershipTx(tx, helper.Id, fx.famA, AccessView)
		EnsureMembershipTx(tx, helper.Id, fx.famB, AccessView)
		vbolt.TxCommit(tx)
	})

	for _, c := range []struct{ inA, inB, want bool }{
		{false, false, false},
		{true, false, false},
		{false, true, false},
		{true, true, true},
	} {
		moveTo(t, fx.both, fx.famA, c.inA, fx.shared.Id)
		moveTo(t, fx.both, fx.famB, c.inB, fx.shared.Id)
		if got := listedExtended(t, helper)["Dana"]; got != c.want {
			t.Errorf("extended in A %v, in B %v: helper sees extended = %v, want %v", c.inA, c.inB, got, c.want)
		}
	}
}

func TestTheChoiceSurvivesRelationshipEditsAndReSharing(t *testing.T) {
	fx, cleanup := setupPersonFamilyFixture(t)
	defer cleanup()

	moveTo(t, fx.soloB, fx.famB, true, fx.shared.Id)
	vbolt.WithWriteTx(fx.db, func(tx *vbolt.Tx) {
		SetPersonFamilyRelationshipTx(tx, fx.shared.Id, fx.famB, "Daughter")
		EnsurePersonFamilyTx(tx, fx.shared.Id, fx.famB)
		BackfillPersonFamilies(tx)
		vbolt.TxCommit(tx)
	})
	if !listedExtended(t, fx.soloB)["Dana"] {
		t.Error("editing the relationship or ensuring the row reset the choice")
	}
}

func TestRosterRowsFromBeforeTheChoiceReadAsImmediate(t *testing.T) {
	added := time.Date(2026, 3, 4, 5, 6, 7, 0, time.UTC)
	old := PersonFamily{Id: 3, PersonId: 8, FamilyId: 2, Relationship: "Aunt", AddedAt: added}
	packV1 := func(self *PersonFamily, buf *vpack.Buffer) {
		vpack.Version(1, buf)
		vpack.Int(&self.Id, buf)
		vpack.Int(&self.PersonId, buf)
		vpack.Int(&self.FamilyId, buf)
		retiredRole := 1
		vpack.IntEnum(&retiredRole, buf)
		vpack.String(&self.Relationship, buf)
		vpack.Time(&self.AddedAt, buf)
	}

	got := vpack.FromBytes(vpack.ToBytes(&old, packV1), PackPersonFamily)
	if got == nil || got.Extended || got.Id != 3 || got.PersonId != 8 || got.FamilyId != 2 ||
		got.Relationship != "Aunt" || !got.AddedAt.Equal(added) {
		t.Fatalf("version 1 row decoded as %+v", got)
	}

	got.Extended = true
	again := vpack.FromBytes(vpack.ToBytes(got, PackPersonFamily), PackPersonFamily)
	if again == nil || !again.Extended || again.Relationship != "Aunt" {
		t.Errorf("round trip = %+v", again)
	}
}

func TestMovingPeopleChangesNothingElse(t *testing.T) {
	fx, cleanup := setupPersonFamilyFixture(t)
	defer cleanup()

	vbolt.WithWriteTx(fx.db, func(tx *vbolt.Tx) {
		child, err := AddPersonTx(tx, AddPersonRequest{Name: "Theo", Birthdate: "2015-01-01"}, fx.famA)
		if err != nil {
			t.Fatal(err)
		}
		if err := applyStatedRelationTx(tx, fx.both, child.Id, StatedChild, []int{fx.shared.Id}); err != nil {
			t.Fatal(err)
		}
		if _, err := AddMilestoneTx(tx, AddMilestoneRequest{
			PersonId: fx.shared.Id, Description: "Graduated", Category: "achievement", RecordTime: onToday(),
		}, fx.famA); err != nil {
			t.Fatal(err)
		}
		vbolt.TxCommit(tx)
	})

	type seen struct {
		Person    GetPersonResponse
		Relations []Relation
		CanWrite  bool
		Names     []string
	}
	look := func(user User) (s seen) {
		var err error
		if s.Person, err = callProc(t, user, GetPerson, GetPersonRequest{Id: fx.shared.Id}); err != nil {
			t.Fatal(err)
		}
		s.Person.Person.Extended = false
		people, err := callProc(t, user, ListPeople, Empty{})
		if err != nil {
			t.Fatal(err)
		}
		s.Relations = people.Relations
		for _, person := range people.People {
			s.Names = append(s.Names, person.Name)
		}
		vbolt.WithReadTx(fx.db, func(tx *vbolt.Tx) {
			s.CanWrite = CanAccessPerson(tx, user, GetPersonById(tx, fx.shared.Id), ScopePeople, AccessContribute)
		})
		return
	}

	before := look(fx.both)
	if len(before.Person.Milestones) != 1 || len(before.Relations) != 1 || !before.CanWrite {
		t.Fatalf("fixture is missing records: %+v", before)
	}
	moveTo(t, fx.both, fx.famA, true, fx.shared.Id)
	if after := look(fx.both); !reflect.DeepEqual(after, before) {
		t.Errorf("after moving = %+v, want %+v", after, before)
	}

	_, err := callProc(t, fx.soloB, UpdatePerson, UpdatePersonRequest{
		Id: fx.shared.Id, Name: "Renamed", Birthdate: "1990-04-20",
	})
	if err == nil {
		t.Error("a linked household that has Dana as immediate could edit her profile")
	}
}

func TestMovingAHundredPeopleAtOnce(t *testing.T) {
	fx, cleanup := setupPersonFamilyFixture(t)
	defer cleanup()

	var ids []int
	vbolt.WithWriteTx(fx.db, func(tx *vbolt.Tx) {
		for i := range 100 {
			person, err := AddPersonTx(tx, AddPersonRequest{
				Name: fmt.Sprintf("Relative %d", i), Birthdate: "1950-01-01",
			}, fx.famA)
			if err != nil {
				t.Fatal(err)
			}
			ids = append(ids, person.Id)
		}
		vbolt.TxCommit(tx)
	})

	resp := moveTo(t, fx.both, fx.famA, true, ids...)
	if len(resp.Household.PersonIds) != 101 || len(resp.Household.ExtendedIds) != 100 {
		t.Errorf("household has %d people, %d extended; want 101 and 100",
			len(resp.Household.PersonIds), len(resp.Household.ExtendedIds))
	}
	listed := listedExtended(t, fx.both)
	if len(listed) != 101 || listed["Dana"] || !listed["Relative 0"] || !listed["Relative 99"] {
		t.Errorf("roster after the move = %v", listed)
	}
}

func TestAProfileSaysWhichGroupItsPersonIsIn(t *testing.T) {
	fx, cleanup := setupPersonFamilyFixture(t)
	defer cleanup()

	moveTo(t, fx.both, fx.famA, true, fx.shared.Id)
	got, err := callProc(t, fx.both, GetPerson, GetPersonRequest{Id: fx.shared.Id})
	if err != nil || !got.Person.Extended {
		t.Errorf("GetPerson extended = %v, err = %v; want true", got.Person.Extended, err)
	}
	saved, err := callProc(t, fx.both, UpdatePerson, UpdatePersonRequest{
		Id: fx.shared.Id, Name: "Dana", Gender: 1, Birthdate: "1990-04-20",
	})
	if err != nil || !saved.Person.Extended {
		t.Errorf("UpdatePerson extended = %v, err = %v; want true", saved.Person.Extended, err)
	}
}

func TestAContributorChoosesTheGroupOnlyWhileAdding(t *testing.T) {
	fx, cleanup := setupPersonFamilyFixture(t)
	defer cleanup()

	var contributor, viewer User
	vbolt.WithWriteTx(fx.db, func(tx *vbolt.Tx) {
		contributor = AddUserTx(tx, CreateAccountRequest{Name: "Nanny", Email: "fg-adder@example.com"}, nil)
		viewer = AddUserTx(tx, CreateAccountRequest{Name: "Sitter", Email: "fg-watcher@example.com"}, nil)
		EnsureMembershipTx(tx, contributor.Id, fx.famA, AccessContribute)
		EnsureMembershipTx(tx, viewer.Id, fx.famA, AccessView)
		vbolt.TxCommit(tx)
	})
	add := func(name string, extended bool, stated StatedRelation) Person {
		t.Helper()
		resp, err := callProc(t, contributor, AddPerson, AddPersonRequest{
			Name: name, Birthdate: "1975-05-05", FamilyId: fx.famA,
			Extended: extended, Stated: stated, AnchorId: fx.shared.Id,
		})
		if err != nil {
			t.Fatalf("adding %s: %v", name, err)
		}
		return resp.Person
	}

	aunt := add("June", true, StatedNone)
	child := add("Bea", true, StatedChild)
	sibling := add("Ray", false, StatedSibling)
	for _, c := range []struct {
		person Person
		want   bool
	}{{aunt, true}, {child, true}, {sibling, false}} {
		if c.person.Extended != c.want {
			t.Errorf("AddPerson answered extended = %v for %s, want %v", c.person.Extended, c.person.Name, c.want)
		}
	}
	listed := listedExtended(t, fx.both)
	want := map[string]bool{"Dana": false, "June": true, "Bea": true, "Ray": false}
	if !reflect.DeepEqual(listed, want) {
		t.Errorf("household sees %v, want %v", listed, want)
	}

	if _, err := callProc(t, contributor, SetPeopleExtended, SetPeopleExtendedRequest{
		FamilyId: fx.famA, PersonIds: []int{aunt.Id}, Extended: false,
	}); err != ErrFamilyAccessDenied {
		t.Errorf("contributor moving the person they added: err = %v, want access denied", err)
	}
	if _, err := callProc(t, viewer, AddPerson, AddPersonRequest{
		Name: "Nobody", Birthdate: "1975-05-05", FamilyId: fx.famA, Extended: true,
	}); err != ErrFamilyAccessDenied {
		t.Errorf("viewer adding a person: err = %v, want access denied", err)
	}
}

func TestAddingWithoutTheChoiceMakesAnImmediatePerson(t *testing.T) {
	fx, cleanup := setupPersonFamilyFixture(t)
	defer cleanup()

	var req AddPersonRequest
	body := `{"name":"Theo","gender":0,"birthdate":"2015-01-01","isPregnancy":false}`
	if err := json.Unmarshal([]byte(body), &req); err != nil {
		t.Fatal(err)
	}
	resp, err := callProc(t, fx.both, AddPerson, req)
	if err != nil {
		t.Fatal(err)
	}
	if resp.Person.Extended || listedExtended(t, fx.both)["Theo"] {
		t.Error("a request without the choice made an extended person")
	}
}

func households(t *testing.T, user User) []HouseholdPeople {
	t.Helper()
	resp, err := callProc(t, user, ListHouseholdPeople, Empty{})
	if err != nil {
		t.Fatalf("ListHouseholdPeople: %v", err)
	}
	return resp.Households
}

func familyName(t *testing.T, familyId int) (name string) {
	t.Helper()
	vbolt.WithReadTx(appDb, func(tx *vbolt.Tx) { name = GetFamily(tx, familyId).Name })
	return
}

func moveTo(t *testing.T, user User, familyId int, extended bool, personIds ...int) SetPeopleExtendedResponse {
	t.Helper()
	resp, err := callProc(t, user, SetPeopleExtended, SetPeopleExtendedRequest{
		FamilyId: familyId, PersonIds: personIds, Extended: extended,
	})
	if err != nil {
		t.Fatalf("SetPeopleExtended: %v", err)
	}
	return resp
}

func listedExtended(t *testing.T, user User) map[string]bool {
	t.Helper()
	resp, err := callProc(t, user, ListPeople, Empty{})
	if err != nil {
		t.Fatalf("ListPeople: %v", err)
	}
	extended := map[string]bool{}
	for _, person := range resp.People {
		extended[person.Name] = person.Extended
	}
	return extended
}

func TestTaggingChoicesSayWhoIsExtended(t *testing.T) {
	fx := setupResultsFixture(t)
	video := fx.addReadyVideo(t, "party.mov", 60_000)
	photo := fx.addPhoto(t, fx.familyId, "party.jpg")
	if _, err := callAs(t, fx, SetPeopleExtended, SetPeopleExtendedRequest{
		FamilyId: fx.familyId, PersonIds: []int{fx.carol.Id}, Extended: true,
	}); err != nil {
		t.Fatalf("SetPeopleExtended() error = %v", err)
	}

	clips, err := callAs(t, fx, ListVideoClips, ListVideoClipsRequest{VideoId: video.Id})
	if err != nil {
		t.Fatalf("ListVideoClips() error = %v", err)
	}
	faces, err := callAs(t, fx, GetPhotoFaces, GetPhotoFacesRequest{PhotoId: photo.Id})
	if err != nil {
		t.Fatalf("GetPhotoFaces() error = %v", err)
	}
	review, err := callAs(t, fx, GetFaceReview, GetFaceReviewRequest{})
	if err != nil {
		t.Fatalf("GetFaceReview() error = %v", err)
	}

	choices := map[string]map[int]bool{"clip": {}, "photo faces": {}, "face review": {}}
	for _, p := range clips.People {
		choices["clip"][p.Id] = p.Extended
	}
	for _, p := range faces.People {
		choices["photo faces"][p.Id] = p.Extended
	}
	for _, p := range review.Families[0].People {
		choices["face review"][p.Id] = p.Extended
	}
	for where, extended := range choices {
		if carol, listed := extended[fx.carol.Id]; !listed || !carol {
			t.Errorf("%s choices: carol listed %v extended %v, want both", where, listed, carol)
		}
		if alice, listed := extended[fx.alice.Id]; !listed || alice {
			t.Errorf("%s choices: alice listed %v extended %v, want listed and immediate", where, listed, alice)
		}
	}
}

func TestMergeKeepsTheSurvivorsGroup(t *testing.T) {
	for _, c := range []struct {
		name                          string
		survivorExtended, dupExtended bool
	}{
		{"immediate survivor, extended duplicate", false, true},
		{"extended survivor, immediate duplicate", true, false},
	} {
		t.Run(c.name, func(t *testing.T) {
			fx, cleanup := setupPersonFamilyFixture(t)
			defer cleanup()
			duplicate := addDuplicate(t, fx, fx.famB)
			for _, familyId := range []int{fx.famA, fx.famB} {
				moveTo(t, fx.both, familyId, c.survivorExtended, fx.shared.Id)
				moveTo(t, fx.both, familyId, c.dupExtended, duplicate.Id)
			}

			if got := mergeInto(t, fx, duplicate, fx.shared).Extended; got != c.survivorExtended {
				t.Errorf("returned survivor extended = %v, want %v", got, c.survivorExtended)
			}

			for familyId, extended := range householdGroups(t, fx.both, fx.shared.Id) {
				if extended != c.survivorExtended {
					t.Errorf("household %d has the survivor extended = %v, want %v", familyId, extended, c.survivorExtended)
				}
			}
		})
	}
}

func TestMergeTakesTheDuplicatesGroupWhereTheSurvivorWasMissing(t *testing.T) {
	for _, extended := range []bool{true, false} {
		fx, cleanup := setupPersonFamilyFixture(t)
		duplicate := addDuplicate(t, fx, fx.famB)
		vbolt.WithWriteTx(fx.db, func(tx *vbolt.Tx) {
			if err := RemovePersonFromFamilyTx(tx, fx.shared.Id, fx.famB); err != nil {
				t.Fatal(err)
			}
			vbolt.TxCommit(tx)
		})
		moveTo(t, fx.both, fx.famA, !extended, fx.shared.Id)
		moveTo(t, fx.both, fx.famA, extended, duplicate.Id)
		moveTo(t, fx.both, fx.famB, extended, duplicate.Id)

		mergeInto(t, fx, duplicate, fx.shared)

		want := map[int]bool{fx.famA: !extended, fx.famB: extended}
		if got := householdGroups(t, fx.both, fx.shared.Id); !reflect.DeepEqual(got, want) {
			t.Errorf("survivor extended by household = %v, want %v", got, want)
		}
		cleanup()
	}
}

func addDuplicate(t *testing.T, fx personFamilyFixture, alsoOn int) (duplicate Person) {
	t.Helper()
	vbolt.WithWriteTx(fx.db, func(tx *vbolt.Tx) {
		var err error
		duplicate, err = AddPersonTx(tx, AddPersonRequest{Name: "Dana (dup)", Gender: 1, Birthdate: "1990-04-20"}, fx.famA)
		if err != nil {
			t.Fatal(err)
		}
		EnsurePersonFamilyTx(tx, duplicate.Id, alsoOn)
		vbolt.TxCommit(tx)
	})
	return
}

func mergeInto(t *testing.T, fx personFamilyFixture, duplicate, survivor Person) Person {
	t.Helper()
	resp, err := callMergePeople(t, fx.db, fx.both, MergePeopleRequest{
		SourcePersonId: duplicate.Id, TargetPersonId: survivor.Id,
	})
	if err != nil {
		t.Fatalf("MergePeople: %v", err)
	}
	return resp.TargetPerson
}

// householdGroups is whether each of the user's households has the person as
// extended, leaving out households without them.
func householdGroups(t *testing.T, user User, personId int) map[int]bool {
	t.Helper()
	groups := map[int]bool{}
	for _, household := range households(t, user) {
		if slices.Contains(household.PersonIds, personId) {
			groups[household.FamilyId] = slices.Contains(household.ExtendedIds, personId)
		}
	}
	return groups
}

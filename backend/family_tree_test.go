package backend

import (
	"encoding/json"
	"fmt"
	"strings"
	"testing"

	"go.hasen.dev/vbeam"
	"go.hasen.dev/vbolt"
)

// June's household shares June and her daughter Mia with the household of her
// sister Opal, which shares only Opal's son Theo back. Opal is what connects
// Theo to June and Mia.
func TestCousinSharedWithoutTheConnectingAunt(t *testing.T) {
	fx, cleanup := setupFamilyLinkFixture(t)
	defer cleanup()
	previousDb := appDb
	appDb = fx.db
	defer func() { appDb = previousDb }()

	var june, mia, opal, theo Person
	vbolt.WithWriteTx(fx.db, func(tx *vbolt.Tx) {
		add := func(name string, gender GenderType, birthdate string, familyId int) Person {
			person, err := AddPersonTx(tx, AddPersonRequest{
				Name: name, Gender: int(gender), Birthdate: birthdate,
			}, familyId)
			if err != nil {
				t.Fatal(err)
			}
			return person
		}
		june = add("June", Female, "1986-02-02", fx.famA)
		mia = add("Mia", Female, "2016-04-11", fx.famA)
		opal = add("Opal Zephyrine", Female, "1988-07-07", fx.famB)
		theo = add("Theo", Male, "2018-01-01", fx.famB)
		EnsurePersonFamilyTx(tx, june.Id, fx.famB)
		EnsurePersonFamilyTx(tx, mia.Id, fx.famB)

		back := createFamilyLinkTx(tx, fx.famB, fx.famA, "aunt", AccessView, DefaultLinkScopes().ToMask())
		back.Status = LinkAccepted
		writeFamilyLinkTx(tx, back)
		EnsurePersonFamilyTx(tx, theo.Id, fx.famA)

		fx.userA.PersonId = june.Id
		vbolt.Write(tx, UsersBkt, fx.userA.Id, &fx.userA)
		vbolt.TxCommit(tx)
	})
	state := func(user User, person Person, stated StatedRelation, anchor Person) {
		t.Helper()
		resp, err := callProc(t, user, AddRelation, AddRelationRequest{
			PersonId: person.Id, AnchorId: anchor.Id, Stated: stated,
		})
		if err != nil || !resp.Success {
			t.Fatalf("AddRelation: %v %q", err, resp.Error)
		}
	}
	state(fx.userA, mia, StatedChild, june)
	state(fx.userB, opal, StatedSibling, june)
	state(fx.userB, theo, StatedChild, opal)

	roster := seenWithout(t, fx.userA, opal, ListPeople, Empty{})
	visible := map[int]bool{}
	for _, person := range roster.People {
		visible[person.Id] = true
	}
	if !visible[theo.Id] || visible[opal.Id] {
		t.Fatalf("roster should hold Theo and not Opal: %v", visible)
	}
	for _, edge := range roster.Relations {
		if !visible[edge.FromId] || !visible[edge.ToId] {
			t.Errorf("edge %+v leads to someone who isn't shared", edge)
		}
		if edge.FromId == theo.Id || edge.ToId == theo.Id {
			t.Errorf("edge %+v ties Theo to somebody visible", edge)
		}
	}

	labelOf := func(subject Person) string {
		label := ""
		for _, entry := range seenWithout(t, fx.userA, opal, GetRelationLabels, GetRelationLabelsRequest{SubjectId: subject.Id}).Labels {
			if !visible[entry.PersonId] {
				t.Errorf("around %s, a label names person %d, who isn't shared", subject.Name, entry.PersonId)
			}
			if entry.PersonId == theo.Id {
				label = entry.Label
			}
		}
		return label
	}
	if got := labelOf(mia); got != "cousin" {
		t.Errorf("Theo is Mia's %q, want cousin", got)
	}
	if got := labelOf(june); got != "nephew" {
		t.Errorf("Theo is June's %q, want nephew", got)
	}

	for _, person := range roster.People {
		labelOf(person)
		related := seenWithout(t, fx.userA, opal, GetPersonRelations, GetPersonRelationsRequest{PersonId: person.Id})
		for _, entry := range related.Relations {
			if !visible[entry.PersonId] {
				t.Errorf("%s has a relation to person %d, who isn't shared", person.Name, entry.PersonId)
			}
		}
		seenWithout(t, fx.userA, opal, GetPerson, GetPersonRequest{Id: person.Id})
	}
	seenWithout(t, fx.userA, opal, ListHouseholdPeople, Empty{})

	_, hidden := callProc(t, fx.userA, GetRelationLabels, GetRelationLabelsRequest{SubjectId: opal.Id})
	_, missing := callProc(t, fx.userA, GetRelationLabels, GetRelationLabelsRequest{SubjectId: 999999})
	if hidden != ErrPersonNotFound || missing != ErrPersonNotFound {
		t.Errorf("a hidden person answers %v and a missing one %v, want the same not found", hidden, missing)
	}
}

func seenWithout[Req any, Resp any](
	t *testing.T, user User, hidden Person, proc func(*vbeam.Context, Req) (Resp, error), req Req,
) Resp {
	t.Helper()
	resp, err := callProc(t, user, proc, req)
	if err != nil {
		t.Fatalf("%T: %v", req, err)
	}
	body, err := json.Marshal(resp)
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(string(body), hidden.Name) {
		t.Errorf("%T names %s: %s", resp, hidden.Name, body)
	}
	for _, field := range []string{"personId", "fromId", "toId"} {
		for _, end := range []string{",", "}"} {
			if strings.Contains(string(body), fmt.Sprintf("%q:%d%s", field, hidden.Id, end)) {
				t.Errorf("%T has %s's id as %s: %s", resp, hidden.Name, field, body)
			}
		}
	}
	return resp
}

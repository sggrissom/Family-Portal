package backend

import (
	"family/cfg"
	"fmt"
	"testing"

	"go.hasen.dev/vbolt"
)

func addLabelPerson(t testing.TB, tx *vbolt.Tx, familyId int, name string, gender GenderType) Person {
	t.Helper()
	person, err := AddPersonTx(tx, AddPersonRequest{
		Name: name, Gender: int(gender), Birthdate: "1950-01-01",
	}, familyId)
	if err != nil {
		t.Fatalf("AddPersonTx %s: %v", name, err)
	}
	return person
}

func relate(t testing.TB, tx *vbolt.Tx, kind RelationKind, from Person, to ...Person) {
	t.Helper()
	for _, person := range to {
		if _, err := AddRelationTx(tx, Relation{FromId: from.Id, ToId: person.Id, Kind: kind}); err != nil {
			t.Fatalf("AddRelationTx: %v", err)
		}
	}
}

func TestLabelsReachGreatRelatives(t *testing.T) {
	fx, cleanup := setupRelationFixture(t)
	defer cleanup()

	vbolt.WithWriteTx(fx.db, func(tx *vbolt.Tx) {
		add := func(name string, gender GenderType) Person {
			return addLabelPerson(t, tx, fx.family, name, gender)
		}
		// Above Mia: Me, then Rose, then Rose's parents and their own parent.
		greatGrandpa := add("Otto", Male)
		greatGrandma := add("Elsa", Female)
		greatGrandparent := add("Alex", Unknown)
		tooFarUp := add("Ancestor", Male)
		relate(t, tx, RelationParent, greatGrandpa, fx.grandma)
		relate(t, tx, RelationParent, greatGrandma, fx.grandma)
		relate(t, tx, RelationParent, greatGrandparent, fx.grandma)
		relate(t, tx, RelationParent, tooFarUp, greatGrandpa)

		// Rose's siblings: two share her parents, one is only stated.
		greatAunt := add("Vera", Female)
		greatUncle := add("Karl", Male)
		greatSibling := add("Robin", Unknown)
		relate(t, tx, RelationParent, greatGrandpa, greatAunt, greatUncle)
		relate(t, tx, RelationSibling, fx.grandma, greatSibling)

		// Vera's child is a first cousin once removed, her grandchild a second cousin.
		onceRemoved := add("Lena", Female)
		secondCousin := add("Jonas", Male)
		relate(t, tx, RelationParent, greatAunt, onceRemoved)
		relate(t, tx, RelationParent, onceRemoved, secondCousin)

		kidNeutral := add("Kim", Unknown)
		relate(t, tx, RelationParent, fx.me, kidNeutral)

		cases := []struct {
			subject Person
			target  Person
			want    string
		}{
			{fx.kid, greatGrandpa, "great-grandfather"},
			{fx.kid, greatGrandma, "great-grandmother"},
			{fx.kid, greatGrandparent, "great-grandparent"},
			{greatGrandpa, fx.kid2, "great-grandson"},
			{greatGrandpa, fx.kid, "great-granddaughter"},
			{greatGrandpa, kidNeutral, "great-grandchild"},
			{fx.kid, greatAunt, "great-aunt"},
			{fx.kid, greatUncle, "great-uncle"},
			{fx.kid, greatSibling, "great-aunt or great-uncle"},
			{greatAunt, fx.kid2, "grandnephew"},
			{greatSibling, fx.kid, "grandniece"},
			{greatAunt, kidNeutral, "grandnibling"},

			{fx.kid, tooFarUp, ""},
			{tooFarUp, fx.kid, ""},
			{fx.me, onceRemoved, "cousin"},
			{fx.kid, onceRemoved, ""},
			{onceRemoved, fx.kid, ""},
			{fx.kid, secondCousin, ""},
			{secondCousin, fx.kid, ""},
		}
		for _, tc := range cases {
			got := RelationLabel(tx, tc.subject, tc.target)
			if got != tc.want {
				t.Errorf("%s -> %s = %q, want %q", tc.subject.Name, tc.target.Name, got, tc.want)
			}
		}

		resp := personRelations(tx, fx.user, fx.kid)
		byName := make(map[string]string)
		for _, row := range resp.Relations {
			byName[row.PersonName] = row.Label
		}
		if byName["Otto"] != "great-grandfather" || byName["Vera"] != "great-aunt" {
			t.Errorf("Mia's relations = %v, want Otto and Vera named", byName)
		}
		if _, listed := byName["Jonas"]; listed {
			t.Error("a second cousin was listed as a relation")
		}
		vbolt.TxCommit(tx)
	})
}

func TestTwoWayRelativesKeepTheCloserName(t *testing.T) {
	fx, cleanup := setupRelationFixture(t)
	defer cleanup()

	vbolt.WithWriteTx(fx.db, func(tx *vbolt.Tx) {
		add := func(name string, gender GenderType) Person {
			return addLabelPerson(t, tx, fx.family, name, gender)
		}
		// Karl is Rose's brother, so Mia's great-uncle, until he marries her sister.
		karl := add("Karl", Male)
		lily := add("Lily", Female)
		relate(t, tx, RelationSibling, fx.grandma, karl)
		relate(t, tx, RelationSibling, fx.kid, lily)
		if got := RelationLabel(tx, fx.kid, karl); got != "great-uncle" {
			t.Errorf("Mia -> Karl = %q, want great-uncle", got)
		}
		relate(t, tx, RelationPartner, lily, karl)
		if got := RelationLabel(tx, fx.kid, karl); got != "brother-in-law" {
			t.Errorf("Mia -> Karl = %q, want brother-in-law", got)
		}
		if got := RelationLabel(tx, karl, fx.kid); got != "sister-in-law" {
			t.Errorf("Karl -> Mia = %q, want sister-in-law", got)
		}

		// Otto is a great-grandfather through Rose and a grandfather directly.
		otto := add("Otto", Male)
		relate(t, tx, RelationParent, otto, fx.grandma, fx.me)
		if got := RelationLabel(tx, fx.kid, otto); got != "grandfather" {
			t.Errorf("Mia -> Otto = %q, want grandfather", got)
		}
		if got := RelationLabel(tx, otto, fx.kid); got != "granddaughter" {
			t.Errorf("Otto -> Mia = %q, want granddaughter", got)
		}
		vbolt.TxCommit(tx)
	})
}

func BenchmarkLabelRosterOfAHundredRelatives(b *testing.B) {
	db := vbolt.Open(b.TempDir() + "/bench.db")
	defer db.Close()
	vbolt.InitBuckets(db, &cfg.Info)

	var user User
	vbolt.WithWriteTx(db, func(tx *vbolt.Tx) {
		user = AddUserTx(tx, CreateAccountRequest{Name: "Me", Email: "bench@example.com"}, []byte("x"))
		couple := func(name string) [2]Person {
			pair := [2]Person{
				addLabelPerson(b, tx, user.FamilyId, name+" a", Male),
				addLabelPerson(b, tx, user.FamilyId, name+" b", Female),
			}
			relate(b, tx, RelationPartner, pair[0], pair[1])
			return pair
		}
		generation := []([2]Person){couple("root")}
		for depth, width := range []int{3, 3, 4} {
			var next [][2]Person
			for i, parents := range generation {
				for j := 0; j < width && len(next) < 32; j++ {
					child := couple(fmt.Sprintf("%d-%d-%d", depth, i, j))
					relate(b, tx, RelationParent, parents[0], child[0])
					relate(b, tx, RelationParent, parents[1], child[0])
					next = append(next, child)
				}
			}
			generation = next
		}
		user.PersonId = generation[0][0].Id
		vbolt.Write(tx, UsersBkt, user.Id, &user)
		vbolt.TxCommit(tx)
	})

	vbolt.WithReadTx(db, func(tx *vbolt.Tx) {
		people := GetVisiblePeople(tx, user)
		b.ReportMetric(float64(len(people)), "people")
		b.ResetTimer()
		for i := 0; i < b.N; i++ {
			labelPeopleFor(tx, user, people)
		}
	})
}

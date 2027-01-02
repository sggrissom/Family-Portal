package backend

import (
	"encoding/json"
	"strings"
	"testing"
	"time"
)

func (fx *archiveFixture) addStated(t *testing.T, user User, name, kind, value string) Person {
	t.Helper()
	resp, err := callProc(t, user, AddPerson, AddPersonRequest{
		Name: name, Gender: int(Female), StatedBirth: &StatedDate{Kind: kind, Value: value},
	})
	if err != nil {
		t.Fatalf("add %s: %v", name, err)
	}
	return resp.Person
}

func (fx *archiveFixture) ownPeople(t *testing.T, user User, name string) (found []Person) {
	t.Helper()
	resp, err := callProc(t, user, ListPeople, Empty{})
	if err != nil {
		t.Fatal(err)
	}
	for _, person := range resp.People {
		if person.Name == name {
			found = append(found, person)
		}
	}
	return
}

func (fx *archiveFixture) mustImport(t *testing.T, user User, records string) ImportDataResponse {
	t.Helper()
	resp, err := fx.importRecords(t, user, ImportDataRequest{JsonData: records, ImportMilestones: true, ImportActivities: true})
	if err != nil {
		t.Fatal(err)
	}
	if len(resp.Errors) > 0 {
		t.Fatalf("import errors: %v", resp.Errors)
	}
	return resp
}

func TestArchiveKeepsEveryFormOfBirthDate(t *testing.T) {
	fx := setupArchiveFixture(t)
	stated := map[string]StatedDate{
		"Full Day":    {Kind: "day", Value: "1952-02-29"},
		"Month":       {Kind: "month", Value: "1950-03"},
		"Year":        {Kind: "year", Value: "1931"},
		"Around":      {Kind: "around", Value: "1850"},
		"Unknown One": {Kind: "unknown"},
	}
	for name, birth := range stated {
		fx.addStated(t, fx.owner, name, birth.Kind, birth.Value)
	}

	restorer := fx.newUser(t, "restorer")
	fx.mustImport(t, restorer, fx.exportRecords(t, fx.owner))

	for name, want := range stated {
		got := fx.ownPeople(t, restorer, name)
		if len(got) != 1 {
			t.Errorf("%s: restored %d people, want 1", name, len(got))
			continue
		}
		if got[0].StatedBirth != want {
			t.Errorf("%s: restored birth date = %+v, want %+v", name, got[0].StatedBirth, want)
		}
		if full := want.Kind == "day"; got[0].Birthday.IsZero() == full {
			t.Errorf("%s: restored birthday = %v", name, got[0].Birthday)
		}
	}
}

func TestOlderArchiveImportsFullBirthDates(t *testing.T) {
	fx := setupArchiveFixture(t)
	restorer := fx.newUser(t, "restorer")
	fx.mustImport(t, restorer, `{"formatVersion":1,"people":[{"Id":1,"Name":"Ruth","Gender":1,"Birthday":"1985-03-02T00:00:00Z"}]}`)
	got := fx.ownPeople(t, restorer, "Ruth")
	if len(got) != 1 || got[0].StatedBirth != (StatedDate{Kind: "day", Value: "1985-03-02"}) ||
		!got[0].Birthday.Equal(time.Date(1985, 3, 2, 0, 0, 0, 0, time.UTC)) {
		t.Errorf("imported Ruth = %+v", got)
	}
}

func TestImportRejectsABirthDateThatCannotBe(t *testing.T) {
	fx := setupArchiveFixture(t)
	restorer := fx.newUser(t, "restorer")
	cases := map[string]struct {
		person ImportPerson
		want   string
	}{
		"malformed":          {ImportPerson{StatedBirth: &StatedDate{Kind: "month", Value: "1950"}}, "invalid birth date"},
		"future year":        {ImportPerson{StatedBirth: &StatedDate{Kind: "year", Value: "2999"}}, "in the future"},
		"undated due date":   {ImportPerson{StatedBirth: &StatedDate{Kind: "unknown"}, IsPregnancy: true}, "due date"},
		"no date whatsoever": {ImportPerson{}, "invalid birthday"},
	}
	for name, c := range cases {
		c.person.Id, c.person.Name = 1, "Ruth"
		data, _ := json.Marshal(archiveRecords{FormatVersion: 1, People: []ImportPerson{c.person}})
		_, err := fx.importRecords(t, restorer, ImportDataRequest{JsonData: string(data)})
		if err == nil || !strings.Contains(err.Error(), c.want) || !strings.Contains(err.Error(), "Ruth") {
			t.Errorf("%s: import error = %v; want one about Ruth mentioning %q", name, err, c.want)
		}
	}
}

func peopleRecords(t *testing.T, people ...ImportPerson) string {
	t.Helper()
	for i := range people {
		people[i].Id, people[i].FamilyId = i+1, 1
	}
	data, err := json.Marshal(archiveRecords{FormatVersion: 1, People: people})
	if err != nil {
		t.Fatal(err)
	}
	return string(data)
}

func rose(kind, value string) ImportPerson {
	return ImportPerson{Name: "Rose", Gender: int(Female), StatedBirth: &StatedDate{Kind: kind, Value: value}}
}

func TestReimportAddsNobodyWhoseBirthDateIsIncomplete(t *testing.T) {
	for _, birth := range []StatedDate{{"month", "1950-03"}, {"year", "1950"}, {"around", "1950"}, {"unknown", ""}} {
		t.Run(birth.Kind, func(t *testing.T) {
			fx := setupArchiveFixture(t)
			fx.addStated(t, fx.owner, "Rose", birth.Kind, birth.Value)
			records := fx.exportRecords(t, fx.owner)
			restorer := fx.newUser(t, "restorer")
			fx.mustImport(t, restorer, records)
			again := fx.mustImport(t, restorer, records)
			if got := again.section("people"); got.Imported != 0 || got.Merged != 5 {
				t.Errorf("second import = %+v, want all 5 people matched", got)
			}
			if n := len(fx.ownPeople(t, restorer, "Rose")); n != 1 {
				t.Errorf("there are %d Roses, want 1", n)
			}
		})
	}
}

func TestImportMatchesOnlyAnIdenticalBirthDate(t *testing.T) {
	fx := setupArchiveFixture(t)
	restorer := fx.newUser(t, "restorer")
	fx.addStated(t, restorer, "Rose", "unknown", "")
	for i, other := range []ImportPerson{
		rose("year", "1950"), rose("around", "1950"), rose("month", "1950-01"), rose("day", "1950-01-01"),
	} {
		resp := fx.mustImport(t, restorer, peopleRecords(t, other))
		if got := resp.section("people"); got.Imported != 1 || got.Merged != 0 {
			t.Errorf("importing Rose born %+v = %+v, want a new person", *other.StatedBirth, got)
		}
		if n := len(fx.ownPeople(t, restorer, "Rose")); n != i+2 {
			t.Errorf("there are %d Roses, want %d", n, i+2)
		}
	}
}

func TestAmbiguousPeopleAreImportedSeparatelyAndReported(t *testing.T) {
	cases := map[string]struct {
		inFamily, inArchive int
	}{
		"two in the family":               {2, 1},
		"two in the archive":              {1, 2},
		"two in an archive, none at home": {0, 2},
	}
	for name, c := range cases {
		t.Run(name, func(t *testing.T) {
			fx := setupArchiveFixture(t)
			restorer := fx.newUser(t, "restorer")
			for range c.inFamily {
				fx.addStated(t, restorer, "Rose", "unknown", "")
			}
			people := []ImportPerson{{Name: "Ruth", Birthday: time.Date(1985, 3, 2, 0, 0, 0, 0, time.UTC)}}
			for range c.inArchive {
				people = append(people, rose("unknown", ""))
			}
			resp := fx.mustImport(t, restorer, peopleRecords(t, people...))

			if got := resp.section("people"); got.Imported != c.inArchive+1 || got.Merged != 0 {
				t.Errorf("people = %+v, want everyone added", got)
			}
			if n := len(fx.ownPeople(t, restorer, "Rose")); n != c.inFamily+c.inArchive {
				t.Errorf("there are %d Roses, want %d", n, c.inFamily+c.inArchive)
			}
			if len(resp.Warnings) != 1 || !strings.Contains(resp.Warnings[0], "More than one Rose") {
				t.Errorf("warnings = %q, want one about Rose", resp.Warnings)
			}
		})
	}
}

func TestChoosingOneOfTwoAlikeStillMatchesNobody(t *testing.T) {
	fx := setupArchiveFixture(t)
	restorer := fx.newUser(t, "restorer")
	fx.addStated(t, restorer, "Rose", "unknown", "")
	resp, err := fx.importRecords(t, restorer, ImportDataRequest{
		JsonData: peopleRecords(t, rose("unknown", ""), rose("unknown", "")), FilterPersonIds: []int{2},
	})
	if err != nil {
		t.Fatal(err)
	}
	if got := resp.section("people"); got.Imported != 1 || got.Merged != 0 || len(resp.Warnings) != 1 {
		t.Errorf("people = %+v, warnings = %q; want one added and a warning", got, resp.Warnings)
	}
}

func TestImportPreviewShowsTheStatedBirthDateAndWhoWillMatch(t *testing.T) {
	fx := setupArchiveFixture(t)
	restorer := fx.newUser(t, "restorer")
	fx.addStated(t, restorer, "Rose", "unknown", "")
	preview := func(people ...ImportPerson) ImportDataResponse {
		t.Helper()
		resp, err := fx.importRecords(t, restorer, ImportDataRequest{JsonData: peopleRecords(t, people...), PreviewOnly: true})
		if err != nil {
			t.Fatal(err)
		}
		return resp
	}

	resp := preview(rose("unknown", ""))
	if len(resp.MatchedPeople) != 1 || resp.MatchedPeople[0].MatchType != "exact" {
		t.Errorf("the same undated Rose: %+v, want exact", resp.MatchedPeople)
	}
	resp = preview(rose("year", "1950"))
	if got := resp.AvailablePeople[0].StatedBirth; got == nil || *got != (StatedDate{"year", "1950"}) {
		t.Errorf("preview birth date = %+v, want 1950", got)
	}
	if len(resp.MatchedPeople) != 1 || resp.MatchedPeople[0].MatchType != "potential" || resp.MatchedPeople[0].Confidence > 0.9 {
		t.Errorf("Rose born 1950 against an undated Rose: %+v, want potential", resp.MatchedPeople)
	}
	for _, match := range preview(rose("unknown", ""), rose("unknown", "")).MatchedPeople {
		if match.MatchType != "potential" {
			t.Errorf("one of two alike previews as %q, want potential", match.MatchType)
		}
	}
}

package backend

import (
	"encoding/json"
	"testing"
)

func (fx *archiveFixture) addDied(t *testing.T, user User, name string, birth, death StatedDate) Person {
	t.Helper()
	died := true
	resp, err := callProc(t, user, AddPerson, AddPersonRequest{
		Name: name, Gender: int(Female), StatedBirth: &birth, DeathDetails: DeathDetails{Died: &died, StatedDeath: &death},
	})
	if err != nil {
		t.Fatalf("add %s: %v", name, err)
	}
	return resp.Person
}

func archiveVersionOf(t *testing.T, records string) int {
	t.Helper()
	var file struct {
		FormatVersion int `json:"formatVersion"`
	}
	if err := json.Unmarshal([]byte(records), &file); err != nil {
		t.Fatal(err)
	}
	return file.FormatVersion
}

func TestArchiveKeepsDeaths(t *testing.T) {
	fx := setupArchiveFixture(t)
	user := fx.newUser(t, "giver")
	fx.addStated(t, user, "Living", StatedYear, "1950")
	// A site from before deaths reads version 1 and refuses anything newer.
	if v := archiveVersionOf(t, fx.exportRecords(t, user)); v != 1 {
		t.Errorf("an archive without a death is version %d, want 1", v)
	}
	deaths := map[string]StatedDate{
		"Full Day": {StatedDay, "2004-06-09"},
		"Month":    {StatedMonth, "2004-06"},
		"Year":     {StatedYear, "2004"},
		"Around":   {StatedAround, "2004"},
		"Unknown":  {Kind: StatedUnknown},
	}
	for name, death := range deaths {
		fx.addDied(t, user, name, StatedDate{StatedYear, "1931"}, death)
	}
	records := fx.exportRecords(t, user)
	if v := archiveVersionOf(t, records); v != 2 {
		t.Errorf("an archive with a death is version %d, want 2", v)
	}

	restorer := fx.newUser(t, "restorer")
	for range 2 {
		fx.mustImport(t, restorer, records)
		for name, want := range deaths {
			if got := fx.ownPeople(t, restorer, name); len(got) != 1 || !got[0].Died || got[0].StatedDeath != want {
				t.Errorf("%s: restored %+v, want died %+v", name, got, want)
			}
		}
		if got := fx.ownPeople(t, restorer, "Living"); len(got) != 1 || got[0].Died {
			t.Errorf("living: restored %+v", got)
		}
	}
}

func TestOlderArchivesMarkNobodyAsDied(t *testing.T) {
	fx := setupArchiveFixture(t)
	for name, version := range map[string]string{"unversioned": "", "version 1": `"formatVersion":1,`} {
		user := fx.newUser(t, "restorer "+version[:min(1, len(version))])
		fx.mustImport(t, user, `{`+version+`"people":[{"Id":1,"Name":"Ruth","Gender":1,"Birthday":"1985-03-02T00:00:00Z"}]}`)
		if got := fx.ownPeople(t, user, "Ruth"); len(got) != 1 || got[0].Died {
			t.Errorf("%s: %+v", name, got)
		}
	}
}

func TestImportRefusesADeathThatMakesNoSense(t *testing.T) {
	fx := setupArchiveFixture(t)
	for name, death := range map[string]StatedDate{
		"before the birth": {StatedYear, "1930"},
		"still to come":    {StatedYear, "2999"},
		"the wrong form":   {StatedDay, "2004"},
	} {
		data, _ := json.Marshal(archiveRecords{FormatVersion: 2, People: []ImportPerson{{
			Id: 1, Name: "Rose", StatedBirth: &StatedDate{StatedYear, "1931"}, Died: true, StatedDeath: &death,
		}}})
		if _, err := fx.importRecords(t, fx.owner, ImportDataRequest{JsonData: string(data)}); err == nil {
			t.Errorf("%s was imported", name)
		}
	}
}

// What the household, or the person kept in a merge, has recorded stays. The
// other side only fills what is missing.
var deathsCombined = map[string]struct {
	kept, other, want *StatedDate
}{
	"living takes a date":           {nil, &StatedDate{StatedYear, "2004"}, &StatedDate{StatedYear, "2004"}},
	"living takes the mark alone":   {nil, &StatedDate{Kind: StatedUnknown}, &StatedDate{Kind: StatedUnknown}},
	"an unknown date is filled":     {&StatedDate{Kind: StatedUnknown}, &StatedDate{StatedYear, "2004"}, &StatedDate{StatedYear, "2004"}},
	"a known date stays":            {&StatedDate{StatedYear, "2003"}, &StatedDate{StatedDay, "2004-06-09"}, &StatedDate{StatedYear, "2003"}},
	"a mark isn't lost to a living": {&StatedDate{StatedYear, "2004"}, nil, &StatedDate{StatedYear, "2004"}},
	"both living":                   {nil, nil, nil},
}

func (fx *archiveFixture) addMaybeDied(t *testing.T, user User, name string, death *StatedDate) Person {
	t.Helper()
	birth := StatedDate{StatedYear, "1931"}
	if death == nil {
		return fx.addStated(t, user, name, birth.Kind, birth.Value)
	}
	return fx.addDied(t, user, name, birth, *death)
}

func checkDeath(t *testing.T, got []Person, want *StatedDate) {
	t.Helper()
	if len(got) != 1 {
		t.Fatalf("found %d people, want 1", len(got))
	}
	if want == nil {
		if got[0].Died {
			t.Errorf("marked as died: %+v", got[0])
		}
	} else if !got[0].Died || got[0].StatedDeath != *want {
		t.Errorf("died %v %+v, want %+v", got[0].Died, got[0].StatedDeath, *want)
	}
}

func TestImportFillsAMissingDeath(t *testing.T) {
	for name, c := range deathsCombined {
		t.Run(name, func(t *testing.T) {
			fx := setupArchiveFixture(t)
			giver, household := fx.newUser(t, "giver"), fx.newUser(t, "household")
			fx.addMaybeDied(t, giver, "Rose", c.other)
			fx.addMaybeDied(t, household, "Rose", c.kept)
			fx.mustImport(t, household, fx.exportRecords(t, giver))
			checkDeath(t, fx.ownPeople(t, household, "Rose"), c.want)
		})
	}
}

func TestMergeKeepsAKnownDeath(t *testing.T) {
	merge := func(t *testing.T, fx *archiveFixture, user User, kept, other Person) {
		t.Helper()
		resp, err := callProc(t, user, MergePeople, MergePeopleRequest{SourcePersonId: other.Id, TargetPersonId: kept.Id})
		if err != nil {
			t.Fatal(err)
		}
		if got := fx.ownPeople(t, user, kept.Name); len(got) != 1 || got[0].Died != resp.TargetPerson.Died || got[0].StatedDeath != resp.TargetPerson.StatedDeath {
			t.Errorf("merge answered %+v but stored %+v", resp.TargetPerson, got)
		}
	}
	for name, c := range deathsCombined {
		t.Run(name, func(t *testing.T) {
			fx := setupArchiveFixture(t)
			user := fx.newUser(t, "merger")
			merge(t, fx, user, fx.addMaybeDied(t, user, "Rose", c.kept), fx.addMaybeDied(t, user, "Rosie", c.other))
			checkDeath(t, fx.ownPeople(t, user, "Rose"), c.want)
		})
	}
	t.Run("a date before the kept birth is left out", func(t *testing.T) {
		fx := setupArchiveFixture(t)
		user := fx.newUser(t, "merger")
		kept := fx.addStated(t, user, "Rose", StatedYear, "1950")
		merge(t, fx, user, kept, fx.addDied(t, user, "Rosie", StatedDate{StatedYear, "1931"}, StatedDate{StatedYear, "1940"}))
		checkDeath(t, fx.ownPeople(t, user, "Rose"), &StatedDate{Kind: StatedUnknown})
	})
	t.Run("a birth after the kept death is left out", func(t *testing.T) {
		fx := setupArchiveFixture(t)
		user := fx.newUser(t, "merger")
		kept := fx.addDied(t, user, "Rose", StatedDate{Kind: StatedUnknown}, StatedDate{StatedYear, "1940"})
		merge(t, fx, user, kept, fx.addStated(t, user, "Rosie", StatedYear, "1950"))
		checkDeath(t, fx.ownPeople(t, user, "Rose"), &StatedDate{StatedYear, "1940"})
		if got := fx.ownPeople(t, user, "Rose")[0].StatedBirth; got.Kind != StatedUnknown {
			t.Errorf("birth = %+v, want unknown", got)
		}
	})
}

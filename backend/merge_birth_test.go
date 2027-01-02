package backend

import (
	"testing"
	"time"
)

func TestMergeKeepsTheKnownBirthDate(t *testing.T) {
	cases := map[string]struct{ survivor, other, want StatedDate }{
		"unknown takes the other's":         {StatedDate{"unknown", ""}, StatedDate{"around", "1931"}, StatedDate{"around", "1931"}},
		"unknown takes a full birthday":     {StatedDate{"unknown", ""}, StatedDate{"day", "1931-05-06"}, StatedDate{"day", "1931-05-06"}},
		"a year stays over a full birthday": {StatedDate{"year", "1930"}, StatedDate{"day", "1931-05-06"}, StatedDate{"year", "1930"}},
		"known stays over unknown":          {StatedDate{"month", "1931-05"}, StatedDate{"unknown", ""}, StatedDate{"month", "1931-05"}},
		"both unknown":                      {StatedDate{"unknown", ""}, StatedDate{"unknown", ""}, StatedDate{"unknown", ""}},
	}
	for name, c := range cases {
		t.Run(name, func(t *testing.T) {
			fx := setupArchiveFixture(t)
			user := fx.newUser(t, "merger")
			survivor := fx.addStated(t, user, "Rose", c.survivor.Kind, c.survivor.Value)
			other := fx.addStated(t, user, "Rosie", c.other.Kind, c.other.Value)
			resp, err := callProc(t, user, MergePeople, MergePeopleRequest{SourcePersonId: other.Id, TargetPersonId: survivor.Id})
			if err != nil {
				t.Fatal(err)
			}
			if resp.TargetPerson.StatedBirth != c.want {
				t.Errorf("merge answered %+v, want %+v", resp.TargetPerson.StatedBirth, c.want)
			}
			roses := fx.ownPeople(t, user, "Rose")
			if len(roses) != 1 || roses[0].StatedBirth != c.want {
				t.Errorf("survivor = %+v, want birth date %+v", roses, c.want)
			}
		})
	}
}

func TestMergeIntoAnUndatedPersonPlacesRecordsDatedByAge(t *testing.T) {
	fx := setupArchiveFixture(t)
	user := fx.newUser(t, "merger")
	survivor := fx.addStated(t, user, "Rose", "unknown", "")
	other := fx.addStated(t, user, "Rosie", "day", "1931-05-06")
	for _, person := range []Person{survivor, other} {
		rt := agePeriod(person.Id, 7)
		if _, err := callProc(t, user, AddMilestone, AddMilestoneRequest{
			PersonId: person.Id, Description: "Skating", Category: "first", RecordTime: &rt,
		}); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := callProc(t, user, MergePeople, MergePeopleRequest{SourcePersonId: other.Id, TargetPersonId: survivor.Id}); err != nil {
		t.Fatal(err)
	}
	resp, err := callProc(t, user, GetPerson, GetPersonRequest{Id: survivor.Id})
	if err != nil {
		t.Fatal(err)
	}
	if len(resp.Milestones) != 2 {
		t.Fatalf("survivor has %d moments, want 2", len(resp.Milestones))
	}
	for _, m := range resp.Milestones {
		if m.RecordTime.Start != "1938-05-06" {
			t.Errorf("moment at age 7 starts %q, want 1938-05-06", m.RecordTime.Start)
		}
	}
}

func TestMergingAnExpectedBabyIntoAnUndatedPersonKeepsTheDueDateADueDate(t *testing.T) {
	fx := setupArchiveFixture(t)
	user := fx.newUser(t, "merger")
	survivor := fx.addStated(t, user, "Baby", "unknown", "")
	due := time.Now().AddDate(0, 4, 0).Format("2006-01-02")
	expected, err := callProc(t, user, AddPerson, AddPersonRequest{Name: "Bump", Gender: int(Female), Birthdate: due, IsPregnancy: true})
	if err != nil {
		t.Fatal(err)
	}
	resp, err := callProc(t, user, MergePeople, MergePeopleRequest{SourcePersonId: expected.Person.Id, TargetPersonId: survivor.Id})
	if err != nil {
		t.Fatal(err)
	}
	if got := resp.TargetPerson; got.StatedBirth.Value != due || !got.IsPregnancy {
		t.Errorf("survivor = %+v, want the due date of an expected baby", got)
	}
}

package backend

import (
	"reflect"
	"slices"
	"testing"
)

// Everyone is pictured at six months, and only Carol at eighteen.
func sameAgeFamily(t *testing.T) resultsFixture {
	t.Helper()
	fx := setupResultsFixture(t)
	for _, seed := range []struct {
		months int
		people []Person
	}{
		{6, []Person{fx.alice, fx.bob, fx.carol}},
		{18, []Person{fx.carol}},
	} {
		photo := fx.addPhotoAt(t, "family.jpg", fx.alice.Birthday.AddDate(0, seed.months, 0))
		for _, person := range seed.people {
			fx.tagPerson(t, photo, person)
		}
	}
	return fx
}

func (fx resultsFixture) setExtended(t *testing.T, people ...Person) {
	t.Helper()
	ids := []int{}
	for _, person := range people {
		ids = append(ids, person.Id)
	}
	if _, err := callAs(t, fx, SetPeopleExtended, SetPeopleExtendedRequest{
		FamilyId: fx.familyId, PersonIds: ids, Extended: true,
	}); err != nil {
		t.Fatalf("SetPeopleExtended() error = %v", err)
	}
}

func (fx resultsFixture) sameAge(t *testing.T, req GetSameAgeRequest) GetSameAgeResponse {
	t.Helper()
	req.IncludeAvailableAges, req.Today = true, "2026-09-27"
	resp, err := callAs(t, fx, GetSameAge, req)
	if err != nil {
		t.Fatalf("GetSameAge(%+v) error = %v", req, err)
	}
	return resp
}

func rowNames(resp GetSameAgeResponse) []string {
	names := []string{}
	for _, row := range resp.Rows {
		names = append(names, row.Person.Name)
	}
	slices.Sort(names)
	return names
}

func peopleAt(options []SameAgeOption, ageMonths int) int {
	for _, option := range options {
		if option.AgeMonths == ageMonths {
			return option.PeopleCount
		}
	}
	return 0
}

func TestSameAgeSelectsImmediatePeopleForAgesCountsAndRows(t *testing.T) {
	fx := sameAgeFamily(t)
	before := fx.sameAge(t, GetSameAgeRequest{AgeMonths: months(6)})
	fx.setExtended(t, fx.carol)

	immediate := fx.sameAge(t, GetSameAgeRequest{AgeMonths: months(6), ImmediateOnly: true})
	if got := rowNames(immediate); !reflect.DeepEqual(got, []string{"Alice", "Bob"}) {
		t.Errorf("rows = %v, want the immediate children", got)
	}
	if immediate.PeopleCount != before.PeopleCount-1 {
		t.Errorf("PeopleCount = %d, want one fewer than %d", immediate.PeopleCount, before.PeopleCount)
	}
	for name, options := range map[string][]SameAgeOption{
		"availableAges": immediate.AvailableAges, "portraitAges": immediate.PortraitAges,
	} {
		if peopleAt(options, 6) != 2 || peopleAt(options, 18) != 0 {
			t.Errorf("%s = %+v, want two people at six months and nobody at eighteen", name, options)
		}
	}
	if immediate.MoreFamilyCount != 1 {
		t.Errorf("MoreFamilyCount = %d, want Carol", immediate.MoreFamilyCount)
	}

	everyone := fx.sameAge(t, GetSameAgeRequest{AgeMonths: months(6)})
	if got := rowNames(everyone); !reflect.DeepEqual(got, []string{"Alice", "Bob", "Carol"}) {
		t.Errorf("rows without a selection = %v, want everyone", got)
	}
	if everyone.PeopleCount != before.PeopleCount ||
		!reflect.DeepEqual(everyone.AvailableAges, before.AvailableAges) ||
		!reflect.DeepEqual(everyone.PortraitAges, before.PortraitAges) {
		t.Error("a request without a selection changed when someone became extended")
	}
	if everyone.MoreFamilyCount != 1 {
		t.Errorf("MoreFamilyCount without a selection = %d, want Carol", everyone.MoreFamilyCount)
	}
}

func TestSameAgeOpenedForAnExtendedPersonIncludesThem(t *testing.T) {
	fx := sameAgeFamily(t)
	fx.setExtended(t, fx.bob, fx.carol)

	resp := fx.sameAge(t, GetSameAgeRequest{AgeMonths: months(18), FromPersonId: fx.carol.Id, ImmediateOnly: true})
	if got := rowNames(resp); !reflect.DeepEqual(got, []string{"Alice", "Carol"}) {
		t.Errorf("rows = %v, want Carol alongside the immediate family", got)
	}
	if resp.FromPersonId != fx.carol.Id || resp.Rows[0].Person.Id != fx.carol.Id {
		t.Errorf("from = %d, first row = %q, want Carol", resp.FromPersonId, resp.Rows[0].Person.Name)
	}
	if peopleAt(resp.AvailableAges, 18) != 1 || resp.MoreFamilyCount != 1 {
		t.Errorf("ages = %+v, more = %d, want Carol counted and only Bob left out", resp.AvailableAges, resp.MoreFamilyCount)
	}
}

func TestSameAgeComparesEveryoneWhenNobodyIsImmediate(t *testing.T) {
	fx := sameAgeFamily(t)
	fx.setExtended(t, fx.alice, fx.bob, fx.carol)

	resp := fx.sameAge(t, GetSameAgeRequest{AgeMonths: months(6), ImmediateOnly: true})
	if got := rowNames(resp); !reflect.DeepEqual(got, []string{"Alice", "Bob", "Carol"}) || resp.MoreFamilyCount != 0 {
		t.Errorf("rows = %v, more = %d, want everyone and nobody left out", got, resp.MoreFamilyCount)
	}
}

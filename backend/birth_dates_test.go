package backend

import (
	"testing"
	"time"

	"go.hasen.dev/vbolt"
	"go.hasen.dev/vpack"
)

func addRelative(t *testing.T, fx resultsFixture, name string, birth StatedDate) Person {
	t.Helper()
	resp, err := callAs(t, fx, AddPerson, AddPersonRequest{Name: name, Gender: 1, StatedBirth: &birth})
	if err != nil {
		t.Fatalf("adding %s born %+v: %v", name, birth, err)
	}
	return resp.Person
}

func readPerson(t *testing.T, fx resultsFixture, id int) GetPersonResponse {
	t.Helper()
	resp, err := callAs(t, fx, GetPerson, GetPersonRequest{Id: id})
	if err != nil {
		t.Fatal(err)
	}
	return resp
}

func TestEveryFormOfBirthDateIsSavedAndEdited(t *testing.T) {
	fx := setupResultsFixture(t)
	day := time.Date(1950, 5, 3, 0, 0, 0, 0, time.UTC)

	for _, tc := range []struct {
		birth    StatedDate
		birthday time.Time
	}{
		{StatedDate{StatedDay, "1950-05-03"}, day},
		{StatedDate{StatedMonth, "1950-05"}, time.Time{}},
		{StatedDate{StatedYear, "1950"}, time.Time{}},
		{StatedDate{StatedAround, "1950"}, time.Time{}},
		{StatedDate{StatedUnknown, ""}, time.Time{}},
	} {
		added := addRelative(t, fx, "Gran "+tc.birth.Kind, tc.birth)
		if _, err := callAs(t, fx, UpdatePerson, UpdatePersonRequest{
			Id: fx.alice.Id, Name: "Alice", StatedBirth: &tc.birth,
		}); err != nil {
			t.Fatalf("editing to %+v: %v", tc.birth, err)
		}
		for _, id := range []int{added.Id, fx.alice.Id} {
			got := readPerson(t, fx, id).Person
			if got.StatedBirth != tc.birth || !got.Birthday.Equal(tc.birthday) {
				t.Errorf("born %+v read back as %+v, birthday %v", tc.birth, got.StatedBirth, got.Birthday)
			}
		}
	}
}

func TestPeopleStoredBeforeBirthDatesReadAsFullDates(t *testing.T) {
	old := Person{Id: 4, FamilyId: 2, Name: "Ada", Gender: Female,
		Birthday: time.Date(2015, 2, 3, 0, 0, 0, 0, time.UTC), BirthTime: "04:12", BirthPlace: "Leeds"}
	buf := vpack.NewWriter()
	vpack.Version(6, buf)
	vpack.Int(&old.Id, buf)
	vpack.Int(&old.FamilyId, buf)
	vpack.String(&old.Name, buf)
	legacyType := 1
	vpack.IntEnum(&legacyType, buf)
	vpack.IntEnum(&old.Gender, buf)
	vpack.Time(&old.Birthday, buf)
	vpack.Int(&old.ProfilePhotoId, buf)
	vpack.Float64(&old.ProfileCropX, buf)
	vpack.Float64(&old.ProfileCropY, buf)
	vpack.Float64(&old.ProfileCropScale, buf)
	packFloat32Slice(&old.FaceDescriptor, buf)
	vpack.Bool(&old.IsPregnancy, buf)
	vpack.String(&old.BirthTime, buf)
	vpack.String(&old.BirthPlace, buf)

	got := vpack.FromBytes(buf.Data, PackPerson)
	if got == nil || got.StatedBirth != (StatedDate{StatedDay, "2015-02-03"}) || got.BirthPlace != "Leeds" {
		t.Errorf("decoded %+v", got)
	}
}

func TestBirthDatesThatMakeNoSense(t *testing.T) {
	fx := setupResultsFixture(t)
	nextYear := time.Now().UTC().AddDate(1, 0, 0)
	for name, req := range map[string]AddPersonRequest{
		"nothing given":         {},
		"a year as a month":     {StatedBirth: &StatedDate{StatedMonth, "1950"}},
		"a year to come":        {StatedBirth: &StatedDate{StatedYear, nextYear.Format("2006")}},
		"a month to come":       {StatedBirth: &StatedDate{StatedMonth, nextYear.Format("2006-01")}},
		"an inexact due date":   {StatedBirth: &StatedDate{StatedMonth, nextYear.Format("2006-01")}, IsPregnancy: true},
		"an unknown due date":   {StatedBirth: &StatedDate{Kind: StatedUnknown}, IsPregnancy: true},
		"the missing birthday":  {Birthdate: "0001-01-01"},
		"a legacy empty string": {Birthdate: ""},
	} {
		req.Name = "Someone"
		if _, err := callAs(t, fx, AddPerson, req); err == nil {
			t.Errorf("%s was accepted", name)
		}
	}
	if _, err := callAs(t, fx, AddPerson, AddPersonRequest{
		Name: "Bump", IsPregnancy: true, StatedBirth: &StatedDate{StatedDay, nextYear.Format("2006-01-02")},
	}); err != nil {
		t.Errorf("a due date: %v", err)
	}
}

func TestAnOlderClientKeepsAnIncompleteBirthDate(t *testing.T) {
	fx := setupResultsFixture(t)
	today := time.Now().UTC().Format("2006-01-02")

	for _, birth := range []StatedDate{{StatedUnknown, ""}, {StatedAround, "1950"}, {StatedMonth, "1950-05"}} {
		gran := addRelative(t, fx, "Gran", birth)
		for _, sent := range []string{today, ""} {
			resp, err := callAs(t, fx, UpdatePerson, UpdatePersonRequest{
				Id: gran.Id, Name: "Grandma", Gender: 1, Birthdate: sent,
				BirthDetails: BirthDetails{BirthTime: stringPtr("10:00"), BirthWeight: &CheckupValue{Value: 7, Unit: "lbs"}},
			})
			if err != nil {
				t.Fatalf("renaming with birthdate %q: %v", sent, err)
			}
			if p := resp.Person; p.Name != "Grandma" || p.StatedBirth != birth || !p.Birthday.IsZero() {
				t.Errorf("after an older client sent %q: %+v", sent, p)
			}
			if resp.Person.BirthTime != "" || len(resp.GrowthData) != 0 {
				t.Errorf("birth details without a birthday were stored: %q %+v", resp.Person.BirthTime, resp.GrowthData)
			}
		}
	}

	resp, err := callAs(t, fx, UpdatePerson, UpdatePersonRequest{Id: fx.alice.Id, Name: "Alice", Birthdate: "2014-04-05"})
	if err != nil || resp.Person.StatedBirth != (StatedDate{StatedDay, "2014-04-05"}) {
		t.Errorf("an older client correcting a full birthday: %+v, %v", resp.Person.StatedBirth, err)
	}
}

func TestALessExactBirthdayLeavesBirthMeasurementsWhereTheyWere(t *testing.T) {
	fx := setupResultsFixture(t)
	if _, err := updateAlice(t, fx, "2014-03-02", BirthDetails{
		BirthWeight: &CheckupValue{Value: 7.25, Unit: "lbs"}, BirthLength: &CheckupValue{Value: 50, Unit: "cm"},
	}); err != nil {
		t.Fatal(err)
	}
	for _, birth := range []StatedDate{{StatedYear, "2014"}, {StatedUnknown, ""}, {StatedDay, "2014-03-09"}} {
		resp, err := callAs(t, fx, UpdatePerson, UpdatePersonRequest{
			Id: fx.alice.Id, Name: "Alice", StatedBirth: &birth,
			BirthDetails: BirthDetails{BirthWeight: &CheckupValue{}, BirthLength: &CheckupValue{}},
		})
		if err != nil {
			t.Fatal(err)
		}
		if len(resp.GrowthData) != 2 {
			t.Fatalf("born %+v: growth = %+v, want both kept", birth, resp.GrowthData)
		}
		for _, g := range resp.GrowthData {
			if dayOf(g.MeasurementDate) != "2014-03-02" {
				t.Errorf("born %+v: a measurement moved to %s", birth, dayOf(g.MeasurementDate))
			}
		}
	}
}

func TestAgeSaysOnlyWhatTheBirthDateAllows(t *testing.T) {
	fx := setupResultsFixture(t)
	now := time.Now().UTC()
	firstOfMonth := time.Date(now.Year(), now.Month(), 1, 0, 0, 0, 0, time.UTC)
	monthsAgo := func(n int) StatedDate {
		return StatedDate{StatedMonth, firstOfMonth.AddDate(0, -n, 0).Format("2006-01")}
	}
	for _, tc := range []struct {
		birth StatedDate
		want  string
	}{
		{monthsAgo(40 * 12), "40 years"},
		{monthsAgo(14), "about 1 year"},
		{monthsAgo(5), "about 5 months"},
		{StatedDate{StatedYear, "1950"}, ""},
		{StatedDate{StatedAround, "1950"}, ""},
		{StatedDate{StatedUnknown, ""}, ""},
	} {
		if got := readPerson(t, fx, addRelative(t, fx, "Someone", tc.birth).Id).Person.Age; got != tc.want {
			t.Errorf("born %+v: age %q, want %q", tc.birth, got, tc.want)
		}
	}
}

func TestInviteClaimsOfferOnlyPeopleKnownToBeAdults(t *testing.T) {
	fx := setupResultsFixture(t)
	eighteenYearsAgo := time.Now().UTC().AddDate(-18, 0, 0).Format("2006")
	addRelative(t, fx, "Undated", StatedDate{Kind: StatedUnknown})
	addRelative(t, fx, "Nearly", StatedDate{StatedYear, eighteenYearsAgo})
	gran := addRelative(t, fx, "Gran", StatedDate{StatedAround, "1950"})

	vbolt.WithReadTx(fx.db, func(tx *vbolt.Tx) {
		// The last day of the year, when someone born that year may still be 17.
		now := time.Date(time.Now().UTC().Year(), 12, 30, 0, 0, 0, 0, time.UTC)
		people := claimablePeople(tx, fx.familyId, now)
		if len(people) != 1 || people[0].Id != gran.Id {
			t.Errorf("claimable = %+v, want only Gran", people)
		}
	})
}

func TestNoPromptsWithoutABirthday(t *testing.T) {
	fx := setupResultsFixture(t)
	year := time.Now().UTC().AddDate(-6, 0, 0).Format("2006")
	measured := exactRecordTime(time.Date(2022, 1, 1, 0, 0, 0, 0, time.UTC), SourceFamily)
	for _, birth := range []StatedDate{{Kind: StatedUnknown}, {StatedYear, year}} {
		child := addRelative(t, fx, "Kid", birth)
		if _, err := callAs(t, fx, AddGrowthData, AddGrowthDataRequest{
			PersonId: child.Id, MeasurementType: "height", Value: 100, Unit: "cm", RecordTime: &measured,
		}); err != nil {
			t.Fatal(err)
		}
		// Every day of a year, so a made-up birthday has nowhere to hide.
		for d := time.Date(2027, 1, 1, 0, 0, 0, 0, time.UTC); d.Year() == 2027; d = d.AddDate(0, 0, 7) {
			resp, err := callAs(t, fx, GetDashboard, GetDashboardRequest{Today: dayOf(d)})
			if err != nil {
				t.Fatal(err)
			}
			for _, nudge := range resp.Nudges {
				if nudge.PersonId == child.Id {
					t.Fatalf("born %+v, on %s: %+v", birth, dayOf(d), nudge)
				}
			}
		}
	}
}

func TestInterviewsListUndatedPeopleLastAndClaimNoAge(t *testing.T) {
	fx := setupResultsFixture(t)
	undated := addRelative(t, fx, "Undated", StatedDate{Kind: StatedUnknown})
	gran := addRelative(t, fx, "Gran", StatedDate{StatedYear, "1950"})
	kid := addRelative(t, fx, "Kid", StatedDate{StatedYear, time.Now().UTC().AddDate(-6, 0, 0).Format("2006")})

	resp, err := callAs(t, fx, GetFamilyInterviews, GetFamilyInterviewsRequest{})
	if err != nil {
		t.Fatal(err)
	}
	rows := map[int]FamilyInterviewRow{}
	for _, row := range resp.People {
		rows[row.Person.Id] = row
	}
	if !rows[kid.Id].Child || rows[gran.Id].Child || rows[undated.Id].Child {
		t.Errorf("child flags: kid %v gran %v undated %v", rows[kid.Id].Child, rows[gran.Id].Child, rows[undated.Id].Child)
	}
	n := len(resp.People)
	if resp.People[n-1].Person.Id != undated.Id || resp.People[n-2].Person.Id != gran.Id {
		t.Errorf("order ends %s, %s; want Gran then Undated", resp.People[n-2].Person.Name, resp.People[n-1].Person.Name)
	}

	day := time.Date(2026, 6, 1, 0, 0, 0, 0, time.UTC)
	if got := renderQuestion("What's best about being {age}?", undated, day); got != "What's best about being this age?" {
		t.Errorf("question = %q", got)
	}
	if got := renderQuestion("What's best about being {age}?", gran, day); got != "What's best about being about 76?" {
		t.Errorf("question = %q", got)
	}
}

func TestThePublicPageShowsNoAgeForAnIncompleteBirthDate(t *testing.T) {
	fx := setupResultsFixture(t)
	settings := basicFamilyPage(fx)
	settings.PhotoIds = nil
	settings.Members = []FamilyPageMemberSettings{{PersonId: fx.alice.Id, ShowAge: true}}
	if _, err := fx.publishFamilyPage(t, fx.owner, settings); err != nil {
		t.Fatal(err)
	}
	age := func() *int {
		resp, err := fx.readFamilyPage(settings.Slug)
		if err != nil {
			t.Fatal(err)
		}
		return resp.Page.Members[0].AgeYears
	}
	if age() == nil {
		t.Fatal("a full birthday should show an age")
	}
	// The page was published while the birthday was full.
	if _, err := callAs(t, fx, UpdatePerson, UpdatePersonRequest{
		Id: fx.alice.Id, Name: "Alice", StatedBirth: &StatedDate{StatedYear, "2014"},
	}); err != nil {
		t.Fatal(err)
	}
	if got := age(); got != nil {
		t.Errorf("age = %d after the birthday became a year", *got)
	}
}

func TestPhotosAndMomentsFollowTheBirthDateTheyAreDatedBy(t *testing.T) {
	fx := setupResultsFixture(t)
	gran := addRelative(t, fx, "Gran", StatedDate{StatedAround, "1950"})
	moment, err := callAs(t, fx, AddMilestone, AddMilestoneRequest{
		PersonId: gran.Id, Description: "Moved to the farm", Category: "other", RecordTime: ageOf(gran, 7, 0),
	})
	if err != nil {
		t.Fatal(err)
	}
	photo := fx.addPhoto(t, fx.familyId, "gran.jpg")
	if _, err := callAs(t, fx, UpdatePhoto, UpdatePhotoRequest{Id: photo.Id, RecordTime: ageOf(gran, 7, 0)}); err != nil {
		t.Fatal(err)
	}

	check := func(birth StatedDate, start, end string, estimated bool) {
		t.Helper()
		gotMoment, err := callAs(t, fx, GetMilestone, GetMilestoneRequest{Id: moment.Milestone.Id})
		if err != nil {
			t.Fatal(err)
		}
		gotPhoto, err := callAs(t, fx, GetPhoto, GetPhotoRequest{Id: photo.Id})
		if err != nil {
			t.Fatal(err)
		}
		for name, rt := range map[string]RecordTime{"moment": gotMoment.Milestone.RecordTime, "photo": gotPhoto.Image.RecordTime} {
			if rt.Start != start || rt.End != end || rt.RangeEstimated != estimated || rt.AgeYears != 7 || rt.Estimated {
				t.Errorf("born %+v: %s = %+v, want [%s, %s) estimated %v", birth, name, rt, start, end, estimated)
			}
		}
		if at := gotMoment.Milestone.MilestoneDate; start != "" && dayOf(at) != start {
			t.Errorf("born %+v: the moment sorts on %s", birth, dayOf(at))
		}
	}
	check(gran.StatedBirth, "1957-01-01", "1958-12-31", true)

	for _, tc := range []struct {
		birth      StatedDate
		start, end string
	}{
		{StatedDate{StatedMonth, "1951-05"}, "1958-05-01", "1959-05-31"},
		{StatedDate{StatedDay, "1951-05-09"}, "1958-05-09", "1959-05-09"},
		{StatedDate{Kind: StatedUnknown}, "", ""},
		{StatedDate{StatedYear, "1949"}, "1956-01-01", "1957-12-31"},
	} {
		if _, err := callAs(t, fx, UpdatePerson, UpdatePersonRequest{Id: gran.Id, Name: "Gran", Gender: 1, StatedBirth: &tc.birth}); err != nil {
			t.Fatal(err)
		}
		check(tc.birth, tc.start, tc.end, false)
	}
}

func TestAnAgeTheBirthDateCannotReachYetIsRefused(t *testing.T) {
	fx := setupResultsFixture(t)
	kid := addRelative(t, fx, "Kid", StatedDate{StatedYear, time.Now().UTC().AddDate(-6, 0, 0).Format("2006")})
	if _, err := callAs(t, fx, AddMilestone, AddMilestoneRequest{
		PersonId: kid.Id, Description: "Later", Category: "other", RecordTime: ageOf(kid, 8, 0),
	}); err == nil {
		t.Error("an age that can't have happened was accepted")
	}
}

func TestMeasurementsAndInterviewsByAgeAskForAFullBirthday(t *testing.T) {
	fx := setupResultsFixture(t)
	for _, birth := range []StatedDate{{StatedMonth, "1950-05"}, {StatedYear, "1950"}, {StatedAround, "1950"}, {Kind: StatedUnknown}} {
		gran := addRelative(t, fx, "Gran", birth)
		_, growthErr := callAs(t, fx, AddGrowthData, AddGrowthDataRequest{
			PersonId: gran.Id, MeasurementType: "height", Value: 150, Unit: "cm", RecordTime: ageOf(gran, 60, 0),
		})
		_, interviewErr := callAs(t, fx, SaveHistoricalInterview, SaveHistoricalInterviewRequest{PersonId: gran.Id, Interview: HistoricalInterview{
			RecordTime: ageOf(gran, 200, 0), Answers: []ImportAnswer{{Ref: "key:fav-color", Answer: "orange"}},
		}})
		for name, err := range map[string]error{"measurement": growthErr, "interview": interviewErr} {
			if err == nil || err.Error() != "Add a full birthday to date this by age" {
				t.Errorf("born %+v: %s by age: %v", birth, name, err)
			}
		}
	}
}

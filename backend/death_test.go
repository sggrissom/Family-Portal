package backend

import (
	"strings"
	"testing"
	"time"

	"go.hasen.dev/vbolt"
	"go.hasen.dev/vpack"
)

func markDied(t *testing.T, fx resultsFixture, person Person, death StatedDate) Person {
	t.Helper()
	died := true
	resp, err := callAs(t, fx, UpdatePerson, UpdatePersonRequest{
		Id: person.Id, Name: person.Name, Gender: int(person.Gender), StatedBirth: &person.StatedBirth,
		DeathDetails: DeathDetails{Died: &died, StatedDeath: &death},
	})
	if err != nil {
		t.Fatalf("marking %s died %+v: %v", person.Name, death, err)
	}
	return resp.Person
}

func TestADeathIsSavedChangedAndRemoved(t *testing.T) {
	fx := setupResultsFixture(t)
	gran := addRelative(t, fx, "Gran", StatedDate{StatedYear, "1931"})
	if got := readPerson(t, fx, gran.Id).Person; got.Died || got.StatedDeath != (StatedDate{Kind: StatedUnknown}) {
		t.Fatalf("a new person reads as died: %+v", got)
	}
	for _, death := range []StatedDate{
		{Kind: StatedUnknown},
		{StatedDay, "2004-06-09"},
		{StatedMonth, "2004-06"},
		{StatedYear, "2004"},
		{StatedAround, "2004"},
	} {
		markDied(t, fx, gran, death)
		if got := readPerson(t, fx, gran.Id).Person; !got.Died || got.StatedDeath != death {
			t.Errorf("died %+v read back as %v %+v", death, got.Died, got.StatedDeath)
		}
	}

	older, err := callAs(t, fx, UpdatePerson, UpdatePersonRequest{Id: gran.Id, Name: "Grandma", Gender: 1})
	if err != nil || !older.Person.Died || older.Person.StatedDeath != (StatedDate{StatedAround, "2004"}) {
		t.Errorf("after an older client renamed her: %+v, %v", older.Person, err)
	}

	died := false
	resp, err := callAs(t, fx, UpdatePerson, UpdatePersonRequest{
		Id: gran.Id, Name: "Gran", StatedBirth: &gran.StatedBirth, DeathDetails: DeathDetails{Died: &died},
	})
	if err != nil || resp.Person.Died || resp.Person.StatedDeath != (StatedDate{Kind: StatedUnknown}) {
		t.Errorf("after removing the mark: %+v, %v", resp.Person, err)
	}

	died = true
	added, err := callAs(t, fx, AddPerson, AddPersonRequest{
		Name: "Grandad", StatedBirth: &StatedDate{Kind: StatedUnknown},
		DeathDetails: DeathDetails{Died: &died, StatedDeath: &StatedDate{StatedYear, "1990"}},
	})
	if err != nil {
		t.Fatal(err)
	}
	if got := readPerson(t, fx, added.Person.Id).Person; !got.Died || got.StatedDeath.Value != "1990" {
		t.Errorf("added as died: %+v", got)
	}
}

func TestDeathDatesThatMakeNoSense(t *testing.T) {
	fx := setupResultsFixture(t)
	died := true
	save := func(birth, death StatedDate, pregnancy bool) error {
		_, err := callAs(t, fx, AddPerson, AddPersonRequest{
			Name: "Someone", StatedBirth: &birth, IsPregnancy: pregnancy,
			DeathDetails: DeathDetails{Died: &died, StatedDeath: &death},
		})
		return err
	}
	soon := time.Now().UTC().AddDate(0, 2, 0)
	for name, tc := range map[string]struct {
		birth, death StatedDate
		pregnancy    bool
	}{
		"the day before":   {birth: StatedDate{StatedDay, "1931-03-04"}, death: StatedDate{StatedDay, "1931-03-03"}},
		"the month before": {birth: StatedDate{StatedDay, "1931-03-04"}, death: StatedDate{StatedMonth, "1931-02"}},
		"the year before":  {birth: StatedDate{StatedAround, "1931"}, death: StatedDate{StatedYear, "1930"}},
		"still to come":    {birth: StatedDate{StatedYear, "1931"}, death: StatedDate{StatedDay, dayOf(soon)}},
		"the wrong form":   {birth: StatedDate{StatedYear, "1931"}, death: StatedDate{StatedMonth, "1990"}},
		"someone expected": {birth: StatedDate{StatedDay, dayOf(soon)}, death: StatedDate{Kind: StatedUnknown}, pregnancy: true},
	} {
		if err := save(tc.birth, tc.death, tc.pregnancy); err == nil {
			t.Errorf("%s was accepted", name)
		}
	}
	for name, tc := range map[string][2]StatedDate{
		"the same day":   {{StatedDay, "1931-03-04"}, {StatedDay, "1931-03-04"}},
		"the same month": {{StatedDay, "1931-03-04"}, {StatedMonth, "1931-03"}},
		"the same year":  {{StatedMonth, "1931-11"}, {StatedYear, "1931"}},
		"unknown birth":  {{Kind: StatedUnknown}, {StatedYear, "1931"}},
	} {
		if err := save(tc[0], tc[1], false); err != nil {
			t.Errorf("%s was refused: %v", name, err)
		}
	}

	gran := addRelative(t, fx, "Gran", StatedDate{StatedYear, "1931"})
	markDied(t, fx, gran, StatedDate{StatedYear, "2004"})
	if _, err := callAs(t, fx, UpdatePerson, UpdatePersonRequest{
		Id: gran.Id, Name: "Gran", StatedBirth: &StatedDate{StatedYear, "2005"},
	}); err == nil || !strings.Contains(err.Error(), "before") {
		t.Errorf("moving her birth after her death: %v", err)
	}
}

func TestPeopleStoredBeforeDeathsReadAsLiving(t *testing.T) {
	old := Person{Id: 4, FamilyId: 2, Name: "Ada", StatedBirth: StatedDate{StatedYear, "1931"}}
	buf := vpack.NewWriter()
	vpack.Version(7, buf)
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
	PackStatedDate(&old.StatedBirth, buf)

	got := vpack.FromBytes(buf.Data, PackPerson)
	if got == nil || got.Died || got.StatedBirth != old.StatedBirth || got.StatedDeath != (StatedDate{Kind: StatedUnknown}) {
		t.Errorf("decoded %+v", got)
	}
}

func TestAgeStopsAtDeath(t *testing.T) {
	fx := setupResultsFixture(t)
	for _, tc := range []struct {
		birth, death StatedDate
		want         string
	}{
		{StatedDate{StatedDay, "1931-03-04"}, StatedDate{StatedDay, "2004-03-03"}, "72 years"},
		{StatedDate{StatedDay, "1931-03-04"}, StatedDate{StatedDay, "2004-03-04"}, "73 years"},
		{StatedDate{StatedDay, "1931-03-04"}, StatedDate{StatedMonth, "2004-06"}, "73 years"},
		{StatedDate{StatedDay, "1931-03-04"}, StatedDate{StatedYear, "2004"}, "about 73 years"},
		{StatedDate{StatedYear, "1931"}, StatedDate{StatedYear, "2004"}, "about 73 years"},
		{StatedDate{StatedDay, "2001-03-04"}, StatedDate{StatedDay, "2001-08-20"}, "5 months"},
		{StatedDate{StatedYear, "2001"}, StatedDate{StatedYear, "2001"}, ""},
		{StatedDate{StatedDay, "1931-03-04"}, StatedDate{Kind: StatedUnknown}, ""},
		{StatedDate{Kind: StatedUnknown}, StatedDate{StatedYear, "2004"}, ""},
	} {
		person := markDied(t, fx, addRelative(t, fx, "Gran", tc.birth), tc.death)
		if got := readPerson(t, fx, person.Id).Person.Age; got != tc.want || person.Age != tc.want {
			t.Errorf("%s to %s %s: age %q, want %q", tc.birth.Value, tc.death.Kind, tc.death.Value, got, tc.want)
		}
	}
}

func TestNobodyIsPromptedAboutSomeoneWhoHasDied(t *testing.T) {
	fx := setupResultsFixture(t)
	today := time.Now().UTC()
	// A birthday this week, a stale measurement and an unfinished interview.
	birth := StatedDate{StatedDay, dayOf(today.AddDate(-8, 0, 3))}
	kid := addRelative(t, fx, "Kid", birth)
	started := addRelative(t, fx, "Started", birth)
	for _, person := range []Person{kid, started} {
		fx.recordsOf(t, person, dayOf(today.AddDate(-2, 0, 0)))
	}
	interview := fx.startInterview(t, started, dayOf(today.AddDate(-2, 0, 0)), "fav-food").Interview

	prompts := func(person Person) (kinds []string) {
		resp, err := callAs(t, fx, GetDashboard, GetDashboardRequest{Today: dayOf(today)})
		if err != nil {
			t.Fatal(err)
		}
		for _, nudge := range resp.Nudges {
			if nudge.PersonId == person.Id {
				kinds = append(kinds, nudge.Kind)
			}
		}
		return
	}
	due := func(person Person) bool {
		resp, err := callAs(t, fx, GetFamilyInterviews, GetFamilyInterviewsRequest{Today: dayOf(today)})
		if err != nil {
			t.Fatal(err)
		}
		for _, row := range resp.People {
			if row.Person.Id == person.Id {
				return row.Due
			}
		}
		t.Fatalf("%s is missing from interviews", person.Name)
		return false
	}
	if got := prompts(kid); len(got) != 3 || !due(kid) {
		t.Fatalf("before: %v, due %v", got, due(kid))
	}
	if got := prompts(started); len(got) != 3 {
		t.Fatalf("before: %v", got)
	}

	markDied(t, fx, kid, StatedDate{Kind: StatedUnknown})
	markDied(t, fx, started, StatedDate{StatedDay, dayOf(today.AddDate(-1, 0, 0))})
	for _, person := range []Person{kid, started} {
		if got := prompts(person); len(got) != 0 || due(person) {
			t.Errorf("%s still prompts %v, due %v", person.Name, got, due(person))
		}
	}
	if got, err := callAs(t, fx, GetInterview, GetInterviewRequest{Id: interview.Id}); err != nil || got.Interview.Id != interview.Id {
		t.Errorf("the unfinished interview can't be opened: %v", err)
	}
}

func TestNobodyJoiningIsOfferedSomeoneWhoHasDied(t *testing.T) {
	fx := setupResultsFixture(t)
	gran := addRelative(t, fx, "Gran", StatedDate{StatedYear, "1950"})
	claims := func() []InviteClaim {
		code := ""
		vbolt.WithReadTx(fx.db, func(tx *vbolt.Tx) { code = GetFamily(tx, fx.familyId).InviteCode })
		resp, err := callAs(t, fx, GetInviteClaims, GetInviteClaimsRequest{Code: code})
		if err != nil {
			t.Fatal(err)
		}
		return resp.Claims
	}
	if got := claims(); len(got) != 1 || got[0].PersonId != gran.Id {
		t.Fatalf("before: %+v", got)
	}
	markDied(t, fx, gran, StatedDate{Kind: StatedUnknown})
	if got := claims(); len(got) != 0 {
		t.Errorf("claims = %+v", got)
	}
}

func TestRecordsAfterADeathAreKeptWithoutAnAge(t *testing.T) {
	fx := setupResultsFixture(t)
	gran := addRelative(t, fx, "Gran", StatedDate{StatedDay, "1931-03-04"})
	markDied(t, fx, gran, StatedDate{StatedMonth, "2004-06"})

	before := fx.addMilestoneOn(t, gran, "Retired", "first", day("2004-06-30"))
	after := fx.addMilestoneOn(t, gran, "Bench named for her", "first", day("2004-07-01"))
	for id, want := range map[int]int{before.Id: 73*12 + 3, after.Id: -1} {
		resp, err := callAs(t, fx, GetMilestoneMatches, GetMilestoneMatchesRequest{MilestoneId: id})
		if err != nil || resp.AgeMonths != want {
			t.Errorf("moment %d: age %d, want %d (%v)", id, resp.AgeMonths, want, err)
		}
	}

	fx.photoOf(t, "2004-06-01", gran)
	fx.photoOf(t, "2010-06-01", gran)
	insights, err := callAs(t, fx, GetPersonPhotoInsights, GetPersonPhotoInsightsRequest{PersonId: gran.Id})
	if err != nil || len(insights.GrowingUp) != 2 {
		t.Fatalf("growing up = %+v, %v", insights.GrowingUp, err)
	}
	if a, b := insights.GrowingUp[0].AgeMonths, insights.GrowingUp[1].AgeMonths; a != 73*12 || b != -1 {
		t.Errorf("photo ages = %d, %d; want %d, -1", a, b, 73*12)
	}

	person := readPerson(t, fx, gran.Id).Person
	for date, want := range map[string]string{"2004-06-30": "At 73?", "2004-07-01": "At this age?"} {
		if got := renderQuestion("At {age}?", person, day(date)); got != want {
			t.Errorf("on %s the question is %q, want %q", date, got, want)
		}
	}

	markDied(t, fx, gran, StatedDate{Kind: StatedUnknown})
	resp, err := callAs(t, fx, GetMilestoneMatches, GetMilestoneMatchesRequest{MilestoneId: after.Id})
	if err != nil || resp.AgeMonths < 0 {
		t.Errorf("with no date of death, age = %d, %v", resp.AgeMonths, err)
	}
}

func TestSameAgeStopsAtDeath(t *testing.T) {
	fx := setupResultsFixture(t)
	markDied(t, fx, fx.alice, StatedDate{StatedDay, "2019-03-02"})
	for age, want := range map[int]int{60: 3, 72: 2} {
		if got := fx.sameAge(t, GetSameAgeRequest{AgeMonths: &age}); len(got.Rows) != want {
			t.Errorf("at %d months: %v, want %d people", age, rowNames(got), want)
		}
	}
	for _, person := range []Person{fx.bob, fx.carol} {
		markDied(t, fx, person, StatedDate{StatedYear, "2020"})
	}
	if got := fx.sameAge(t, GetSameAgeRequest{}).MaxAgeMonths; got != 81 {
		t.Errorf("oldest age = %d months, want 81", got)
	}
}

func TestADeathLeavesRecordsAndGroupsAlone(t *testing.T) {
	fx := setupResultsFixture(t)
	gran := addRelative(t, fx, "Gran", StatedDate{StatedDay, "1931-03-04"})
	fx.photoOf(t, "2001-11-08", gran)
	fx.recordsOf(t, gran, "2001-11-08")
	read := func() (GetDashboardResponse, GetMemoriesResponse, GetFamilyTimelineResponse) {
		home, err := callAs(t, fx, GetDashboard, GetDashboardRequest{Today: "2026-11-08"})
		if err != nil {
			t.Fatal(err)
		}
		memories, err := callAs(t, fx, GetMemories, GetMemoriesRequest{Today: "2026-11-08", Seed: 1, PersonId: gran.Id, Limit: memoryMaxLimit})
		if err != nil {
			t.Fatal(err)
		}
		timeline, err := callAs(t, fx, GetFamilyTimeline, GetFamilyTimelineRequest{})
		if err != nil {
			t.Fatal(err)
		}
		return home, memories, timeline
	}
	home, memories, timeline := read()
	if len(home.OnThisDay) != 1 || len(memories.Memories) == 0 {
		t.Fatalf("before: %+v, %+v", home.OnThisDay, memories.Memories)
	}
	markDied(t, fx, gran, StatedDate{StatedYear, "2004"})
	homeAfter, memoriesAfter, timelineAfter := read()
	if len(homeAfter.OnThisDay) != 1 || len(homeAfter.OnThisDay[0].Photos) != 1 || len(homeAfter.OnThisDay[0].Milestones) != 1 {
		t.Errorf("on this day = %+v", homeAfter.OnThisDay)
	}
	if len(memoriesAfter.Memories) != len(memories.Memories) {
		t.Errorf("memories went from %d to %d", len(memories.Memories), len(memoriesAfter.Memories))
	}
	for i, item := range timelineAfter.People {
		if was := timeline.People[i]; item.Person.Id != was.Person.Id || item.Person.Extended != was.Person.Extended ||
			len(item.Photos) != len(was.Photos) || len(item.Milestones) != len(was.Milestones) || len(item.GrowthData) != len(was.GrowthData) {
			t.Errorf("%s changed in the timeline", item.Person.Name)
		}
	}
	if resp, err := callAs(t, fx, PreviewInterviewImport, PreviewInterviewImportRequest{
		PersonId: gran.Id, Text: "Age 70\nWhat's your favorite color?\nBlue",
	}); err != nil || len(resp.Proposals) != 1 {
		t.Errorf("importing a past interview: %+v, %v", resp, err)
	}
}

func TestThePublicPageShowsNoAgeForSomeoneWhoHasDied(t *testing.T) {
	fx := setupResultsFixture(t)
	settings := basicFamilyPage(fx)
	settings.Members = []FamilyPageMemberSettings{{PersonId: fx.alice.Id, ShowAge: true}}
	member := func() PublicFamilyPageMember {
		resp, err := fx.readFamilyPage(settings.Slug)
		if err != nil {
			t.Fatal(err)
		}
		return resp.Page.Members[0]
	}
	if _, err := fx.publishFamilyPage(t, fx.owner, settings); err != nil {
		t.Fatal(err)
	}
	if member().AgeYears == nil {
		t.Fatal("a living person should show an age")
	}
	markDied(t, fx, fx.alice, StatedDate{StatedYear, "2020"})
	if got := member().AgeYears; got != nil {
		t.Errorf("the existing page shows age %d", *got)
	}
	resp, err := fx.publishFamilyPage(t, fx.owner, settings)
	if err != nil {
		t.Fatal(err)
	}
	if got := member().AgeYears; got != nil {
		t.Errorf("the republished page shows age %d", *got)
	}
	for _, person := range resp.People {
		if person.Id == fx.alice.Id && person.AgeYears != nil {
			t.Errorf("the editor offers age %d", *person.AgeYears)
		}
	}
}

func TestALinkedHouseholdSeesTheMark(t *testing.T) {
	fx, cleanup := setupFamilyLinkFixture(t)
	defer cleanup()
	appDb = fx.db
	died := true
	death := StatedDate{StatedYear, "2024"}
	if _, err := callProc(t, fx.userA, UpdatePerson, UpdatePersonRequest{
		Id: fx.alice.Id, Name: "Alice", Birthdate: "2018-04-01", DeathDetails: DeathDetails{Died: &died, StatedDeath: &death},
	}); err != nil {
		t.Fatal(err)
	}
	people, err := callProc(t, fx.userB, ListPeople, Empty{})
	if err != nil {
		t.Fatal(err)
	}
	seen := false
	for _, person := range people.People {
		if person.Id == fx.alice.Id {
			seen = person.Died && person.StatedDeath == death
		}
	}
	profile, err := callProc(t, fx.userB, GetPerson, GetPersonRequest{Id: fx.alice.Id})
	if err != nil || !seen || !profile.Person.Died || profile.Person.StatedDeath != death {
		t.Errorf("linked household sees %v, %+v, %v", seen, profile.Person, err)
	}
	died = false
	if _, err := callProc(t, fx.userB, UpdatePerson, UpdatePersonRequest{
		Id: fx.alice.Id, Name: "Alice", Birthdate: "2018-04-01", DeathDetails: DeathDetails{Died: &died},
	}); err == nil {
		t.Error("a linked household removed the mark")
	}
}

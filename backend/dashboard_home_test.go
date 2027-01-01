package backend

import (
	"fmt"
	"slices"
	"strings"
	"testing"
	"time"

	"go.hasen.dev/vbolt"
)

const homeToday = "2026-09-27"

func (fx resultsFixture) home(t *testing.T, user User) GetDashboardResponse {
	t.Helper()
	resp, err := callProc(t, user, GetDashboard, GetDashboardRequest{Today: homeToday})
	if err != nil {
		t.Fatalf("GetDashboard: %v", err)
	}
	return resp
}

func (fx resultsFixture) photoOf(t *testing.T, date string, people ...Person) (photo Image) {
	t.Helper()
	vbolt.WithWriteTx(fx.db, func(tx *vbolt.Tx) {
		photo = Image{
			FamilyId: fx.familyId, OwnerUserId: fx.owner.Id, MimeType: "image/jpeg",
			PhotoDate: day(date), CreatedAt: time.Now(),
		}
		createImage(tx, &photo)
		for _, person := range people {
			AddPersonToPhoto(tx, photo.Id, person.Id, fx.familyId)
		}
		vbolt.TxCommit(tx)
	})
	return
}

func (fx resultsFixture) recordsOf(t *testing.T, person Person, date string) {
	t.Helper()
	vbolt.WithWriteTx(fx.db, func(tx *vbolt.Tx) {
		if _, err := AddMilestoneTx(tx, AddMilestoneRequest{
			PersonId: person.Id, Description: person.Name + " did it", Category: "first", RecordTime: onDay(date),
		}, fx.familyId); err != nil {
			t.Fatal(err)
		}
		if _, err := AddGrowthDataTx(tx, AddGrowthDataRequest{
			PersonId: person.Id, MeasurementType: "height", Value: 90, Unit: "cm", RecordTime: onDay(date),
		}, fx.familyId); err != nil {
			t.Fatal(err)
		}
		vbolt.TxCommit(tx)
	})
}

func photoIdsOf(images []Image) (ids []int) {
	for _, image := range images {
		ids = append(ids, image.Id)
	}
	slices.Sort(ids)
	return
}

func recentPhotoIds(resp GetDashboardResponse) []int {
	var images []Image
	for _, photo := range resp.Recent.Photos {
		images = append(images, photo.Image)
	}
	return photoIdsOf(images)
}

func TestHomesDatedRecordsNeedAnImmediatePerson(t *testing.T) {
	fx := setupResultsFixture(t)
	moveTo(t, fx.owner, fx.familyId, true, fx.bob.Id)

	want := map[string][]int{}
	var bobAlone Image
	for _, date := range []string{"2026-09-20", "2024-09-27"} {
		fx.recordsOf(t, fx.alice, date)
		fx.recordsOf(t, fx.bob, date)
		want[date] = []int{
			fx.photoOf(t, date, fx.alice).Id,
			fx.photoOf(t, date, fx.bob, fx.alice).Id,
			fx.photoOf(t, date).Id,
		}
		bobAlone = fx.photoOf(t, date, fx.bob)
	}

	resp := fx.home(t, fx.owner)
	if got := recentPhotoIds(resp); !slices.Equal(got, want["2026-09-20"]) {
		t.Errorf("recent photos = %v, want %v", got, want["2026-09-20"])
	}
	if got := resp.Recent.Milestones; len(got) != 1 || got[0].PersonId != fx.alice.Id {
		t.Errorf("recent moments = %+v, want only Alice's", got)
	}
	if got := resp.Recent.Growth; len(got) != 1 || got[0].PersonId != fx.alice.Id {
		t.Errorf("recent growth = %+v, want only Alice's", got)
	}
	if len(resp.OnThisDay) != 1 {
		t.Fatalf("on this day = %+v, want one year", resp.OnThisDay)
	}
	year := resp.OnThisDay[0]
	if got := photoIdsOf(year.Photos); !slices.Equal(got, want["2024-09-27"]) {
		t.Errorf("on this day photos = %v, want %v", got, want["2024-09-27"])
	}
	if len(year.Milestones) != 1 || year.Milestones[0].PersonId != fx.alice.Id {
		t.Errorf("on this day moments = %+v, want only Alice's", year.Milestones)
	}

	extended := map[string]bool{}
	for _, person := range resp.People {
		extended[person.Name] = person.Extended
	}
	if got := fmt.Sprint(extended); got != "map[Alice:false Bob:true Carol:false]" {
		t.Errorf("people = %s, want everyone with Bob marked extended", got)
	}

	library, err := callProc(t, fx.owner, ListFamilyPhotos, ListFamilyPhotosRequest{})
	if err != nil {
		t.Fatal(err)
	}
	if !slices.ContainsFunc(library.Photos, func(p PhotoWithPeople) bool { return p.Image.Id == bobAlone.Id }) {
		t.Error("a photo of Bob alone is missing from the photo library")
	}
}

func TestExtendedPeoplesPhotosCannotCrowdOutImmediateOnes(t *testing.T) {
	fx := setupResultsFixture(t)
	moveTo(t, fx.owner, fx.familyId, true, fx.bob.Id)

	recent := fx.photoOf(t, "2026-09-15", fx.alice)
	earlier := fx.photoOf(t, "2024-09-25", fx.alice)
	for range dashboardRecentPhotos {
		fx.photoOf(t, "2026-09-27", fx.bob)
	}
	for range onThisDayPhotos {
		fx.photoOf(t, "2024-09-29", fx.bob)
	}

	resp := fx.home(t, fx.owner)
	if got := recentPhotoIds(resp); !slices.Equal(got, []int{recent.Id}) {
		t.Errorf("recent photos = %v, want only Alice's %d", got, recent.Id)
	}
	if len(resp.OnThisDay) != 1 || !slices.Equal(photoIdsOf(resp.OnThisDay[0].Photos), []int{earlier.Id}) {
		t.Errorf("on this day = %+v, want only Alice's photo %d", resp.OnThisDay, earlier.Id)
	}
}

func TestHomeShowsSeasonsWithAnImmediateDancerOrNoneYet(t *testing.T) {
	fx := setupResultsFixture(t)
	seasonsOnHome := func() (ids []int) {
		for _, entry := range fx.home(t, fx.owner).Seasons {
			ids = append(ids, entry.Season.Id)
		}
		return
	}
	// "Rise Up" has Alice and Bob; last year's season has only Alice.
	both := []int{fx.otherSeason.Id, fx.season.Id}

	moveTo(t, fx.owner, fx.familyId, true, fx.alice.Id)
	if got := seasonsOnHome(); !slices.Equal(got, []int{fx.season.Id}) {
		t.Errorf("with only Bob immediate: seasons = %v, want %d", got, fx.season.Id)
	}
	moveTo(t, fx.owner, fx.familyId, true, fx.bob.Id)
	if got := seasonsOnHome(); len(got) != 0 {
		t.Errorf("with no immediate dancer: seasons = %v, want none", got)
	}
	empty := fx.createEntry(t, fx.season.Id, CreateEntryRequest{Name: "New routine", Format: "group"})
	if got := seasonsOnHome(); len(got) != 0 {
		t.Errorf("an empty routine beside %d's brought back seasons %v", empty.Id, got)
	}
	vbolt.WithWriteTx(fx.db, func(tx *vbolt.Tx) {
		for _, entry := range []Entry{fx.entry, fx.otherEntry} {
			if err := setEntryRosterTx(tx, entry, []int{}, nil); err != nil {
				t.Fatal(err)
			}
		}
		vbolt.TxCommit(tx)
	})
	if got := seasonsOnHome(); !slices.Equal(got, both) {
		t.Errorf("with no dancers yet: seasons = %v, want %v", got, both)
	}

	fx.createEntry(t, fx.season.Id, CreateEntryRequest{Name: "Duet", Format: "duo", PersonIds: []int{fx.alice.Id}})
	if got := seasonsOnHome(); slices.Contains(got, fx.season.Id) {
		t.Fatalf("seasons = %v, want %d hidden", got, fx.season.Id)
	}
	activities, err := callProc(t, fx.owner, GetActivitiesHome, GetActivitiesHomeRequest{FamilyId: fx.familyId})
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(fmt.Sprintf("%+v", activities), fx.season.Name) {
		t.Error("the season hidden from Home is missing from Activities")
	}
}

func TestPromptsAreAboutImmediatePeople(t *testing.T) {
	fx := setupResultsFixture(t)
	fx.recordsOf(t, fx.alice, "2025-01-10")
	fx.recordsOf(t, fx.bob, "2025-01-10")
	moveTo(t, fx.owner, fx.familyId, true, fx.bob.Id, fx.carol.Id)

	// Everyone in the fixture was born on March 2.
	resp, err := callProc(t, fx.owner, GetDashboard, GetDashboardRequest{Today: "2026-02-27"})
	if err != nil {
		t.Fatal(err)
	}
	kinds := map[string]bool{}
	for _, nudge := range resp.Nudges {
		kinds[nudge.Kind] = true
		if nudge.PersonId != fx.alice.Id {
			t.Errorf("prompt %q is not about Alice", nudge.Text)
		}
	}
	if !kinds["birthday"] || !kinds["measure"] {
		t.Errorf("prompts = %+v, want Alice's birthday and measurement", resp.Nudges)
	}
}

func TestFacesToReviewCountsOnlyPhotosThatBelongOnHome(t *testing.T) {
	fx := setupResultsFixture(t)
	moveTo(t, fx.owner, fx.familyId, true, fx.bob.Id)
	photos := []Image{
		fx.photoOf(t, "2026-09-20", fx.bob),
		fx.photoOf(t, "2026-09-20", fx.bob, fx.alice),
		fx.photoOf(t, "2026-09-20"),
	}
	vbolt.WithWriteTx(fx.db, func(tx *vbolt.Tx) {
		for _, photo := range photos {
			writeFace(tx, &PhotoFace{Id: vbolt.NextIntId(tx, PhotoFaceBkt), PhotoId: photo.Id, FamilyId: fx.familyId})
		}
		if got := photosWithFacesToReview(tx, fx.owner, ImmediatePeople(tx, fx.owner)); got != 2 {
			t.Errorf("photos with faces to review = %d, want the group photo and the untagged one", got)
		}
	})
}

func TestAnUntaggedPhotoBelongsToThePeopleOfWhatItIsAttachedTo(t *testing.T) {
	fx := setupResultsFixture(t)
	moveTo(t, fx.owner, fx.familyId, true, fx.bob.Id)

	routineOf := func(name string, people ...int) Entry {
		return fx.createEntry(t, fx.season.Id, CreateEntryRequest{Name: name, Format: "group", PersonIds: people})
	}
	recital := fx.createEvent(t, fx.season.Id, "Recital", "", "2026-09-19")
	bobsTurn := fx.createAppearance(t, recital.Id, routineOf("Solo", fx.bob.Id).Id, "")
	showcase := fx.createEvent(t, fx.season.Id, "Showcase", "", "2026-09-20")
	fx.createAppearance(t, showcase.Id, routineOf("Opening", fx.bob.Id).Id, "")
	duet := fx.createAppearance(t, showcase.Id, routineOf("Duet", fx.bob.Id, fx.alice.Id).Id, "")
	notCast := fx.createAppearance(t, recital.Id, routineOf("Finale").Id, "")
	upcoming := fx.createEvent(t, fx.season.Id, "Gala", "", "2026-09-21")

	toMoment := func(person Person) func(*vbolt.Tx, Image) error {
		return func(tx *vbolt.Tx, photo Image) error {
			moment, err := AddMilestoneTx(tx, AddMilestoneRequest{
				PersonId: person.Id, Description: "Bowed", Category: "first", RecordTime: onDay("2026-09-20"),
			}, fx.familyId)
			if err != nil {
				return err
			}
			return addPhotoToMilestone(tx, moment.Id, photo.Id, fx.familyId)
		}
	}
	toEvent := func(event Event) func(*vbolt.Tx, Image) error {
		return func(tx *vbolt.Tx, photo Image) error {
			return setEventPhotosTx(tx, event, append(GetEventPhotoIds(tx, event.Id), photo.Id))
		}
	}
	toPerformance := func(appearance Appearance) func(*vbolt.Tx, Image) error {
		return func(tx *vbolt.Tx, photo Image) error {
			return setAppearancePhotosTx(tx, appearance, append(GetAppearancePhotoIds(tx, appearance.Id), photo.Id))
		}
	}
	type attach = func(*vbolt.Tx, Image) error

	shown := map[int]bool{}
	names := map[int]string{}
	belonging := 0
	for i, c := range []struct {
		name     string
		tagged   []Person
		attachTo []attach
		shown    bool
	}{
		{"attached to nothing", nil, nil, true},
		{"Bob's moment", nil, []attach{toMoment(fx.bob)}, false},
		{"Alice's moment", nil, []attach{toMoment(fx.alice)}, true},
		{"Bob's performance", nil, []attach{toPerformance(bobsTurn)}, false},
		{"Bob and Alice's performance", nil, []attach{toPerformance(duet)}, true},
		{"a performance with no dancers", nil, []attach{toPerformance(notCast)}, true},
		{"an event only Bob dances in", nil, []attach{toEvent(recital)}, false},
		{"an event Alice dances in too", nil, []attach{toEvent(showcase)}, true},
		{"an event with no dancers yet", nil, []attach{toEvent(upcoming)}, true},
		{"Bob's moment and Alice's", nil, []attach{toMoment(fx.bob), toMoment(fx.alice)}, true},
		{"Alice tagged at Bob's event", []Person{fx.alice}, []attach{toEvent(recital)}, true},
		{"Bob tagged in Alice's moment", []Person{fx.bob}, []attach{toMoment(fx.alice)}, false},
	} {
		for _, date := range []string{"2026-09-20", fmt.Sprintf("%d-09-27", 2025-i)} {
			photo := fx.photoOf(t, date, c.tagged...)
			vbolt.WithWriteTx(fx.db, func(tx *vbolt.Tx) {
				for _, attachPhoto := range c.attachTo {
					if err := attachPhoto(tx, photo); err != nil {
						t.Fatalf("%s: %v", c.name, err)
					}
				}
				writeFace(tx, &PhotoFace{Id: vbolt.NextIntId(tx, PhotoFaceBkt), PhotoId: photo.Id, FamilyId: fx.familyId})
				vbolt.TxCommit(tx)
			})
			names[photo.Id], shown[photo.Id] = c.name+" on "+date, c.shown
			if c.shown {
				belonging++
			}
		}
	}

	resp := fx.home(t, fx.owner)
	got := recentPhotoIds(resp)
	for _, year := range resp.OnThisDay {
		got = append(got, photoIdsOf(year.Photos)...)
	}
	for id, name := range names {
		if onHome := slices.Contains(got, id); onHome != shown[id] {
			t.Errorf("%s: on Home = %v, want %v", name, onHome, shown[id])
		}
	}
	vbolt.WithReadTx(fx.db, func(tx *vbolt.Tx) {
		if got := photosWithFacesToReview(tx, fx.owner, ImmediatePeople(tx, fx.owner)); got != belonging {
			t.Errorf("photos with faces to review = %d, want the %d that belong on Home", got, belonging)
		}
	})
}

func TestOnlySomeoneWhoCanMovePeopleIsAskedToChoose(t *testing.T) {
	fx := setupResultsFixture(t)
	helper := fx.member(t, "helper@example.com", AccessContribute).owner

	if !fx.home(t, fx.owner).CanChoosePeople {
		t.Error("the household's admin cannot choose who appears")
	}
	// The helper is an admin only of their own household, which has nobody in it.
	resp := fx.home(t, helper)
	if len(resp.People) != 3 {
		t.Fatalf("helper sees %d people, want the 3 in the household they help with", len(resp.People))
	}
	if resp.CanChoosePeople {
		t.Error("a helper who can move nobody is asked to choose")
	}
}

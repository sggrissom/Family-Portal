package backend

import (
	"errors"
	"reflect"
	"slices"
	"testing"

	"go.hasen.dev/vbolt"
)

type highlightsFixture struct {
	resultsFixture
	appearance Appearance
	video      Image
	song       VideoClip
	solo       VideoClip
	bow        VideoClip
}

func setupHighlightsFixture(t *testing.T) highlightsFixture {
	t.Helper()
	fx := highlightsFixture{resultsFixture: setupResultsFixture(t)}
	fx.appearance = fx.newAppearance(t)
	fx.video = fx.addReadyVideo(t, "show.mov", 120_000)
	fx.attachPhotos(t, fx.appearance.Id, fx.video.Id)
	fx.song = fx.createClip(t, CreateVideoClipRequest{VideoId: fx.video.Id, StartMs: 10_000, EndMs: 60_000, PosterMs: 20_000, Title: "The song", PersonIds: []int{fx.alice.Id, fx.bob.Id}})
	fx.solo = fx.createClip(t, CreateVideoClipRequest{VideoId: fx.video.Id, StartMs: 30_000, EndMs: 40_000, PosterMs: 35_000, Title: "Solo", PersonIds: []int{fx.alice.Id}})
	fx.bow = fx.createClip(t, CreateVideoClipRequest{VideoId: fx.video.Id, StartMs: 70_000, EndMs: 75_000, PosterMs: 72_000, Title: "Bow"})
	return fx
}

func (fx resultsFixture) eventHighlights(t *testing.T, eventId int) EventHighlightsResponse {
	t.Helper()
	resp, err := callAs(t, fx, GetEventHighlights, EventHighlightsRequest{EventId: eventId})
	if err != nil {
		t.Fatalf("GetEventHighlights(%d) error = %v", eventId, err)
	}
	return resp
}

func (fx resultsFixture) setHighlights(t *testing.T, eventId, personId, revision int, clipIds ...int) EventHighlightSet {
	t.Helper()
	resp, err := callAs(t, fx, SetHighlights, SetHighlightsRequest{EventId: eventId, PersonId: personId, Revision: revision, ClipIds: clipIds})
	if err != nil {
		t.Fatalf("SetHighlights(person %d, %v) error = %v", personId, clipIds, err)
	}
	return resp.Highlights
}

// otherFamily is a second family in the same database, with its own Alice.
func (fx resultsFixture) otherFamily(t *testing.T) resultsFixture {
	t.Helper()
	other := fx.member(t, "other-family@example.com", AccessNone)
	other.familyId = other.owner.FamilyId
	vbolt.WithWriteTx(fx.db, func(tx *vbolt.Tx) {
		var err error
		if other.alice, err = AddPersonTx(tx, AddPersonRequest{Name: "Alice", Birthdate: "2015-01-01"}, other.familyId); err != nil {
			t.Fatalf("AddPersonTx() error = %v", err)
		}
		vbolt.TxCommit(tx)
	})
	return other
}

func clipIdsOf(clips []VideoClip) []int {
	ids := []int{}
	for _, clip := range clips {
		ids = append(ids, clip.Id)
	}
	return ids
}

func (r EventHighlightsResponse) person(personId int) (EventHighlightSet, bool) {
	for _, set := range r.People {
		if set.PersonId == personId {
			return set, true
		}
	}
	return EventHighlightSet{}, false
}

func TestHighlightsAreSetInTheGivenOrderAndRead(t *testing.T) {
	fx := setupHighlightsFixture(t)

	saved := fx.setHighlights(t, fx.event.Id, fx.alice.Id, 0, fx.solo.Id, fx.song.Id)
	if saved.PersonId != fx.alice.Id || saved.Revision != 1 || !reflect.DeepEqual(clipIdsOf(saved.Clips), []int{fx.solo.Id, fx.song.Id}) {
		t.Fatalf("saved = %+v", saved)
	}
	fx.setHighlights(t, fx.event.Id, 0, 0, fx.song.Id, fx.bow.Id)

	resp := fx.eventHighlights(t, fx.event.Id)
	if resp.Show.PersonId != 0 || !reflect.DeepEqual(clipIdsOf(resp.Show.Clips), []int{fx.song.Id, fx.bow.Id}) {
		t.Fatalf("show's highlights = %+v", resp.Show)
	}
	alice, ok := resp.person(fx.alice.Id)
	if !ok || alice.Name != "Alice" || alice.Revision != 1 || !reflect.DeepEqual(clipIdsOf(alice.Clips), []int{fx.solo.Id, fx.song.Id}) {
		t.Fatalf("Alice's highlights = %+v", alice)
	}
	if alice.Clips[0].Title != "Solo" || alice.Clips[0].PosterMs != 35_000 || len(alice.Clips[0].People) != 1 {
		t.Fatalf("Alice's first clip lacks its details: %+v", alice.Clips[0])
	}
	bob, ok := resp.person(fx.bob.Id)
	if !ok || bob.Revision != 0 || len(bob.Clips) != 0 {
		t.Fatalf("Bob's highlights = %+v, want an empty set listed for a cast member", bob)
	}
	if _, ok := resp.person(fx.carol.Id); ok {
		t.Fatal("Carol isn't in the event's cast but has highlights listed")
	}
	if !reflect.DeepEqual(clipIdsOf(resp.Clips), []int{fx.song.Id, fx.solo.Id, fx.bow.Id}) {
		t.Fatalf("event clips = %v, want every performance clip in time order", clipIdsOf(resp.Clips))
	}
}

func TestHighlightsAreReorderedAndClearedToNone(t *testing.T) {
	fx := setupHighlightsFixture(t)
	first := fx.setHighlights(t, fx.event.Id, fx.alice.Id, 0, fx.song.Id, fx.solo.Id)

	reordered := fx.setHighlights(t, fx.event.Id, fx.alice.Id, first.Revision, fx.solo.Id, fx.song.Id, fx.solo.Id)
	if reordered.Revision != 2 || !reflect.DeepEqual(clipIdsOf(reordered.Clips), []int{fx.solo.Id, fx.song.Id}) {
		t.Fatalf("reordered = %+v, want the new order once each at revision 2", reordered)
	}

	cleared := fx.setHighlights(t, fx.event.Id, fx.alice.Id, reordered.Revision)
	if cleared.Revision != 3 || len(cleared.Clips) != 0 {
		t.Fatalf("cleared = %+v, want none at revision 3", cleared)
	}
	alice, _ := fx.eventHighlights(t, fx.event.Id).person(fx.alice.Id)
	if alice.Revision != 3 || len(alice.Clips) != 0 {
		t.Fatalf("Alice's highlights after clearing = %+v, want none at revision 3", alice)
	}

	again := fx.setHighlights(t, fx.event.Id, fx.alice.Id, alice.Revision, fx.bow.Id)
	if again.Revision != 4 || !reflect.DeepEqual(clipIdsOf(again.Clips), []int{fx.bow.Id}) {
		t.Fatalf("set after clearing = %+v", again)
	}
}

func TestAStaleEditIsRefusedAfterASetIsClearedAndRefilled(t *testing.T) {
	fx := setupHighlightsFixture(t)
	first := fx.setHighlights(t, fx.event.Id, 0, 0, fx.song.Id)
	opened := fx.eventHighlights(t, fx.event.Id).Show

	cleared := fx.setHighlights(t, fx.event.Id, 0, first.Revision)
	fx.setHighlights(t, fx.event.Id, 0, cleared.Revision, fx.solo.Id)

	_, err := callAs(t, fx.resultsFixture, SetHighlights, SetHighlightsRequest{EventId: fx.event.Id, Revision: opened.Revision, ClipIds: []int{fx.bow.Id}})
	if !errors.Is(err, ErrHighlightsChanged) {
		t.Fatalf("stale edit after clear and refill: err = %v, want ErrHighlightsChanged", err)
	}
}

func TestAStaleEditIsRefusedAfterTheLastClipIsDeletedAndTheSetRefilled(t *testing.T) {
	fx := setupHighlightsFixture(t)
	fx.setHighlights(t, fx.event.Id, 0, 0, fx.bow.Id)
	opened := fx.eventHighlights(t, fx.event.Id).Show

	bow := fx.currentClip(t, fx.bow.Id)
	if _, err := callAs(t, fx.resultsFixture, DeleteVideoClip, DeleteVideoClipRequest{Id: bow.Id, Revision: bow.Revision}); err != nil {
		t.Fatal(err)
	}
	emptied := fx.eventHighlights(t, fx.event.Id).Show
	fx.setHighlights(t, fx.event.Id, 0, emptied.Revision, fx.song.Id)

	_, err := callAs(t, fx.resultsFixture, SetHighlights, SetHighlightsRequest{EventId: fx.event.Id, Revision: opened.Revision, ClipIds: []int{fx.solo.Id}})
	if !errors.Is(err, ErrHighlightsChanged) {
		t.Fatalf("stale edit after the clip was deleted and the set refilled: err = %v, want ErrHighlightsChanged", err)
	}
}

func TestHighlightsHoldOnlyThisEventsPerformanceClips(t *testing.T) {
	fx := setupHighlightsFixture(t)

	eventVideo := fx.addReadyVideo(t, "lobby.mov", 30_000)
	if _, err := callAs(t, fx.resultsFixture, SetEventPhotos, SetEventPhotosRequest{EventId: fx.event.Id, PhotoIds: []int{eventVideo.Id}}); err != nil {
		t.Fatalf("SetEventPhotos() error = %v", err)
	}
	lobby := fx.createClip(t, CreateVideoClipRequest{VideoId: eventVideo.Id, StartMs: 0, EndMs: 5_000, PosterMs: 1_000})

	otherEvent := fx.createEvent(t, fx.season.Id, "Spring show", "Studio", "2026-04-01")
	otherAppearance := fx.createAppearance(t, otherEvent.Id, fx.entry.Id, "")
	otherVideo := fx.addReadyVideo(t, "spring.mov", 30_000)
	fx.attachPhotos(t, otherAppearance.Id, otherVideo.Id)
	spring := fx.createClip(t, CreateVideoClipRequest{VideoId: otherVideo.Id, StartMs: 0, EndMs: 5_000, PosterMs: 1_000})

	stranger := fx.otherFamily(t)
	strangerVideo := stranger.addReadyVideo(t, "theirs.mov", 30_000)
	theirs := stranger.createClip(t, CreateVideoClipRequest{VideoId: strangerVideo.Id, StartMs: 0, EndMs: 5_000, PosterMs: 1_000})

	for name, clipId := range map[string]int{
		"an event-level video's clip": lobby.Id,
		"another event's clip":        spring.Id,
		"another family's clip":       theirs.Id,
		"a clip that doesn't exist":   999_999,
	} {
		_, err := callAs(t, fx.resultsFixture, SetHighlights, SetHighlightsRequest{EventId: fx.event.Id, PersonId: 0, ClipIds: []int{fx.song.Id, clipId}})
		if !errors.Is(err, ErrHighlightClipNotHere) {
			t.Errorf("%s: err = %v, want ErrHighlightClipNotHere", name, err)
		}
	}
	if show := fx.eventHighlights(t, fx.event.Id).Show; len(show.Clips) != 0 {
		t.Fatalf("a refused set was saved: %+v", show)
	}
	if ids := clipIdsOf(fx.eventHighlights(t, fx.event.Id).Clips); slices.Contains(ids, lobby.Id) || slices.Contains(ids, spring.Id) {
		t.Fatalf("event clips offer %v, want only performance clips", ids)
	}
}

func TestPersonHighlightsNeedThePersonInTheCast(t *testing.T) {
	fx := setupHighlightsFixture(t)
	_, err := callAs(t, fx.resultsFixture, SetHighlights, SetHighlightsRequest{EventId: fx.event.Id, PersonId: fx.carol.Id, ClipIds: []int{fx.bow.Id}})
	if !errors.Is(err, ErrHighlightPersonNotInCast) {
		t.Fatalf("Carol's highlights: err = %v, want ErrHighlightPersonNotInCast", err)
	}
	stranger := fx.otherFamily(t)
	_, err = callAs(t, fx.resultsFixture, SetHighlights, SetHighlightsRequest{EventId: fx.event.Id, PersonId: stranger.alice.Id, ClipIds: []int{fx.bow.Id}})
	if !errors.Is(err, ErrHighlightPersonNotInCast) {
		t.Fatalf("another family's person: err = %v, want ErrHighlightPersonNotInCast", err)
	}
	fx.setHighlights(t, fx.event.Id, fx.bob.Id, 0, fx.bow.Id)
}

func TestHighlightsNeedEditAccessToChange(t *testing.T) {
	fx := setupHighlightsFixture(t)
	fx.setHighlights(t, fx.event.Id, 0, 0, fx.song.Id)

	viewer := fx.member(t, "viewer@example.com", AccessView)
	if show := viewer.eventHighlights(t, fx.event.Id).Show; !reflect.DeepEqual(clipIdsOf(show.Clips), []int{fx.song.Id}) {
		t.Fatalf("view-only member reads %+v", show)
	}
	if _, err := callAs(t, viewer, SetHighlights, SetHighlightsRequest{EventId: fx.event.Id, Revision: 1, ClipIds: []int{fx.bow.Id}}); !errors.Is(err, ErrEventNotFound) {
		t.Fatalf("view-only member's edit: err = %v, want ErrEventNotFound", err)
	}

	outsider := fx.member(t, "outsider@example.com", AccessNone)
	if _, err := callAs(t, outsider, GetEventHighlights, EventHighlightsRequest{EventId: fx.event.Id}); !errors.Is(err, ErrEventNotFound) {
		t.Fatalf("outsider's read: err = %v, want ErrEventNotFound", err)
	}

	contributor := fx.member(t, "editor@example.com", AccessContribute)
	contributor.setHighlights(t, fx.event.Id, 0, 1, fx.bow.Id)
}

func TestStaleHighlightEditsAreRefused(t *testing.T) {
	fx := setupHighlightsFixture(t)
	opened := fx.eventHighlights(t, fx.event.Id).Show
	fx.setHighlights(t, fx.event.Id, 0, opened.Revision, fx.song.Id)

	_, err := callAs(t, fx.resultsFixture, SetHighlights, SetHighlightsRequest{EventId: fx.event.Id, Revision: opened.Revision, ClipIds: []int{fx.bow.Id}})
	if !errors.Is(err, ErrHighlightsChanged) {
		t.Fatalf("stale edit: err = %v, want ErrHighlightsChanged", err)
	}
	if show := fx.eventHighlights(t, fx.event.Id).Show; !reflect.DeepEqual(clipIdsOf(show.Clips), []int{fx.song.Id}) {
		t.Fatalf("stale edit changed the set: %+v", show)
	}
}

func (fx resultsFixture) storedHighlightSets(t *testing.T) map[int][]int {
	t.Helper()
	sets := map[int][]int{}
	vbolt.WithReadTx(fx.db, func(tx *vbolt.Tx) {
		for _, set := range readByTerm(tx, HighlightSetByFamilyIndex, HighlightSetBkt, fx.familyId) {
			sets[set.PersonId] = set.ClipIds
		}
	})
	return sets
}

func TestDeletingAClipDropsItFromEverySet(t *testing.T) {
	fx := setupHighlightsFixture(t)
	fx.setHighlights(t, fx.event.Id, fx.alice.Id, 0, fx.solo.Id, fx.song.Id)
	fx.setHighlights(t, fx.event.Id, 0, 0, fx.song.Id)

	if _, err := callAs(t, fx.resultsFixture, DeleteVideoClip, DeleteVideoClipRequest{Id: fx.song.Id, Revision: fx.song.Revision}); err != nil {
		t.Fatalf("DeleteVideoClip() error = %v", err)
	}

	want := map[int][]int{0: {}, fx.alice.Id: {fx.solo.Id}}
	if got := fx.storedHighlightSets(t); !reflect.DeepEqual(got, want) {
		t.Fatalf("sets after deleting the song = %v, want %v", got, want)
	}
	resp := fx.eventHighlights(t, fx.event.Id)
	if resp.Show.Revision != 2 || len(resp.Show.Clips) != 0 {
		t.Fatalf("show's highlights = %+v, want none at revision 2", resp.Show)
	}
	if alice, _ := resp.person(fx.alice.Id); !reflect.DeepEqual(clipIdsOf(alice.Clips), []int{fx.solo.Id}) {
		t.Fatalf("Alice's highlights = %+v", alice)
	}
}

func TestDeletingAVideoDropsItsClipsFromSets(t *testing.T) {
	fx := setupHighlightsFixture(t)
	fx.setHighlights(t, fx.event.Id, fx.alice.Id, 0, fx.solo.Id)
	fx.setHighlights(t, fx.event.Id, 0, 0, fx.song.Id, fx.bow.Id)

	if _, err := callAs(t, fx.resultsFixture, DeletePhoto, DeletePhotoRequest{Id: fx.video.Id}); err != nil {
		t.Fatalf("DeletePhoto() error = %v", err)
	}
	want := map[int][]int{0: {}, fx.alice.Id: {}}
	if got := fx.storedHighlightSets(t); !reflect.DeepEqual(got, want) {
		t.Fatalf("sets after deleting the video = %v, want %v, emptied", got, want)
	}
}

func TestDeletingAPersonDeletesTheirSets(t *testing.T) {
	fx := setupHighlightsFixture(t)
	fx.setHighlights(t, fx.event.Id, fx.alice.Id, 0, fx.solo.Id)
	fx.setHighlights(t, fx.event.Id, 0, 0, fx.song.Id)

	if _, err := callAs(t, fx.resultsFixture, DeletePerson, PersonDeletionRequest{PersonId: fx.alice.Id}); err != nil {
		t.Fatalf("DeletePerson() error = %v", err)
	}
	want := map[int][]int{0: {fx.song.Id}}
	if got := fx.storedHighlightSets(t); !reflect.DeepEqual(got, want) {
		t.Fatalf("sets after deleting Alice = %v, want %v", got, want)
	}
}

func TestDeletingAnEventDeletesItsSets(t *testing.T) {
	fx := setupHighlightsFixture(t)
	fx.setHighlights(t, fx.event.Id, fx.alice.Id, 0, fx.solo.Id)
	fx.setHighlights(t, fx.event.Id, 0, 0, fx.song.Id)

	if _, err := callAs(t, fx.resultsFixture, DeleteEvent, EventIdRequest{Id: fx.event.Id}); err != nil {
		t.Fatalf("DeleteEvent() error = %v", err)
	}
	if got := fx.storedHighlightSets(t); len(got) != 0 {
		t.Fatalf("sets after deleting the event = %v, want none", got)
	}
}

func TestMergingPeopleMovesTheirSets(t *testing.T) {
	fx := setupHighlightsFixture(t)
	fx.setHighlights(t, fx.event.Id, fx.alice.Id, 0, fx.solo.Id, fx.song.Id)
	fx.setHighlights(t, fx.event.Id, fx.bob.Id, 0, fx.bow.Id, fx.song.Id)

	if _, err := callAs(t, fx.resultsFixture, MergePeople, MergePeopleRequest{SourcePersonId: fx.alice.Id, TargetPersonId: fx.bob.Id}); err != nil {
		t.Fatalf("MergePeople() error = %v", err)
	}
	want := map[int][]int{fx.bob.Id: {fx.bow.Id, fx.song.Id, fx.solo.Id}}
	if got := fx.storedHighlightSets(t); !reflect.DeepEqual(got, want) {
		t.Fatalf("sets after merging Alice into Bob = %v, want %v", got, want)
	}
}

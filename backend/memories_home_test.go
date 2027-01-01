package backend

import (
	"slices"
	"strconv"
	"testing"

	"go.hasen.dev/vbolt"
)

func (fx memoryFixture) addPhoto(t *testing.T, created string, people ...Person) (photo Image) {
	t.Helper()
	vbolt.WithWriteTx(fx.db, func(tx *vbolt.Tx) {
		photo = Image{
			FamilyId: fx.famA, OwnerUserId: fx.userA.Id, MimeType: "image/jpeg",
			PhotoDate: day("2021-05-05"), RecordTime: exactRecordTime(day("2021-05-05"), SourceFamily), CreatedAt: day(created),
		}
		createImage(tx, &photo)
		for _, person := range people {
			AddPersonToPhoto(tx, photo.Id, person.Id, fx.famA)
		}
		vbolt.TxCommit(tx)
	})
	return
}

func homeMemories(home bool) GetMemoriesRequest {
	return GetMemoriesRequest{Today: "2026-11-08", Seed: 1, Limit: memoryMaxLimit, RecentlyAdded: true, Home: home}
}

func photoKeyFor(photo Image) string { return "p" + strconv.Itoa(photo.Id) }

func TestHomesMemoriesNeedAnImmediatePerson(t *testing.T) {
	fx := setupMemoryFixture(t)
	appDb = fx.db
	bobAlone := fx.addPhoto(t, "2026-11-01", fx.bob)
	moveTo(t, fx.userA, fx.famA, true, fx.bob.Id)

	home := fx.memories(t, fx.userA, homeMemories(true))
	everywhere := fx.memories(t, fx.userA, homeMemories(false))
	hidden := []string{"m" + strconv.Itoa(fx.bobMoment.Id), photoKeyFor(bobAlone)}
	shown := []string{
		"m" + strconv.Itoa(fx.quote.Id),
		photoKeyFor(fx.sharedPhoto),
		"e" + strconv.Itoa(fx.event.Id),
	}
	for name, lists := range map[string][2][]Memory{
		"featured":       {home.Memories, everywhere.Memories},
		"recently added": {home.RecentlyAdded, everywhere.RecentlyAdded},
	} {
		onHome, unfiltered := memoryKeys(lists[0]), memoryKeys(lists[1])
		for _, key := range hidden {
			if slices.Contains(onHome, key) {
				t.Errorf("%s on Home = %v, want Bob's own %s left out", name, onHome, key)
			}
			if !slices.Contains(unfiltered, key) {
				t.Errorf("%s elsewhere = %v, want Bob's own %s", name, unfiltered, key)
			}
		}
		for _, key := range shown {
			if !slices.Contains(onHome, key) {
				t.Errorf("%s on Home = %v, want %s, which Alice is on", name, onHome, key)
			}
		}
	}
}

func TestHomesMemoriesIncludePhotosWithNobodyTagged(t *testing.T) {
	fx := setupMemoryFixture(t)
	appDb = fx.db
	untagged := photoKeyFor(fx.addPhoto(t, "2026-11-01"))

	home := fx.memories(t, fx.userA, homeMemories(true))
	everywhere := fx.memories(t, fx.userA, homeMemories(false))
	for name, lists := range map[string][2][]Memory{
		"featured":       {home.Memories, everywhere.Memories},
		"recently added": {home.RecentlyAdded, everywhere.RecentlyAdded},
	} {
		if keys := memoryKeys(lists[0]); !slices.Contains(keys, untagged) {
			t.Errorf("%s on Home = %v, want the untagged photo %s", name, keys, untagged)
		}
		if keys := memoryKeys(lists[1]); slices.Contains(keys, untagged) {
			t.Errorf("%s elsewhere = %v, want it unchanged, without %s", name, keys, untagged)
		}
	}

	linked := fx.memories(t, fx.userB, homeMemories(true))
	if keys := memoryKeys(linked.Memories); slices.Contains(keys, untagged) {
		t.Errorf("a linked household's Home = %v, want no untagged photo of another household", keys)
	}
	requestForAlice := homeMemories(true)
	requestForAlice.PersonId = fx.alice.Id
	if keys := memoryKeys(fx.memories(t, fx.userA, requestForAlice).Memories); slices.Contains(keys, untagged) {
		t.Errorf("Alice's memories = %v, want only records she is on", keys)
	}
}

func TestExtendedPeoplesMemoriesCannotCrowdOutImmediateOnes(t *testing.T) {
	fx := setupMemoryFixture(t)
	appDb = fx.db
	moveTo(t, fx.userA, fx.famA, true, fx.bob.Id)
	older := photoKeyFor(fx.addPhoto(t, "2026-10-28", fx.alice))
	for range memoryMaxLimit {
		fx.addPhoto(t, "2026-11-05", fx.bob)
	}

	for seed := range 5 {
		req := homeMemories(true)
		req.Seed, req.Limit = seed, 5
		resp := fx.memories(t, fx.userA, req)
		if len(resp.Memories) != req.Limit {
			t.Errorf("seed %d featured %d memories, want %d", seed, len(resp.Memories), req.Limit)
		}
		for _, m := range append(resp.Memories, resp.RecentlyAdded...) {
			if !slices.Contains(m.PersonIds, fx.alice.Id) {
				t.Errorf("seed %d: %s is not about Alice", seed, m.Key)
			}
		}
		if keys := memoryKeys(resp.RecentlyAdded); !slices.Contains(keys, older) {
			t.Errorf("recently added = %v, want Alice's %s behind Bob's newer photos", keys, older)
		}
	}
}

func TestAnExtendedPersonsMomentDoesNotHideAGroupPhoto(t *testing.T) {
	fx := setupMemoryFixture(t)
	appDb = fx.db
	moveTo(t, fx.userA, fx.famA, true, fx.bob.Id)

	resp := fx.memories(t, fx.userA, homeMemories(true))
	if keys := memoryKeys(resp.Memories); !slices.Contains(keys, photoKeyFor(fx.momentPhoto)) {
		t.Errorf("memories = %v, want the photo of Alice that Bob's moment uses", keys)
	}
}

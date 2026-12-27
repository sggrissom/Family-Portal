package backend

import (
	"testing"
	"time"

	"go.hasen.dev/vbeam"
	"go.hasen.dev/vbolt"
)

// memoryFixture adds memories across the family-link households: Alice and
// Bob in A, Alice linked into B, Robin in B and linked into C.
type memoryFixture struct {
	familyLinkFixture
	sharedPhoto Image
	momentPhoto Image
	alicePhoto2 Image
	robinPhoto  Image
	quote       Milestone
	answer      Milestone
	undated     Milestone
	bobMoment   Milestone
	robinQuote  Milestone
	event       Event
	created     time.Time
}

func setupMemoryFixture(t testing.TB) memoryFixture {
	t.Helper()
	base, cleanup := setupFamilyLinkFixture(t)
	t.Cleanup(cleanup)
	fx := memoryFixture{familyLinkFixture: base, created: time.Date(2026, 11, 1, 9, 0, 0, 0, time.UTC)}

	vbolt.WithWriteTx(fx.db, func(tx *vbolt.Tx) {
		photo := func(familyId, ownerId int, title string, rt RecordTime, at time.Time, people ...int) Image {
			image := Image{
				Id: vbolt.NextIntId(tx, ImagesBkt), FamilyId: familyId, OwnerUserId: ownerId,
				Title: title, MimeType: "image/jpeg", FilePath: "photos/x.jpg",
				CreatedAt: fx.created, PhotoDate: at, RecordTime: rt,
			}
			saveImage(tx, &image)
			vbolt.SetTargetSingleTerm(tx, ImageByFamilyIndex, image.Id, familyId)
			for _, personId := range people {
				tagPersonInPhoto(tx, image.Id, personId, familyId)
			}
			reindexImage(tx, image.Id)
			return image
		}
		moment := func(person Person, familyId int, description, category string, rt RecordTime, interviewId int, photoIds ...int) Milestone {
			m := Milestone{
				Id: vbolt.NextIntId(tx, MilestoneBkt), PersonId: person.Id, FamilyId: familyId,
				Description: description, Category: category, RecordTime: rt,
				InterviewId: interviewId, CreatedAt: fx.created,
			}
			writeMilestone(tx, &m)
			for _, id := range photoIds {
				if err := linkPhotoToMilestone(tx, m.Id, id, familyId, fx.created); err != nil {
					t.Fatal(err)
				}
			}
			return m
		}
		on := func(d string) RecordTime { return exactRecordTime(day(d), SourceFamily) }

		fx.sharedPhoto = photo(fx.famA, fx.userA.Id, "park", on("2023-05-01"), day("2023-05-01"), fx.alice.Id, fx.bob.Id)
		fx.momentPhoto = photo(fx.famA, fx.userA.Id, "cake", on("2023-07-04"), day("2023-07-04"), fx.bob.Id, fx.alice.Id)
		fx.alicePhoto2 = photo(fx.famA, fx.userA.Id, "beach", yearRange("2022", "2023"), time.Time{}, fx.alice.Id)
		fx.robinPhoto = photo(fx.famB, fx.userB.Id, "kite", on("2022-09-09"), day("2022-09-09"), fx.robin.Id)

		fx.quote = moment(fx.alice, fx.famA, "I am a dinosaur", "quote", on("2023-03-03"), 0)
		fx.answer = moment(fx.alice, fx.famA, "Pizza, always", "quote", on("2023-06-06"), 77)
		fx.undated = moment(fx.alice, fx.famA, "Learned to whistle", "first", unknownRecordTime(SourceFamily), 0)
		fx.bobMoment = moment(fx.bob, fx.famA, "Blew out the candles", "achievement", on("2023-07-04"), 0, fx.momentPhoto.Id)
		fx.robinQuote = moment(fx.robin, fx.famB, "Grandma is the best", "quote", on("2022-10-10"), 0)

		activity := Activity{Id: vbolt.NextIntId(tx, ActivityBkt), FamilyId: fx.famA, Name: "Dance", Kind: ActivityKindDance, CreatedAt: fx.created}
		writeActivityTx(tx, &activity)
		season := Season{Id: vbolt.NextIntId(tx, SeasonBkt), ActivityId: activity.Id, FamilyId: fx.famA, Name: "2023", StartDate: day("2023-01-01"), CreatedAt: fx.created}
		writeSeasonTx(tx, &season)
		fx.event = Event{Id: vbolt.NextIntId(tx, EventBkt), SeasonId: season.Id, FamilyId: fx.famA, Name: "Spring show", StartDate: day("2023-04-20"), CreatedAt: fx.created}
		writeEventTx(tx, &fx.event)
		entry := Entry{Id: vbolt.NextIntId(tx, EntryBkt), SeasonId: season.Id, FamilyId: fx.famA, Name: "Duet", Format: "duo", CreatedAt: fx.created}
		writeEntryTx(tx, &entry)
		for _, person := range []Person{fx.alice, fx.bob} {
			member := EntryMember{Id: vbolt.NextIntId(tx, EntryMemberBkt), EntryId: entry.Id, PersonId: person.Id, FamilyId: fx.famA, CreatedAt: fx.created}
			writeEntryMemberTx(tx, &member)
		}
		appearance := Appearance{Id: vbolt.NextIntId(tx, AppearanceBkt), EventId: fx.event.Id, EntryId: entry.Id, FamilyId: fx.famA, OccurredAt: day("2023-04-20"), Notes: "Nailed the lift", CreatedAt: fx.created}
		writeAppearanceTx(tx, &appearance)

		vbolt.TxCommit(tx)
	})
	return fx
}

func (fx memoryFixture) memories(t testing.TB, user User, req GetMemoriesRequest) GetMemoriesResponse {
	t.Helper()
	token, err := generateJwtTokenString(user)
	if err != nil {
		t.Fatal(err)
	}
	var resp GetMemoriesResponse
	vbolt.WithReadTx(fx.db, func(tx *vbolt.Tx) {
		resp, err = GetMemories(&vbeam.Context{Tx: tx, Token: token}, req)
	})
	if err != nil {
		t.Fatal(err)
	}
	return resp
}

// addUnrelatedPhotos gives Alice n more photos, none of them quotes.
func (fx memoryFixture) addUnrelatedPhotos(t testing.TB, n int) {
	t.Helper()
	vbolt.WithWriteTx(fx.db, func(tx *vbolt.Tx) {
		for i := 0; i < n; i++ {
			at := day("2020-01-01").AddDate(0, 0, i%2000)
			image := Image{
				Id: vbolt.NextIntId(tx, ImagesBkt), FamilyId: fx.famA, OwnerUserId: fx.userA.Id,
				Title: "photo", MimeType: "image/jpeg", FilePath: "photos/x.jpg",
				CreatedAt: fx.created, PhotoDate: at, RecordTime: exactRecordTime(at, SourceFamily),
			}
			saveImage(tx, &image)
			vbolt.SetTargetSingleTerm(tx, ImageByFamilyIndex, image.Id, fx.famA)
			tagPersonInPhoto(tx, image.Id, fx.alice.Id, fx.famA)
			reindexImage(tx, image.Id)
		}
		vbolt.TxCommit(tx)
	})
}

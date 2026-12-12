package backend

import (
	"errors"
	"io/fs"
	"os"
	"path/filepath"
	"reflect"
	"testing"

	"go.hasen.dev/vbolt"
)

func (fx resultsFixture) addReadyVideo(t *testing.T, filename string, durationMs int) Image {
	t.Helper()
	video := fx.addVideoAt(t, filename, featuresEpoch)
	vbolt.WithWriteTx(fx.db, func(tx *vbolt.Tx) {
		video.DurationMs = durationMs
		vbolt.Write(tx, ImagesBkt, video.Id, &video)
		vbolt.TxCommit(tx)
	})
	return video
}

func (fx resultsFixture) createClip(t *testing.T, req CreateVideoClipRequest) VideoClip {
	t.Helper()
	resp, err := callAs(t, fx, CreateVideoClip, req)
	if err != nil {
		t.Fatalf("CreateVideoClip(%+v) error = %v", req, err)
	}
	return resp.Clip
}

func (fx resultsFixture) listClips(t *testing.T, videoId int) []VideoClip {
	t.Helper()
	resp, err := callAs(t, fx, ListVideoClips, ListVideoClipsRequest{VideoId: videoId})
	if err != nil {
		t.Fatalf("ListVideoClips(%d) error = %v", videoId, err)
	}
	return resp.Clips
}

func TestSavedClipsAreListedInStartOrder(t *testing.T) {
	fx := setupResultsFixture(t)
	video := fx.addReadyVideo(t, "party.mov", 60_000)

	later := fx.createClip(t, CreateVideoClipRequest{VideoId: video.Id, StartMs: 27_000, EndMs: 36_000, PosterMs: 31_500})
	joke := fx.createClip(t, CreateVideoClipRequest{VideoId: video.Id, StartMs: 24_000, EndMs: 29_000, PosterMs: 26_500, Title: "  The joke  "})
	sameStart := fx.createClip(t, CreateVideoClipRequest{VideoId: video.Id, StartMs: 27_000, EndMs: 28_000, PosterMs: 27_500})

	if joke.Id == 0 || joke.FamilyId != fx.familyId || joke.SourceImageId != video.Id {
		t.Fatalf("saved clip identity = %+v", joke)
	}
	if joke.Title != "The joke" || joke.StartMs != 24_000 || joke.EndMs != 29_000 || joke.PosterMs != 26_500 {
		t.Fatalf("saved clip content = %+v", joke)
	}
	if joke.CreatedBy != fx.owner.Id || joke.Revision != 1 || joke.CreatedAt.IsZero() || !joke.UpdatedAt.Equal(joke.CreatedAt) {
		t.Fatalf("saved clip bookkeeping = %+v", joke)
	}

	clips := fx.listClips(t, video.Id)
	var ids []int
	for _, c := range clips {
		ids = append(ids, c.Id)
	}
	want := []int{joke.Id, later.Id, sameStart.Id}
	if len(ids) != 3 || ids[0] != want[0] || ids[1] != want[1] || ids[2] != want[2] {
		t.Fatalf("listed ids = %v, want %v", ids, want)
	}
	if clips[0].Title != "The joke" {
		t.Fatalf("listed clip = %+v", clips[0])
	}

	other := fx.addReadyVideo(t, "other.mov", 60_000)
	if got := fx.listClips(t, other.Id); len(got) != 0 {
		t.Fatalf("another video lists %d clips", len(got))
	}
}

func TestClipBoundsAreChecked(t *testing.T) {
	fx := setupResultsFixture(t)
	video := fx.addReadyVideo(t, "solo.mov", 10_000)

	for _, c := range []struct {
		name               string
		start, end, poster int
	}{
		{"negative start", -1, 5_000, 2_000},
		{"end before start", 5_000, 4_000, 4_500},
		{"empty", 3_000, 3_000, 3_000},
		{"just under the minimum", 3_000, 3_499, 3_100},
		{"past the end", 9_000, 10_001, 9_500},
		{"poster before start", 2_000, 6_000, 1_999},
		{"poster at the exclusive end", 2_000, 6_000, 6_000},
	} {
		_, err := callAs(t, fx, CreateVideoClip, CreateVideoClipRequest{VideoId: video.Id, StartMs: c.start, EndMs: c.end, PosterMs: c.poster})
		if err == nil {
			t.Errorf("%s: saved", c.name)
		}
	}
	if got := fx.listClips(t, video.Id); len(got) != 0 {
		t.Fatalf("invalid bounds saved %d clips", len(got))
	}

	minimum := fx.createClip(t, CreateVideoClipRequest{VideoId: video.Id, StartMs: 0, EndMs: 500, PosterMs: 0})
	whole := fx.createClip(t, CreateVideoClipRequest{VideoId: video.Id, StartMs: 9_500, EndMs: 10_000, PosterMs: 9_999})
	if minimum.Id == 0 || whole.Id == 0 {
		t.Fatal("edge bounds rejected")
	}
}

func TestClipsNeedAReadyVideo(t *testing.T) {
	fx := setupResultsFixture(t)
	photo := fx.addPhotoAt(t, "still.jpg", featuresEpoch)
	pending := fx.addReadyVideo(t, "pending.mov", 10_000)
	failed := fx.addReadyVideo(t, "failed.mov", 10_000)
	unplayable := fx.addReadyVideo(t, "noplayback.mov", 10_000)
	vbolt.WithWriteTx(fx.db, func(tx *vbolt.Tx) {
		pending.Status = PhotoProcessing
		failed.Status = PhotoFailed
		unplayable.PlaybackKey = ""
		for _, img := range []Image{pending, failed, unplayable} {
			vbolt.Write(tx, ImagesBkt, img.Id, &img)
		}
		vbolt.TxCommit(tx)
	})

	for name, id := range map[string]int{"photo": photo.Id, "pending": pending.Id, "failed": failed.Id, "no playback": unplayable.Id, "missing": 999_999} {
		if _, err := callAs(t, fx, CreateVideoClip, CreateVideoClipRequest{VideoId: id, StartMs: 0, EndMs: 1_000}); err == nil {
			t.Errorf("%s: clip saved", name)
		}
	}
	if _, err := callAs(t, fx, ListVideoClips, ListVideoClipsRequest{VideoId: 999_999}); !errors.Is(err, ErrClipNotFound) {
		t.Errorf("listing a missing video: %v", err)
	}
}

func TestClipAccess(t *testing.T) {
	fx := setupResultsFixture(t)
	video := fx.addReadyVideo(t, "party.mov", 60_000)
	fx.createClip(t, CreateVideoClipRequest{VideoId: video.Id, StartMs: 24_000, EndMs: 29_000, PosterMs: 26_000})
	req := CreateVideoClipRequest{VideoId: video.Id, StartMs: 1_000, EndMs: 2_000, PosterMs: 1_500}

	viewer := fx.member(t, "viewer@example.com", AccessView)
	if got := viewer.listClips(t, video.Id); len(got) != 1 {
		t.Fatalf("viewer sees %d clips", len(got))
	}
	if _, err := callAs(t, viewer, CreateVideoClip, req); err == nil {
		t.Fatal("view-only member saved a clip")
	}

	contributor := fx.member(t, "contributor@example.com", AccessContribute)
	if c := contributor.createClip(t, req); c.CreatedBy != contributor.owner.Id {
		t.Fatalf("contributor's clip created by %d", c.CreatedBy)
	}

	outsider := fx.outsiderUser(t)
	stranger := fx
	stranger.owner = outsider
	if _, err := callAs(t, stranger, ListVideoClips, ListVideoClipsRequest{VideoId: video.Id}); !errors.Is(err, ErrClipNotFound) {
		t.Fatalf("other family listing: %v", err)
	}
	if _, err := callAs(t, stranger, CreateVideoClip, req); !errors.Is(err, ErrClipNotFound) {
		t.Fatalf("other family creating: %v", err)
	}

	vbolt.WithWriteTx(fx.db, func(tx *vbolt.Tx) {
		membership, _ := FindMembership(tx, viewer.owner.Id, fx.familyId)
		deleteMembershipTx(tx, membership)
		vbolt.TxCommit(tx)
	})
	if _, err := callAs(t, viewer, ListVideoClips, ListVideoClipsRequest{VideoId: video.Id}); !errors.Is(err, ErrClipNotFound) {
		t.Fatalf("revoked member listing: %v", err)
	}
	if got := fx.listClips(t, video.Id); len(got) != 2 {
		t.Fatalf("owner sees %d clips", len(got))
	}
}

func TestSavingAClipLeavesTheVideoAlone(t *testing.T) {
	fx := setupVideoFixture(t)
	video := fx.addReadyVideo(t, "party.mov", 60_000)
	if err := os.MkdirAll(filepath.Join(fx.store.root, "videos"), 0700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(fx.store.root, video.PlaybackKey), []byte("playback"), 0600); err != nil {
		t.Fatal(err)
	}
	objects := func() (names []string) {
		filepath.WalkDir(fx.store.root, func(path string, d fs.DirEntry, err error) error {
			if err == nil && !d.IsDir() {
				names = append(names, path)
			}
			return nil
		})
		return
	}
	before, beforeObjects, beforeUsage := imageForTest(t, fx.db, video.Id), objects(), fx.usage(t)

	fx.createClip(t, CreateVideoClipRequest{VideoId: video.Id, StartMs: 24_000, EndMs: 29_000, PosterMs: 26_000})

	if after := imageForTest(t, fx.db, video.Id); !reflect.DeepEqual(after, before) {
		t.Fatalf("video changed:\n%+v\n%+v", before, after)
	}
	if after := objects(); !reflect.DeepEqual(after, beforeObjects) {
		t.Fatalf("media objects %v, want %v", after, beforeObjects)
	}
	if after := fx.usage(t); after != beforeUsage {
		t.Fatalf("usage %d, want %d", after, beforeUsage)
	}
	vbolt.WithReadTx(fx.db, func(tx *vbolt.Tx) {
		if n := len(GetFamilyImages(tx, fx.familyId)); n != 1 {
			t.Fatalf("%d gallery items after saving a clip", n)
		}
	})
}

func TestEditingAClipKeepsItsIdentity(t *testing.T) {
	fx := setupResultsFixture(t)
	video := fx.addReadyVideo(t, "party.mov", 60_000)
	clip := fx.createClip(t, CreateVideoClipRequest{VideoId: video.Id, StartMs: 24_000, EndMs: 29_000, PosterMs: 26_000, Title: "Joke"})

	resp, err := callAs(t, fx, UpdateVideoClip, UpdateVideoClipRequest{Id: clip.Id, Revision: 1, StartMs: 23_000, EndMs: 30_000, PosterMs: 29_000, Title: " Punchline "})
	if err != nil {
		t.Fatalf("UpdateVideoClip error = %v", err)
	}
	edited := resp.Clip
	if edited.Id != clip.Id || edited.SourceImageId != video.Id || edited.FamilyId != fx.familyId {
		t.Fatalf("edited clip identity = %+v", edited)
	}
	if edited.StartMs != 23_000 || edited.EndMs != 30_000 || edited.PosterMs != 29_000 || edited.Title != "Punchline" {
		t.Fatalf("edited clip content = %+v", edited)
	}
	if edited.Revision != 2 || edited.CreatedBy != fx.owner.Id || !edited.CreatedAt.Equal(clip.CreatedAt) || edited.UpdatedAt.Before(clip.UpdatedAt) {
		t.Fatalf("edited clip bookkeeping = %+v", edited)
	}
	if clips := fx.listClips(t, video.Id); len(clips) != 1 || clips[0].Title != "Punchline" || clips[0].Revision != 2 {
		t.Fatalf("listed after edit = %+v", clips)
	}

	if _, err := callAs(t, fx, UpdateVideoClip, UpdateVideoClipRequest{Id: clip.Id, Revision: 1, StartMs: 0, EndMs: 1_000, PosterMs: 0}); !errors.Is(err, ErrClipChanged) {
		t.Fatalf("stale edit: %v", err)
	}
	if _, err := callAs(t, fx, UpdateVideoClip, UpdateVideoClipRequest{Id: clip.Id, Revision: 2, StartMs: 59_000, EndMs: 61_000, PosterMs: 59_500}); err == nil {
		t.Fatal("edit past the end of the video saved")
	}
	if clips := fx.listClips(t, video.Id); clips[0].StartMs != 23_000 || clips[0].Revision != 2 {
		t.Fatalf("rejected edits changed the clip: %+v", clips[0])
	}
}

func TestDeletingAClipLeavesItsSiblingsAndVideo(t *testing.T) {
	fx := setupResultsFixture(t)
	video := fx.addReadyVideo(t, "party.mov", 60_000)
	doomed := fx.createClip(t, CreateVideoClipRequest{VideoId: video.Id, StartMs: 24_000, EndMs: 29_000, PosterMs: 26_000})
	sibling := fx.createClip(t, CreateVideoClipRequest{VideoId: video.Id, StartMs: 27_000, EndMs: 36_000, PosterMs: 30_000})
	before := imageForTest(t, fx.db, video.Id)

	if _, err := callAs(t, fx, DeleteVideoClip, DeleteVideoClipRequest{Id: doomed.Id, Revision: 2}); !errors.Is(err, ErrClipChanged) {
		t.Fatalf("stale delete: %v", err)
	}
	if got := fx.listClips(t, video.Id); len(got) != 2 {
		t.Fatalf("stale delete left %d clips", len(got))
	}

	if _, err := callAs(t, fx, DeleteVideoClip, DeleteVideoClipRequest{Id: doomed.Id, Revision: 1}); err != nil {
		t.Fatalf("DeleteVideoClip error = %v", err)
	}
	clips := fx.listClips(t, video.Id)
	if len(clips) != 1 || clips[0].Id != sibling.Id || clips[0].Revision != 1 {
		t.Fatalf("after delete = %+v", clips)
	}
	if after := imageForTest(t, fx.db, video.Id); !reflect.DeepEqual(after, before) {
		t.Fatalf("video changed:\n%+v\n%+v", before, after)
	}
	if _, err := callAs(t, fx, DeleteVideoClip, DeleteVideoClipRequest{Id: doomed.Id, Revision: 1}); !errors.Is(err, ErrClipNotFound) {
		t.Fatalf("deleting again: %v", err)
	}
	if _, err := callAs(t, fx, UpdateVideoClip, UpdateVideoClipRequest{Id: doomed.Id, Revision: 1, StartMs: 0, EndMs: 1_000}); !errors.Is(err, ErrClipNotFound) {
		t.Fatalf("editing a deleted clip: %v", err)
	}
}

func TestAnyEditorOfTheVideoCanEditOrDeleteItsClips(t *testing.T) {
	fx := setupResultsFixture(t)
	video := fx.addReadyVideo(t, "party.mov", 60_000)
	first := fx.createClip(t, CreateVideoClipRequest{VideoId: video.Id, StartMs: 24_000, EndMs: 29_000, PosterMs: 26_000})
	second := fx.createClip(t, CreateVideoClipRequest{VideoId: video.Id, StartMs: 27_000, EndMs: 36_000, PosterMs: 30_000})
	edit := UpdateVideoClipRequest{Id: first.Id, Revision: 1, StartMs: 1_000, EndMs: 2_000, PosterMs: 1_500}

	viewer := fx.member(t, "viewer@example.com", AccessView)
	if _, err := callAs(t, viewer, UpdateVideoClip, edit); err == nil {
		t.Fatal("view-only member edited a clip")
	}
	if _, err := callAs(t, viewer, DeleteVideoClip, DeleteVideoClipRequest{Id: first.Id, Revision: 1}); err == nil {
		t.Fatal("view-only member deleted a clip")
	}

	outsider := fx.outsiderUser(t)
	stranger := fx
	stranger.owner = outsider
	if _, err := callAs(t, stranger, UpdateVideoClip, edit); !errors.Is(err, ErrClipNotFound) {
		t.Fatalf("other family editing: %v", err)
	}
	if _, err := callAs(t, stranger, DeleteVideoClip, DeleteVideoClipRequest{Id: first.Id, Revision: 1}); !errors.Is(err, ErrClipNotFound) {
		t.Fatalf("other family deleting: %v", err)
	}
	if clips := fx.listClips(t, video.Id); len(clips) != 2 || clips[0].Revision != 1 {
		t.Fatalf("refused callers changed clips: %+v", clips)
	}

	contributor := fx.member(t, "contributor@example.com", AccessContribute)
	resp, err := callAs(t, contributor, UpdateVideoClip, edit)
	if err != nil {
		t.Fatalf("contributor editing the owner's clip: %v", err)
	}
	if resp.Clip.CreatedBy != fx.owner.Id || resp.Clip.CreatedByName != fx.owner.Name {
		t.Fatalf("edit changed who added the clip: %+v", resp.Clip)
	}
	if _, err := callAs(t, contributor, DeleteVideoClip, DeleteVideoClipRequest{Id: second.Id, Revision: 1}); err != nil {
		t.Fatalf("contributor deleting the owner's clip: %v", err)
	}
	clips := viewer.listClips(t, video.Id)
	if len(clips) != 1 || clips[0].Id != first.Id || clips[0].StartMs != 1_000 {
		t.Fatalf("after contributor's changes = %+v", clips)
	}
	if fx.owner.Name == "" || clips[0].CreatedByName != fx.owner.Name {
		t.Fatalf("listed clip added by %q, want %q", clips[0].CreatedByName, fx.owner.Name)
	}
}

func TestFamilyDeletionRemovesClips(t *testing.T) {
	fx := setupResultsFixture(t)
	video := fx.addReadyVideo(t, "party.mov", 60_000)
	clip := fx.createClip(t, CreateVideoClipRequest{VideoId: video.Id, StartMs: 24_000, EndMs: 29_000, PosterMs: 26_000})
	vbolt.WithWriteTx(fx.db, func(tx *vbolt.Tx) {
		clip.ThumbKey, clip.ThumbMs = "clips/thumb.jpg", clip.PosterMs
		writeVideoClipTx(tx, clip)
		vbolt.TxCommit(tx)
	})

	vbolt.WithWriteTx(fx.db, func(tx *vbolt.Tx) {
		deleteFamilyContentTx(tx, fx.familyId)
		vbolt.TxCommit(tx)
	})

	if records, indexed := storedClips(t, fx.db, video.Id); records != 0 || indexed != 0 {
		t.Fatalf("after deleting the family: %d clip records, %d index entries", records, indexed)
	}
	queued := false
	vbolt.WithReadTx(fx.db, func(tx *vbolt.Tx) {
		vbolt.IterateAll(tx, MediaDeletionBkt, func(_ int, d MediaDeletion) bool {
			queued = queued || d.Key == "clips/thumb.jpg"
			return true
		})
	})
	if !queued {
		t.Fatal("the clip's thumbnail was not queued for cleanup")
	}
}

func (fx resultsFixture) setDuration(t *testing.T, videoId, durationMs int) {
	t.Helper()
	vbolt.WithWriteTx(fx.db, func(tx *vbolt.Tx) {
		video := GetImageById(tx, videoId)
		video.DurationMs = durationMs
		vbolt.Write(tx, ImagesBkt, video.Id, &video)
		vbolt.TxCommit(tx)
	})
}

type clipShape struct {
	StartMs, EndMs, PosterMs int
	Unplayable               bool
}

func clipShapes(clips []VideoClip) map[int]clipShape {
	shapes := map[int]clipShape{}
	for _, c := range clips {
		shapes[c.Id] = clipShape{c.StartMs, c.EndMs, c.PosterMs, c.Unplayable}
	}
	return shapes
}

func TestAShorterVideoTrimsItsClipsOnRead(t *testing.T) {
	fx := setupResultsFixture(t)
	video := fx.addReadyVideo(t, "party.mov", 10_000)
	inside := fx.createClip(t, CreateVideoClipRequest{VideoId: video.Id, StartMs: 2_000, EndMs: 8_000, PosterMs: 7_000})
	overhang := fx.createClip(t, CreateVideoClipRequest{VideoId: video.Id, StartMs: 3_000, EndMs: 9_600, PosterMs: 9_500})
	sliver := fx.createClip(t, CreateVideoClipRequest{VideoId: video.Id, StartMs: 9_000, EndMs: 9_800, PosterMs: 9_100})
	gone := fx.createClip(t, CreateVideoClipRequest{VideoId: video.Id, StartMs: 9_400, EndMs: 10_000, PosterMs: 9_700})
	original := clipShapes(fx.listClips(t, video.Id))

	fx.setDuration(t, video.Id, 9_200)

	want := map[int]clipShape{
		inside.Id:   {2_000, 8_000, 7_000, false},
		overhang.Id: {3_000, 9_200, 6_100, false},
		sliver.Id:   {9_000, 9_200, 9_100, true},
		gone.Id:     {9_200, 9_200, 9_200, true},
	}
	if got := clipShapes(fx.listClips(t, video.Id)); !reflect.DeepEqual(got, want) {
		t.Fatalf("clips after the video shrank:\n got %+v\nwant %+v", got, want)
	}
	if got := fx.galleryClipCounts(t)[video.Id]; got != 4 {
		t.Fatalf("gallery clip count = %d, want all 4 kept", got)
	}

	if _, err := callAs(t, fx, UpdateVideoClip, UpdateVideoClipRequest{Id: overhang.Id, Revision: 1, StartMs: 3_000, EndMs: 9_600, PosterMs: 6_000}); err == nil {
		t.Fatal("saving a clip past the shorter video was accepted")
	}
	if _, err := callAs(t, fx, UpdateVideoClip, UpdateVideoClipRequest{Id: sliver.Id, Revision: 1, StartMs: 8_000, EndMs: 9_200, PosterMs: 8_500}); err != nil {
		t.Fatalf("an unplayable clip could not be fixed: %v", err)
	}

	fx.setDuration(t, video.Id, 10_000)
	original[sliver.Id] = clipShape{8_000, 9_200, 8_500, false}
	if got := clipShapes(fx.listClips(t, video.Id)); !reflect.DeepEqual(got, original) {
		t.Fatalf("trimming was stored, not applied on read:\n got %+v\nwant %+v", got, original)
	}
}

func (fx resultsFixture) galleryClipCounts(t *testing.T) map[int]int {
	t.Helper()
	resp, err := callAs(t, fx, ListFamilyPhotos, ListFamilyPhotosRequest{})
	if err != nil {
		t.Fatalf("ListFamilyPhotos error = %v", err)
	}
	counts := map[int]int{}
	for _, item := range resp.Photos {
		counts[item.Image.Id] = item.ClipCount
	}
	return counts
}

func (fx resultsFixture) removeClip(t *testing.T, clip VideoClip) {
	t.Helper()
	if _, err := callAs(t, fx, DeleteVideoClip, DeleteVideoClipRequest{Id: clip.Id, Revision: clip.Revision}); err != nil {
		t.Fatalf("DeleteVideoClip error = %v", err)
	}
}

func TestGalleryCountsClipsOnVideos(t *testing.T) {
	fx := setupResultsFixture(t)
	party := fx.addReadyVideo(t, "party.mov", 60_000)
	quiet := fx.addReadyVideo(t, "quiet.mov", 60_000)
	photo := fx.addPhotoAt(t, "still.jpg", featuresEpoch)
	first := fx.createClip(t, CreateVideoClipRequest{VideoId: party.Id, StartMs: 0, EndMs: 5_000, PosterMs: 1_000})
	second := fx.createClip(t, CreateVideoClipRequest{VideoId: party.Id, StartMs: 10_000, EndMs: 15_000, PosterMs: 11_000})

	counts := fx.galleryClipCounts(t)
	if len(counts) != 3 {
		t.Fatalf("gallery should list the two videos and the photo, not the clips; got %v", counts)
	}
	if counts[party.Id] != 2 || counts[quiet.Id] != 0 || counts[photo.Id] != 0 {
		t.Errorf("clip counts = %v, want party 2, quiet 0, photo 0", counts)
	}

	fx.removeClip(t, first)
	if got := fx.galleryClipCounts(t)[party.Id]; got != 1 {
		t.Errorf("after deleting one clip the count = %d, want 1", got)
	}
	fx.removeClip(t, second)
	if got := fx.galleryClipCounts(t)[party.Id]; got != 0 {
		t.Errorf("after deleting every clip the count = %d, want 0", got)
	}
}

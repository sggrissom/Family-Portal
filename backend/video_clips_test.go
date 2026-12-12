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
	vbolt.WithWriteTx(fx.db, func(tx *vbolt.Tx) {
		vbolt.Delete(tx, VideoClipBkt, clip.Id)
		vbolt.DeleteTargetTerms(tx, VideoClipBySourceIndex, clip.Id)
		vbolt.TxCommit(tx)
	})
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

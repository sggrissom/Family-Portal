package backend

import (
	"archive/zip"
	"bytes"
	"context"
	"encoding/json"
	"io"
	"strings"
	"testing"

	"go.hasen.dev/vbeam"
	"go.hasen.dev/vbolt"
)

func (fx *archiveFixture) clipsOf(t *testing.T, user User, videoId int) []VideoClip {
	t.Helper()
	var resp ListVideoClipsResponse
	var err error
	fx.call(t, user, func(ctx *vbeam.Context) { resp, err = ListVideoClips(ctx, ListVideoClipsRequest{VideoId: videoId}) })
	if err != nil {
		t.Fatal(err)
	}
	return resp.Clips
}

// withRecords rewrites an Everything archive's data.json.
func withRecords(t *testing.T, bundle []byte, edit func(records map[string]any)) []byte {
	t.Helper()
	zr, err := zip.NewReader(bytes.NewReader(bundle), int64(len(bundle)))
	if err != nil {
		t.Fatal(err)
	}
	var out bytes.Buffer
	zw := zip.NewWriter(&out)
	for _, zf := range zr.File {
		rc, err := zf.Open()
		if err != nil {
			t.Fatal(err)
		}
		data, _ := io.ReadAll(rc)
		rc.Close()
		if zf.Name == "data.json" {
			var records map[string]any
			if err := json.Unmarshal(data, &records); err != nil {
				t.Fatal(err)
			}
			edit(records)
			data, _ = json.Marshal(records)
		}
		w, err := zw.Create(zf.Name)
		if err != nil {
			t.Fatal(err)
		}
		w.Write(data)
	}
	if err := zw.Close(); err != nil {
		t.Fatal(err)
	}
	return out.Bytes()
}

func TestRestoredClipsListUnderTheRestoredVideo(t *testing.T) {
	fx := setupArchiveFixture(t)
	source := familyVideos(t, fx.db, fx.familyId)[0]
	want := fx.clipsOf(t, fx.owner, source.Id)
	if len(want) != 1 {
		t.Fatalf("the seed has %d clips", len(want))
	}

	restorer := fx.newUser(t, "restorer")
	fx.newUser(t, "someone else")
	fx.importArchive(t, restorer, fx.downloadArchive(t, fx.owner, "everything"), importEverything)
	restored := familyVideos(t, fx.db, restorer.FamilyId)
	if len(restored) != 1 || restored[0].Id == source.Id {
		t.Fatalf("restored videos %v should be one new video", restored)
	}

	clips := fx.clipsOf(t, restorer, restored[0].Id)
	if len(clips) != 1 {
		t.Fatalf("restored video lists %d clips, want 1", len(clips))
	}
	got := clips[0]
	if got.Id == want[0].Id || got.FamilyId != restorer.FamilyId || got.SourceImageId != restored[0].Id {
		t.Errorf("restored clip %+v doesn't belong to the restored video %d in family %d", got, restored[0].Id, restorer.FamilyId)
	}
	if got.StartMs != want[0].StartMs || got.EndMs != want[0].EndMs || got.PosterMs != want[0].PosterMs || got.Title != want[0].Title {
		t.Errorf("restored clip %+v, want the bounds and title of %+v", got, want[0])
	}
	if got.CreatedBy != restorer.Id {
		t.Errorf("restored clip created by %d, want the restorer %d", got.CreatedBy, restorer.Id)
	}
	if err := clipBoundsError(restored[0].DurationMs, got.StartMs, got.EndMs, got.PosterMs); err != nil {
		t.Errorf("restored clip doesn't fit its video: %v", err)
	}
}

func TestClipsWhoseVideoIsMissingAreReported(t *testing.T) {
	fx := setupArchiveFixture(t)
	video := familyVideos(t, fx.db, fx.familyId)[0]
	if err := fx.store.Delete(context.Background(), video.OriginalKey); err != nil {
		t.Fatal(err)
	}

	restorer := fx.newUser(t, "restorer")
	resp := fx.importArchive(t, restorer, fx.downloadArchive(t, fx.owner, "everything"), importEverything)
	if got := resp.section("clips"); got.Imported != 0 || got.Skipped != 1 {
		t.Errorf("clips section %+v, want 1 skipped", got)
	}
	if !strings.Contains(strings.Join(resp.Warnings, "\n"), "1 clip(s) were not imported") {
		t.Errorf("no warning about the clip in %v", resp.Warnings)
	}
	if rows := readArchiveContents(t, fx.db, restorer.FamilyId)["video_clips"]; len(rows) != 0 {
		t.Errorf("restored %d clips without their video", len(rows))
	}
}

func TestClipsThatDontFitTheirVideoAreSkipped(t *testing.T) {
	fx := setupArchiveFixture(t)
	bundle := withRecords(t, fx.downloadArchive(t, fx.owner, "everything"), func(records map[string]any) {
		clip := records["clips"].([]any)[0].(map[string]any)
		clip["endMs"] = 60000
	})

	restorer := fx.newUser(t, "restorer")
	resp := fx.importArchive(t, restorer, bundle, importEverything)
	if got := resp.section("clips"); got.Imported != 0 || got.Skipped != 1 {
		t.Errorf("clips section %+v, want 1 skipped", got)
	}
	if got := resp.section("videos"); got.Imported != 1 {
		t.Errorf("videos section %+v, want the video imported", got)
	}
}

func TestRecordsExportsCarryNoClips(t *testing.T) {
	fx := setupArchiveFixture(t)
	for name, data := range map[string][]byte{
		"records download":     fx.downloadArchive(t, fx.owner, "records"),
		"everything data.json": bundleRecords(t, fx.downloadArchive(t, fx.owner, "everything")),
	} {
		var records map[string]any
		if err := json.Unmarshal(data, &records); err != nil {
			t.Fatal(err)
		}
		_, hasClips := records["clips"]
		if wantClips := name == "everything data.json"; hasClips != wantClips {
			t.Errorf("%s has clips: %v, want %v", name, hasClips, wantClips)
		}
	}
}

func TestArchivesFromBeforeClipsImportWithNone(t *testing.T) {
	fx := setupArchiveFixture(t)
	bundle := withRecords(t, fx.downloadArchive(t, fx.owner, "everything"), func(records map[string]any) {
		delete(records, "clips")
	})

	restorer := fx.newUser(t, "restorer")
	resp := fx.importArchive(t, restorer, bundle, importEverything)
	if got := resp.section("clips"); got != (ImportSection{Section: "clips"}) {
		t.Errorf("clips section %+v, want nothing", got)
	}
	if got := resp.section("videos"); got.Imported != 1 {
		t.Errorf("videos section %+v, want the video imported", got)
	}
	if rows := readArchiveContents(t, fx.db, restorer.FamilyId)["video_clips"]; len(rows) != 0 {
		t.Errorf("restored clips %v from an archive without any", rows)
	}
}

func TestClipsImportedOntoAReadyVideoAreQueuedForThumbnails(t *testing.T) {
	fx := setupArchiveFixture(t)
	video := familyVideos(t, fx.db, fx.familyId)[0]
	bundle := fx.downloadArchive(t, fx.owner, "everything")
	vbolt.WithWriteTx(fx.db, func(tx *vbolt.Tx) {
		for _, clip := range GetVideoClips(tx, video.Id) {
			deleteVideoClipTx(tx, clip.Id)
		}
		vbolt.TxCommit(tx)
	})

	waiting := newClipThumbWorker(fx.db, mediaTools{}, t.TempDir())
	previous := globalClipThumbWorker
	globalClipThumbWorker = waiting
	t.Cleanup(func() { globalClipThumbWorker = previous })

	resp := fx.importArchive(t, fx.owner, bundle, importEverything)
	if got := resp.section("videos"); got.Merged != 1 {
		t.Fatalf("videos section %+v, want the video merged", got)
	}
	clips := fx.clipsOf(t, fx.owner, video.Id)
	if len(clips) != 1 {
		t.Fatalf("merged video lists %d clips, want 1", len(clips))
	}
	if !waiting.has(clips[0].Id) {
		t.Error("clip imported onto a ready video was not queued for a thumbnail")
	}
}

func TestArchivePreservesDistinctClipsWithIdenticalBounds(t *testing.T) {
	fx := setupArchiveFixture(t)
	source := familyVideos(t, fx.db, fx.familyId)[0]
	original := fx.clipsOf(t, fx.owner, source.Id)[0]
	vbolt.WithWriteTx(fx.db, func(tx *vbolt.Tx) {
		source.PlaybackKey = source.OriginalKey
		vbolt.Write(tx, ImagesBkt, source.Id, &source)
		vbolt.TxCommit(tx)
	})
	fx.call(t, fx.owner, func(ctx *vbeam.Context) {
		_, err := CreateVideoClip(ctx, CreateVideoClipRequest{VideoId: source.Id, StartMs: original.StartMs, EndMs: original.EndMs, PosterMs: original.PosterMs, Title: "Another pick"})
		if err != nil {
			t.Fatal(err)
		}
	})
	bundle := fx.downloadArchive(t, fx.owner, "everything")
	restorer := fx.newUser(t, "distinct clips")
	first := fx.importArchive(t, restorer, bundle, importEverything)
	if got := first.section("clips"); got.Imported != 2 {
		t.Fatalf("first import: %+v", got)
	}
	restored := familyVideos(t, fx.db, restorer.FamilyId)[0]
	clips := fx.clipsOf(t, restorer, restored.Id)
	if len(clips) != 2 || clips[0].Title == clips[1].Title {
		t.Fatalf("distinct clips lost: %+v", clips)
	}
	second := fx.importArchive(t, restorer, bundle, importEverything)
	if got := second.section("clips"); got.Merged != 2 || got.Imported != 0 {
		t.Fatalf("repeat import: %+v", got)
	}
}

func TestArchiveRetainsSavedBoundsAfterSourceShortens(t *testing.T) {
	fx := setupArchiveFixture(t)
	source := familyVideos(t, fx.db, fx.familyId)[0]
	original := fx.clipsOf(t, fx.owner, source.Id)[0]
	vbolt.WithWriteTx(fx.db, func(tx *vbolt.Tx) {
		source.DurationMs = original.StartMs + 100
		vbolt.Write(tx, ImagesBkt, source.Id, &source)
		vbolt.TxCommit(tx)
	})
	bundle := fx.downloadArchive(t, fx.owner, "everything")
	var records struct {
		Clips []ExportClip `json:"clips"`
	}
	if err := json.Unmarshal(bundleRecords(t, bundle), &records); err != nil {
		t.Fatal(err)
	}
	if len(records.Clips) != 1 || records.Clips[0].EndMs != original.EndMs || !records.Clips[0].SourceShortened {
		t.Fatalf("saved bounds lost: %+v", records.Clips)
	}
	restorer := fx.newUser(t, "shortened clips")
	resp := fx.importArchive(t, restorer, bundle, importEverything)
	if got := resp.section("clips"); got.Imported != 1 {
		t.Fatalf("shortened clip lost: %+v", got)
	}
	video := familyVideos(t, fx.db, restorer.FamilyId)[0]
	clips := fx.clipsOf(t, restorer, video.Id)
	if len(clips) != 1 || !clips[0].Unplayable {
		t.Fatalf("shortened clip should remain unplayable: %+v", clips)
	}
	vbolt.WithReadTx(fx.db, func(tx *vbolt.Tx) {
		stored := storedVideoClips(tx, video.Id)
		if stored[0].EndMs != original.EndMs || stored[0].PosterMs != original.PosterMs {
			t.Errorf("stored bounds changed: %+v", stored[0])
		}
	})
}

func restoredClipNames(t *testing.T, fx *archiveFixture, restorer User) []string {
	t.Helper()
	restored := familyVideos(t, fx.db, restorer.FamilyId)
	if len(restored) != 1 {
		t.Fatalf("restored %d videos", len(restored))
	}
	clips := fx.clipsOf(t, restorer, restored[0].Id)
	if len(clips) != 1 {
		t.Fatalf("restored video lists %d clips", len(clips))
	}
	names := []string{}
	for _, p := range clips[0].People {
		names = append(names, p.Name)
	}
	return names
}

func TestRestoredClipsNameTheRestoredPeople(t *testing.T) {
	fx := setupArchiveFixture(t)
	restorer := fx.newUser(t, "restorer")
	resp := fx.importArchive(t, restorer, fx.downloadArchive(t, fx.owner, "everything"), importEverything)

	if names := restoredClipNames(t, fx, restorer); strings.Join(names, ",") != "Ben,Ada" {
		t.Errorf("restored clip names %v, want Ben,Ada", names)
	}
	if got := resp.section("clips"); got.PeopleDropped != 0 {
		t.Errorf("clips section %+v dropped people", got)
	}
}

func TestClipPeopleMissingFromTheArchiveAreDroppedAndCounted(t *testing.T) {
	fx := setupArchiveFixture(t)
	bundle := withRecords(t, fx.downloadArchive(t, fx.owner, "everything"), func(records map[string]any) {
		clip := records["clips"].([]any)[0].(map[string]any)
		clip["personIds"] = append(clip["personIds"].([]any), 987_654)
	})

	restorer := fx.newUser(t, "restorer")
	resp := fx.importArchive(t, restorer, bundle, importEverything)
	if got := resp.section("clips"); got.Imported != 1 || got.PeopleDropped != 1 {
		t.Errorf("clips section %+v, want 1 imported with 1 person dropped", got)
	}
	if names := restoredClipNames(t, fx, restorer); strings.Join(names, ",") != "Ben,Ada" {
		t.Errorf("restored clip names %v, want Ben,Ada", names)
	}
}

func TestClipsFromBeforePeopleImportWithNone(t *testing.T) {
	fx := setupArchiveFixture(t)
	bundle := withRecords(t, fx.downloadArchive(t, fx.owner, "everything"), func(records map[string]any) {
		delete(records["clips"].([]any)[0].(map[string]any), "personIds")
	})

	restorer := fx.newUser(t, "restorer")
	resp := fx.importArchive(t, restorer, bundle, importEverything)
	if got := resp.section("clips"); got.Imported != 1 || got.PeopleDropped != 0 {
		t.Errorf("clips section %+v, want 1 imported", got)
	}
	if names := restoredClipNames(t, fx, restorer); len(names) != 0 {
		t.Errorf("restored clip names %v from an archive without people", names)
	}
}

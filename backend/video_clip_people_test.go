package backend

import (
	"errors"
	"reflect"
	"testing"
)

func clipPeople(clip VideoClip) (ids []int, names []string) {
	for _, p := range clip.People {
		ids = append(ids, p.Id)
		names = append(names, p.Name)
	}
	return
}

func TestAClipNamesThePeopleInIt(t *testing.T) {
	fx := setupResultsFixture(t)
	video := fx.addReadyVideo(t, "show.mov", 60_000)

	clip := fx.createClip(t, CreateVideoClipRequest{
		VideoId: video.Id, StartMs: 1_000, EndMs: 5_000, PosterMs: 2_000,
		PersonIds: []int{fx.bob.Id, fx.alice.Id, fx.bob.Id},
	})

	wantIds, wantNames := []int{fx.bob.Id, fx.alice.Id}, []string{"Bob", "Alice"}
	if ids, names := clipPeople(clip); !reflect.DeepEqual(ids, wantIds) || !reflect.DeepEqual(names, wantNames) {
		t.Fatalf("created clip people = %v %v, want %v %v", ids, names, wantIds, wantNames)
	}
	if !reflect.DeepEqual(clip.PersonIds, wantIds) {
		t.Fatalf("created clip personIds = %v, want %v", clip.PersonIds, wantIds)
	}
	listed := fx.listClips(t, video.Id)
	if ids, names := clipPeople(listed[0]); !reflect.DeepEqual(ids, wantIds) || !reflect.DeepEqual(names, wantNames) {
		t.Fatalf("listed clip people = %v %v", ids, names)
	}

	untagged := fx.createClip(t, CreateVideoClipRequest{VideoId: video.Id, StartMs: 6_000, EndMs: 9_000, PosterMs: 7_000})
	if len(untagged.People) != 0 || len(untagged.PersonIds) != 0 {
		t.Fatalf("untagged clip = %+v", untagged)
	}
}

func TestEditingAClipChangesItsPeople(t *testing.T) {
	fx := setupResultsFixture(t)
	video := fx.addReadyVideo(t, "show.mov", 60_000)
	clip := fx.createClip(t, CreateVideoClipRequest{VideoId: video.Id, StartMs: 1_000, EndMs: 5_000, PosterMs: 2_000, PersonIds: []int{fx.alice.Id}})
	edit := func(revision int, personIds []int) (VideoClip, error) {
		resp, err := callAs(t, fx, UpdateVideoClip, UpdateVideoClipRequest{
			Id: clip.Id, Revision: revision, StartMs: 1_000, EndMs: 5_000, PosterMs: 2_000, PersonIds: personIds,
		})
		return resp.Clip, err
	}

	changed, err := edit(1, []int{fx.carol.Id, fx.alice.Id, fx.carol.Id})
	if err != nil {
		t.Fatalf("changing people: %v", err)
	}
	if ids, names := clipPeople(changed); !reflect.DeepEqual(ids, []int{fx.carol.Id, fx.alice.Id}) || !reflect.DeepEqual(names, []string{"Carol", "Alice"}) {
		t.Fatalf("changed people = %v %v", ids, names)
	}
	if changed.Revision != 2 {
		t.Fatalf("changing people left revision %d", changed.Revision)
	}

	if _, err := edit(1, []int{fx.bob.Id}); !errors.Is(err, ErrClipChanged) {
		t.Fatalf("stale people edit: %v", err)
	}

	kept, err := edit(2, nil)
	if ids, _ := clipPeople(kept); err != nil || !reflect.DeepEqual(ids, []int{fx.carol.Id, fx.alice.Id}) {
		t.Fatalf("an edit from a client that doesn't send people: %+v, %v", kept, err)
	}

	cleared, err := edit(3, []int{})
	if err != nil || len(cleared.People) != 0 || cleared.Revision != 4 {
		t.Fatalf("clearing people: %+v, %v", cleared, err)
	}
	if listed := fx.listClips(t, video.Id); len(listed[0].People) != 0 || listed[0].Revision != 4 {
		t.Fatalf("listed after clearing = %+v", listed[0])
	}
}

func TestOnlyThisFamilysPeopleCanBeNamedOnAClip(t *testing.T) {
	fx := setupResultsFixture(t)
	video := fx.addReadyVideo(t, "show.mov", 60_000)
	clip := fx.createClip(t, CreateVideoClipRequest{VideoId: video.Id, StartMs: 1_000, EndMs: 5_000, PosterMs: 2_000, PersonIds: []int{fx.alice.Id}})
	stranger := fx.outsiderPerson(t)

	if _, err := callAs(t, fx, CreateVideoClip, CreateVideoClipRequest{VideoId: video.Id, StartMs: 1_000, EndMs: 5_000, PosterMs: 2_000, PersonIds: []int{fx.bob.Id, stranger.Id}}); err == nil {
		t.Fatal("a clip naming another family's person was saved")
	}
	if _, err := callAs(t, fx, CreateVideoClip, CreateVideoClipRequest{VideoId: video.Id, StartMs: 1_000, EndMs: 5_000, PosterMs: 2_000, PersonIds: []int{999_999}}); err == nil {
		t.Fatal("a clip naming a missing person was saved")
	}
	if _, err := callAs(t, fx, UpdateVideoClip, UpdateVideoClipRequest{Id: clip.Id, Revision: 1, StartMs: 1_000, EndMs: 5_000, PosterMs: 2_000, PersonIds: []int{stranger.Id}}); err == nil {
		t.Fatal("an edit naming another family's person was saved")
	}

	viewer := fx.member(t, "viewer@example.com", AccessView)
	if _, err := callAs(t, viewer, UpdateVideoClip, UpdateVideoClipRequest{Id: clip.Id, Revision: 1, StartMs: 1_000, EndMs: 5_000, PosterMs: 2_000, PersonIds: []int{fx.bob.Id}}); err == nil {
		t.Fatal("a view-only member changed a clip's people")
	}
	listed := viewer.listClips(t, video.Id)
	if len(listed) != 1 || listed[0].Revision != 1 {
		t.Fatalf("refused edits changed the clips: %+v", listed)
	}
	if ids, names := clipPeople(listed[0]); !reflect.DeepEqual(ids, []int{fx.alice.Id}) || !reflect.DeepEqual(names, []string{"Alice"}) {
		t.Fatalf("viewer sees people %v %v", ids, names)
	}
}

func TestDeletingAPersonRemovesThemFromClips(t *testing.T) {
	fx := setupResultsFixture(t)
	video := fx.addReadyVideo(t, "show.mov", 60_000)
	both := fx.createClip(t, CreateVideoClipRequest{VideoId: video.Id, StartMs: 1_000, EndMs: 5_000, PosterMs: 2_000, PersonIds: []int{fx.alice.Id, fx.bob.Id}})
	solo := fx.createClip(t, CreateVideoClipRequest{VideoId: video.Id, StartMs: 6_000, EndMs: 9_000, PosterMs: 7_000, PersonIds: []int{fx.alice.Id}})
	gone := fx.createClip(t, CreateVideoClipRequest{VideoId: video.Id, StartMs: 10_000, EndMs: 12_000, PosterMs: 11_000, PersonIds: []int{fx.alice.Id}})
	fx.removeClip(t, gone)

	if _, err := callAs(t, fx, DeletePerson, PersonDeletionRequest{PersonId: fx.alice.Id}); err != nil {
		t.Fatalf("DeletePerson: %v", err)
	}

	listed := fx.listClips(t, video.Id)
	if len(listed) != 2 {
		t.Fatalf("after deleting a person the video lists %+v", listed)
	}
	if records, _ := storedClips(t, fx.db, video.Id); records != 2 {
		t.Fatalf("%d clip records after deleting a person, want 2", records)
	}
	for _, clip := range listed {
		ids, _ := clipPeople(clip)
		switch clip.Id {
		case both.Id:
			if !reflect.DeepEqual(ids, []int{fx.bob.Id}) {
				t.Errorf("clip of both now names %v", ids)
			}
		case solo.Id:
			if len(ids) != 0 {
				t.Errorf("clip of the deleted person still names %v", ids)
			}
		}
		if clip.Revision != 2 {
			t.Errorf("clip %d revision %d after its people changed", clip.Id, clip.Revision)
		}
	}
}

func TestMergingPeopleMovesThemOnClips(t *testing.T) {
	fx := setupResultsFixture(t)
	video := fx.addReadyVideo(t, "show.mov", 60_000)
	fx.createClip(t, CreateVideoClipRequest{VideoId: video.Id, StartMs: 1_000, EndMs: 5_000, PosterMs: 2_000, PersonIds: []int{fx.alice.Id, fx.bob.Id}})
	fx.createClip(t, CreateVideoClipRequest{VideoId: video.Id, StartMs: 6_000, EndMs: 9_000, PosterMs: 7_000, PersonIds: []int{fx.carol.Id, fx.alice.Id}})

	if _, err := callAs(t, fx, MergePeople, MergePeopleRequest{SourcePersonId: fx.alice.Id, TargetPersonId: fx.bob.Id}); err != nil {
		t.Fatalf("MergePeople: %v", err)
	}

	listed := fx.listClips(t, video.Id)
	if ids, names := clipPeople(listed[0]); !reflect.DeepEqual(ids, []int{fx.bob.Id}) || !reflect.DeepEqual(names, []string{"Bob"}) {
		t.Errorf("clip of both after merging = %v %v", ids, names)
	}
	if ids, _ := clipPeople(listed[1]); !reflect.DeepEqual(ids, []int{fx.carol.Id, fx.bob.Id}) {
		t.Errorf("clip of Carol and the merged person = %v", ids)
	}
}

func choiceOrder(choices []ClipPersonChoice) (ids []int, cast []bool) {
	for _, c := range choices {
		ids = append(ids, c.Id)
		cast = append(cast, c.InCast)
	}
	return
}

func TestPeopleChoicesPutThePerformancesCastFirst(t *testing.T) {
	fx := setupResultsFixture(t)
	video := fx.addReadyVideo(t, "show.mov", 60_000)

	resp, err := callAs(t, fx, ListVideoClips, ListVideoClipsRequest{VideoId: video.Id})
	if err != nil {
		t.Fatal(err)
	}
	if ids, cast := choiceOrder(resp.People); !reflect.DeepEqual(ids, []int{fx.alice.Id, fx.bob.Id, fx.carol.Id}) || !reflect.DeepEqual(cast, []bool{false, false, false}) {
		t.Fatalf("unattached video offers %v cast %v", ids, cast)
	}

	solo := fx.createEntry(t, fx.season.Id, CreateEntryRequest{Name: "Carol's solo", Format: "solo", PersonIds: []int{fx.carol.Id}})
	appearance := fx.createAppearance(t, fx.event.Id, solo.Id, "")
	if _, err := callAs(t, fx, SetAppearancePhotos, SetAppearancePhotosRequest{AppearanceId: appearance.Id, PhotoIds: []int{video.Id}}); err != nil {
		t.Fatal(err)
	}

	viewer := fx.member(t, "viewer@example.com", AccessView)
	resp, err = callAs(t, viewer, ListVideoClips, ListVideoClipsRequest{VideoId: video.Id})
	if err != nil {
		t.Fatal(err)
	}
	if ids, cast := choiceOrder(resp.People); !reflect.DeepEqual(ids, []int{fx.carol.Id, fx.alice.Id, fx.bob.Id}) || !reflect.DeepEqual(cast, []bool{true, false, false}) {
		t.Fatalf("attached video offers %v cast %v", ids, cast)
	}
	if resp.People[0].Name != "Carol" {
		t.Fatalf("choice = %+v", resp.People[0])
	}
}

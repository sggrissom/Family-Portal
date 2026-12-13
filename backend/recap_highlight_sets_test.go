package backend

import (
	"reflect"
	"testing"

	"go.hasen.dev/vbolt"
)

func (fx highlightsFixture) recapOfHighlights(t *testing.T, show bool, personIds ...int) RecapInput {
	t.Helper()
	input := fx.recapInput(t, fx.appearance)
	input.IncludesShowHighlights = show
	input.HighlightPersonIds = personIds
	return input
}

func (fx highlightsFixture) publishHighlights(t *testing.T, input RecapInput) GetRecapResponse {
	t.Helper()
	token := recapTokenFromURL(t, fx.publishRecap(t, CreateRecapLinkRequest{EventId: fx.event.Id, Recap: input}).URL)
	resp, err := fx.readRecap(token)
	if err != nil {
		t.Fatalf("GetRecap() error = %v", err)
	}
	return resp
}

func personHighlightTitles(recap PublishedRecap) map[string][]string {
	sets := map[string][]string{}
	for _, person := range recap.PeopleHighlights {
		sets[person.Name] = highlightTitles(person.Highlights)
	}
	return sets
}

func TestRecapLinkCopiesOnlyTheIncludedHighlightsInTheirOrder(t *testing.T) {
	fx := setupHighlightsFixture(t)
	fx.setHighlights(t, fx.event.Id, 0, 0, fx.bow.Id, fx.song.Id)
	fx.setHighlights(t, fx.event.Id, fx.alice.Id, 0, fx.solo.Id, fx.song.Id)
	fx.setHighlights(t, fx.event.Id, fx.bob.Id, 0, fx.song.Id)

	recap := fx.publishHighlights(t, fx.recapOfHighlights(t, true, fx.alice.Id)).Recap

	if got := highlightTitles(recap.Highlights); !reflect.DeepEqual(got, []string{"Bow", "The song"}) {
		t.Errorf("show's highlights = %v, want [Bow The song]", got)
	}
	if got := personHighlightTitles(recap); !reflect.DeepEqual(got, map[string][]string{"Alice": {"Solo", "The song"}}) {
		t.Errorf("people's highlights = %v, want only Alice's [Solo The song]", got)
	}
}

func TestCoverClipOutsideTheIncludedSetsIsNoCover(t *testing.T) {
	fx := setupHighlightsFixture(t)
	fx.setHighlights(t, fx.event.Id, 0, 0, fx.song.Id)
	fx.setHighlights(t, fx.event.Id, fx.alice.Id, 0, fx.solo.Id)
	fx.setHighlights(t, fx.event.Id, fx.bob.Id, 0, fx.bow.Id)
	photo := fx.addFamilyPhoto(t, fx.familyId, nil)
	fx.attachPhotos(t, fx.appearance.Id, fx.video.Id, photo.Id)
	other := fx.otherFamily(t)
	otherVideo := other.addReadyVideo(t, "theirs.mov", 60_000)
	theirs := other.createClip(t, CreateVideoClipRequest{VideoId: otherVideo.Id, StartMs: 1_000, EndMs: 5_000, PosterMs: 2_000, Title: "Theirs"})

	for name, cover := range map[string]func(*RecapInput){
		"no such clip":          func(in *RecapInput) { in.PreviewClipId = 999999 },
		"another family's clip": func(in *RecapInput) { in.PreviewClipId = theirs.Id },
		"a photo and a clip":    func(in *RecapInput) { in.PreviewClipId, in.PreviewMediaId = fx.song.Id, photo.Id },
	} {
		input := fx.recapOfHighlights(t, true, fx.alice.Id)
		input.Routines[0].Performances[0].MediaIds = []int{photo.Id}
		cover(&input)
		if _, err := callAs(t, fx.resultsFixture, CreateRecapLink, CreateRecapLinkRequest{EventId: fx.event.Id, Recap: input}); err != ErrRecapPreviewNotHere {
			t.Errorf("%s: CreateRecapLink() error = %v, want %v", name, err, ErrRecapPreviewNotHere)
		}
	}

	for name, cover := range map[string]func(*RecapInput){
		"in a set left out":        func(in *RecapInput) { in.PreviewClipId = fx.bow.Id },
		"a person's set, unnamed":  func(in *RecapInput) { in.PreviewClipId, in.ShowsNames = fx.solo.Id, false },
		"the show's set, left out": func(in *RecapInput) { in.PreviewClipId, in.IncludesShowHighlights = fx.song.Id, false },
	} {
		input := fx.recapOfHighlights(t, true, fx.alice.Id)
		cover(&input)
		resp := fx.publishRecap(t, CreateRecapLinkRequest{EventId: fx.event.Id, Recap: input})
		vbolt.WithReadTx(fx.db, func(tx *vbolt.Tx) {
			if link := GetRecapLinkById(tx, resp.Link.Id); link.PreviewClipId != 0 || link.PreviewImageId != 0 {
				t.Errorf("%s: preview = clip %d, image %d, want none", name, link.PreviewClipId, link.PreviewImageId)
			}
		})
	}

	for _, clipId := range []int{fx.song.Id, fx.solo.Id} {
		input := fx.recapOfHighlights(t, true, fx.alice.Id)
		input.PreviewClipId = clipId
		resp := fx.publishRecap(t, CreateRecapLinkRequest{EventId: fx.event.Id, Recap: input})
		vbolt.WithReadTx(fx.db, func(tx *vbolt.Tx) {
			if link := GetRecapLinkById(tx, resp.Link.Id); link.PreviewClipId != clipId {
				t.Errorf("PreviewClipId = %d, want %d", link.PreviewClipId, clipId)
			}
		})
	}
}

func TestRecapLinkCopiesHighlightsOnlyFromTheIncludedPerformances(t *testing.T) {
	fx := setupHighlightsFixture(t)
	duet := fx.createEntry(t, fx.season.Id, CreateEntryRequest{Name: "Duet", Format: "duo", PersonIds: []int{fx.carol.Id}})
	duetShow := fx.createAppearance(t, fx.event.Id, duet.Id, "")
	duetVideo := fx.addReadyVideo(t, "duet.mov", 60_000)
	fx.attachPhotos(t, duetShow.Id, duetVideo.Id)
	carolsBit := fx.createClip(t, CreateVideoClipRequest{VideoId: duetVideo.Id, StartMs: 1_000, EndMs: 9_000, PosterMs: 2_000, Title: "Carol's bit", PersonIds: []int{fx.carol.Id}})

	fx.setHighlights(t, fx.event.Id, 0, 0, carolsBit.Id, fx.song.Id)
	fx.setHighlights(t, fx.event.Id, fx.alice.Id, 0, fx.solo.Id, carolsBit.Id)
	fx.setHighlights(t, fx.event.Id, fx.carol.Id, 0, carolsBit.Id)

	input := fx.recapOfHighlights(t, true, fx.alice.Id, fx.carol.Id)
	resp := fx.publishRecap(t, CreateRecapLinkRequest{EventId: fx.event.Id, Recap: input})
	read, err := fx.readRecap(recapTokenFromURL(t, resp.URL))
	if err != nil {
		t.Fatal(err)
	}
	if got := highlightTitles(read.Recap.Highlights); !reflect.DeepEqual(got, []string{"The song"}) {
		t.Errorf("show's highlights = %v, want only the included performance's [The song]", got)
	}
	if got := personHighlightTitles(read.Recap); !reflect.DeepEqual(got, map[string][]string{"Alice": {"Solo"}}) {
		t.Errorf("people's highlights = %v, want Alice's [Solo] and no Carol, who isn't in the included routines", got)
	}
	vbolt.WithReadTx(fx.db, func(tx *vbolt.Tx) {
		if link := GetRecapLinkById(tx, resp.Link.Id); len(link.Clips) != 2 {
			t.Errorf("link stored %d clips, want 2 from the included performance", len(link.Clips))
		}
	})
}

func TestRecuratingLeavesASentLinkAsItWas(t *testing.T) {
	fx := setupHighlightsFixture(t)
	show := fx.setHighlights(t, fx.event.Id, 0, 0, fx.song.Id, fx.bow.Id)
	alice := fx.setHighlights(t, fx.event.Id, fx.alice.Id, 0, fx.solo.Id)
	token := recapTokenFromURL(t, fx.publishRecap(t, CreateRecapLinkRequest{EventId: fx.event.Id, Recap: fx.recapOfHighlights(t, true, fx.alice.Id)}).URL)

	fx.setHighlights(t, fx.event.Id, 0, show.Revision, fx.bow.Id)
	fx.setHighlights(t, fx.event.Id, fx.alice.Id, alice.Revision, fx.song.Id, fx.solo.Id)
	fx.setHighlights(t, fx.event.Id, fx.bob.Id, 0, fx.song.Id)

	read, err := fx.readRecap(token)
	if err != nil {
		t.Fatal(err)
	}
	if got := highlightTitles(read.Recap.Highlights); !reflect.DeepEqual(got, []string{"The song", "Bow"}) {
		t.Errorf("show's highlights after re-curating = %v, want the sent [The song Bow]", got)
	}
	if got := personHighlightTitles(read.Recap); !reflect.DeepEqual(got, map[string][]string{"Alice": {"Solo"}}) {
		t.Errorf("people's highlights after re-curating = %v, want the sent Alice [Solo]", got)
	}
}

func TestHiddenNamesCarryOnlyTheShowsHighlights(t *testing.T) {
	fx := setupHighlightsFixture(t)
	fx.setHighlights(t, fx.event.Id, 0, 0, fx.song.Id)
	fx.setHighlights(t, fx.event.Id, fx.alice.Id, 0, fx.solo.Id)
	input := fx.recapOfHighlights(t, true, fx.alice.Id)
	input.ShowsNames = false
	resp := fx.publishRecap(t, CreateRecapLinkRequest{EventId: fx.event.Id, Recap: input})

	read, err := fx.readRecap(recapTokenFromURL(t, resp.URL))
	if err != nil {
		t.Fatal(err)
	}
	if got := highlightTitles(read.Recap.Highlights); !reflect.DeepEqual(got, []string{"The song"}) {
		t.Errorf("show's highlights = %v, want [The song]", got)
	}
	if len(read.Recap.PeopleHighlights) != 0 || len(read.Recap.Highlights[0].Names) != 0 {
		t.Errorf("unnamed link carries people's highlights %+v or names %v", read.Recap.PeopleHighlights, read.Recap.Highlights[0].Names)
	}
	vbolt.WithReadTx(fx.db, func(tx *vbolt.Tx) {
		if link := GetRecapLinkById(tx, resp.Link.Id); len(link.Clips) != 1 {
			t.Errorf("unnamed link stored %d clips, want only the show's one", len(link.Clips))
		}
	})
}

func TestAClipInTwoSetsIsOneHighlightWithOneRender(t *testing.T) {
	fx := setupHighlightsFixture(t)
	fx.setHighlights(t, fx.event.Id, 0, 0, fx.song.Id)
	fx.setHighlights(t, fx.event.Id, fx.alice.Id, 0, fx.solo.Id, fx.song.Id)
	fx.setHighlights(t, fx.event.Id, fx.bob.Id, 0, fx.song.Id)

	recap := fx.publishHighlights(t, fx.recapOfHighlights(t, true, fx.alice.Id, fx.bob.Id)).Recap

	indexes := map[string][]int{"show": {recap.Highlights[0].Index}}
	for _, person := range recap.PeopleHighlights {
		for _, h := range person.Highlights {
			indexes[person.Name] = append(indexes[person.Name], h.Index)
		}
	}
	song := indexes["show"][0]
	if !reflect.DeepEqual(indexes, map[string][]int{"show": {song}, "Alice": {1, song}, "Bob": {song}}) {
		t.Errorf("highlight indexes = %v, want the song at one index in every set", indexes)
	}
	var renders int
	vbolt.WithReadTx(fx.db, func(tx *vbolt.Tx) {
		vbolt.IterateAll(tx, ClipRenderBkt, func(_ int, _ ClipRender) bool { renders++; return true })
	})
	if renders != 4 {
		t.Errorf("%d renders requested, want 4: one stretch and one still for each of two clips", renders)
	}
}

func TestPeoplesHighlightsDropDeletedClips(t *testing.T) {
	fx := setupHighlightsFixture(t)
	fx.setHighlights(t, fx.event.Id, fx.alice.Id, 0, fx.solo.Id, fx.song.Id)
	fx.setHighlights(t, fx.event.Id, fx.bob.Id, 0, fx.solo.Id)
	token := recapTokenFromURL(t, fx.publishRecap(t, CreateRecapLinkRequest{EventId: fx.event.Id, Recap: fx.recapOfHighlights(t, true, fx.alice.Id, fx.bob.Id)}).URL)

	solo := fx.currentClip(t, fx.solo.Id)
	if _, err := callAs(t, fx.resultsFixture, DeleteVideoClip, DeleteVideoClipRequest{Id: solo.Id, Revision: solo.Revision}); err != nil {
		t.Fatal(err)
	}

	read, err := fx.readRecap(token)
	if err != nil {
		t.Fatal(err)
	}
	if got := personHighlightTitles(read.Recap); !reflect.DeepEqual(got, map[string][]string{"Alice": {"The song"}}) {
		t.Errorf("people's highlights = %v, want Alice's song only and no empty Bob", got)
	}
	if len(read.Recap.Highlights) != 0 {
		t.Errorf("show's highlights = %+v, want none: the show's set was empty", read.Recap.Highlights)
	}
}

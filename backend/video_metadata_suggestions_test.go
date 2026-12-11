package backend

import (
	"errors"
	"slices"
	"testing"

	"go.hasen.dev/vbolt"
)

func TestVideoMetadataSuggestionsMatchTranscriptWords(t *testing.T) {
	transcript := VideoTranscript{Status: TranscriptDone, Segments: []TranscriptSegment{
		{Text: "[music]"},
		{Text: "Thanks for watching!"},
		{Text: "Alice Chen and Bob saw the sea lions at the aquarium."},
		{Text: "Alice went with Annette."},
	}}
	tags := []Tag{{Id: 1, Name: "Sea lions"}, {Id: 2, Name: "Lions sea"}, {Id: 3, Name: "Aquarium"}}
	people := []Person{
		{Id: 1, Name: "Alice Chen"}, {Id: 2, Name: "Alice Perez"},
		{Id: 3, Name: "Bob Jones"}, {Id: 4, Name: "Ann"},
	}
	out := suggestVideoMetadata(transcript, true, tags, people, []int{3}, []int{3})
	if out.Title != transcript.Segments[2].Text || !slices.Equal(out.TagIds, []int{1}) ||
		!slices.Equal(out.People, []VideoPersonSuggestion{{Id: 1, Name: "Alice Chen"}}) {
		t.Fatalf("suggestions = %+v", out)
	}
}

func TestVideoMetadataSuggestionsSaveTogether(t *testing.T) {
	fx := setupVideoFixture(t)
	var video Image
	var tag Tag
	vbolt.WithWriteTx(fx.db, func(tx *vbolt.Tx) {
		video = Image{FamilyId: fx.familyId, OwnerUserId: fx.owner.Id, MediaKind: MediaVideo, Title: "My title"}
		createImage(tx, &video)
		tag = Tag{Id: vbolt.NextIntId(tx, TagBkt), FamilyId: fx.familyId, Name: "Aquarium"}
		vbolt.Write(tx, TagBkt, tag.Id, &tag)
		vbolt.SetTargetSingleTerm(tx, TagByFamilyIndex, tag.Id, tag.FamilyId)
		transcript := VideoTranscript{ImageId: video.Id, FamilyId: fx.familyId, Status: TranscriptDone,
			Segments: []TranscriptSegment{{Text: "Alice went to the aquarium."}}}
		writeVideoTranscriptTx(tx, &transcript)
		vbolt.TxCommit(tx)
	})

	req := GetVideoTranscriptRequest{Id: video.Id}
	suggestions, err := callAs(t, fx.resultsFixture, GetVideoMetadataSuggestions, req)
	if err != nil || suggestions.Title != "" || !slices.Equal(suggestions.TagIds, []int{tag.Id}) ||
		!slices.Equal(suggestions.People, []VideoPersonSuggestion{{Id: fx.alice.Id, Name: fx.alice.Name}}) {
		t.Fatalf("suggestions = %+v, %v", suggestions, err)
	}
	change := UpdatePhotoRequest{Id: video.Id, Title: "Aquarium trip", TagIds: suggestions.TagIds, AddPersonIds: []int{fx.alice.Id, -1}}
	if _, err := callAs(t, fx.resultsFixture, UpdatePhoto, change); err == nil {
		t.Fatal("invalid person should reject the complete edit")
	}
	after, err := callAs(t, fx.resultsFixture, GetPhoto, GetPhotoRequest{Id: video.Id})
	if err != nil || after.Image.Title != video.Title || len(after.Image.TagIds) != 0 || len(after.People) != 0 {
		t.Fatalf("failed edit left changes: %+v, %v", after, err)
	}

	change.AddPersonIds = []int{fx.alice.Id, fx.alice.Id}
	if _, err := callAs(t, fx.resultsFixture, UpdatePhoto, change); err != nil {
		t.Fatal(err)
	}
	after, err = callAs(t, fx.resultsFixture, GetPhoto, GetPhotoRequest{Id: video.Id})
	if err != nil || after.Image.Title != change.Title || !slices.Equal(after.Image.TagIds, []int{tag.Id}) ||
		len(after.People) != 1 || after.People[0].Id != fx.alice.Id {
		t.Fatalf("saved edit = %+v, %v", after, err)
	}
	if _, err := callAs(t, fx.resultsFixture, GetVideoMetadataSuggestions, GetVideoTranscriptRequest{Id: -1}); !errors.Is(err, ErrTranscriptNotFound) {
		t.Fatalf("missing video: %v", err)
	}
}

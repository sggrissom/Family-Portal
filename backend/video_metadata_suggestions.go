package backend

import (
	"slices"
	"strings"
	"unicode"

	"go.hasen.dev/vbeam"
)

type VideoPersonSuggestion struct {
	Id   int    `json:"id"`
	Name string `json:"name"`
}

type VideoMetadataSuggestions struct {
	Title  string                  `json:"title"`
	TagIds []int                   `json:"tagIds"`
	People []VideoPersonSuggestion `json:"people"`
}

const maxVideoMetadataSuggestions = 8

func suggestVideoMetadata(
	transcript VideoTranscript, suggestTitle bool, tags []Tag, people []Person, currentTags, currentPeople []int,
) (out VideoMetadataSuggestions) {
	out.TagIds = []int{}
	out.People = []VideoPersonSuggestion{}
	if transcript.Status != TranscriptDone {
		return
	}

	var lines [][]string
	for _, segment := range transcript.Segments {
		if isAnnotation(segment.Text) || isStockPhrase(segment.Text) {
			continue
		}
		words := searchFieldWords(segment.Text)
		lines = append(lines, words)
		if suggestTitle && out.Title == "" && len(words) >= 3 {
			out.Title = transcriptTitle(segment.Text)
		}
	}
	for _, tag := range tags {
		if len(out.TagIds) == maxVideoMetadataSuggestions {
			break
		}
		if !slices.Contains(currentTags, tag.Id) && transcriptMentions(lines, searchFieldWords(tag.Name)) {
			out.TagIds = append(out.TagIds, tag.Id)
		}
	}

	// Count even people who are already tagged, so a shared first name
	// doesn't become unambiguous merely because one of them is tagged.
	fullNames, firstNames := map[string]int{}, map[string]int{}
	for _, person := range people {
		words := searchFieldWords(person.Name)
		if len(words) > 0 {
			fullNames[strings.Join(words, " ")]++
			firstNames[words[0]]++
		}
	}
	for _, person := range people {
		if len(out.People) == maxVideoMetadataSuggestions {
			break
		}
		words := searchFieldWords(person.Name)
		if len(words) == 0 || person.IsPregnancy || slices.Contains(currentPeople, person.Id) {
			continue
		}
		fullMatch := len(words) > 1 && fullNames[strings.Join(words, " ")] == 1 && transcriptMentions(lines, words)
		firstMatch := firstNames[words[0]] == 1 && transcriptMentions(lines, words[:1])
		if fullMatch || firstMatch {
			out.People = append(out.People, VideoPersonSuggestion{Id: person.Id, Name: person.Name})
		}
	}
	return
}

func transcriptMentions(lines [][]string, phrase []string) bool {
	if len(phrase) == 0 {
		return false
	}
	for _, words := range lines {
		for i := 0; i+len(phrase) <= len(words); i++ {
			if slices.Equal(words[i:i+len(phrase)], phrase) {
				return true
			}
		}
	}
	return false
}

func transcriptTitle(text string) string {
	const maxRunes = 80
	text = strings.Join(strings.Fields(text), " ")
	runes := []rune(text)
	if len(runes) <= maxRunes {
		return text
	}
	end := maxRunes - 1
	for end > maxRunes/2 && !unicode.IsSpace(runes[end]) {
		end--
	}
	if end == maxRunes/2 {
		end = maxRunes - 1
	}
	return strings.TrimSpace(string(runes[:end])) + "…"
}

func GetVideoMetadataSuggestions(ctx *vbeam.Context, req GetVideoTranscriptRequest) (VideoMetadataSuggestions, error) {
	user, authErr := GetAuthUser(ctx)
	if authErr != nil {
		return VideoMetadataSuggestions{}, ErrAuthFailure
	}
	image := GetImageById(ctx.Tx, req.Id)
	if image.Id == 0 || !image.IsVideo() || !CanAccessFamily(ctx.Tx, user, image.FamilyId, AccessContribute) {
		return VideoMetadataSuggestions{}, ErrTranscriptNotFound
	}
	transcript, found := GetVideoTranscriptRecord(ctx.Tx, image.Id)
	if !found || transcript.Status != TranscriptDone {
		return VideoMetadataSuggestions{TagIds: []int{}, People: []VideoPersonSuggestion{}}, nil
	}
	var currentPeople []int
	for _, person := range GetPhotoPeople(ctx.Tx, image.Id) {
		currentPeople = append(currentPeople, person.Id)
	}
	return suggestVideoMetadata(
		transcript, image.Title == "" || image.Title == defaultMediaTitle(image),
		getTagsByFamily(ctx.Tx, image.FamilyId), GetFamilyOwnPeople(ctx.Tx, image.FamilyId),
		GetPhotoTagIds(ctx.Tx, image.Id), currentPeople,
	), nil
}

package backend

import (
	"fmt"
	"net/http"
	"strconv"
	"time"

	"go.hasen.dev/vbolt"
)

const recapPortraitPattern = "GET " + RecapPathPrefix + "{token}/media/people/{index}"

func recapPortraitURL(token string, index int) string {
	return fmt.Sprintf("%s%s/media/people/%d", RecapPathPrefix, token, index)
}

// pickRecapPortraits keeps the profile photo of each cast member who has one,
// in the order they first appear in the recap.
func pickRecapPortraits(tx *vbolt.Tx, familyId int, in RecapInput) []RecapPortraitPick {
	var picks []RecapPortraitPick
	seen := make(map[int]bool)
	for _, routine := range in.Routines {
		for _, member := range GetEntryMembers(tx, routine.EntryId) {
			if seen[member.PersonId] {
				continue
			}
			seen[member.PersonId] = true
			person := GetPersonById(tx, member.PersonId)
			if person.Id == 0 || !familyPagePhotoOk(tx, familyId, person.ProfilePhotoId) {
				continue
			}
			if _, found := FindPersonFamily(tx, person.Id, familyId); !found {
				continue
			}
			picks = append(picks, RecapPortraitPick{
				Name:      person.Name,
				ImageId:   person.ProfilePhotoId,
				CropX:     person.ProfileCropX,
				CropY:     person.ProfileCropY,
				CropScale: person.ProfileCropScale,
			})
		}
	}
	return picks
}

func liveRecapPortrait(tx *vbolt.Tx, link RecapLink, index int) (Image, bool) {
	if index < 0 || index >= len(link.Portraits) {
		return Image{}, false
	}
	pick := link.Portraits[index]
	if !familyPagePhotoOk(tx, link.FamilyId, pick.ImageId) {
		return Image{}, false
	}
	return GetImageById(tx, pick.ImageId), true
}

func addRecapPortraits(tx *vbolt.Tx, link RecapLink, at recapAddress, recap *PublishedRecap) {
	for i, pick := range link.Portraits {
		url, ok := at.portrait(tx, link, i)
		if !ok {
			continue
		}
		recap.People = append(recap.People, RecapPerson{
			Name:      pick.Name,
			Portrait:  url,
			CropX:     pick.CropX,
			CropY:     pick.CropY,
			CropScale: pick.CropScale,
		})
	}
}

// serveRecapPortrait serves only the medium copy of a portrait the sender
// chose to show, with the same 404 for every unavailable case.
func serveRecapPortrait(w http.ResponseWriter, r *http.Request) {
	setRecapHeaders(w)
	indexText := r.PathValue("index")
	index, err := strconv.Atoi(indexText)
	var image Image
	ok := false
	if err == nil && strconv.Itoa(index) == indexText && r.URL.Query().Get("size") == MediumSize.Name {
		vbolt.WithReadTx(appDb, func(tx *vbolt.Tx) {
			link, found := findRecapLinkByToken(tx, r.PathValue("token"))
			if found && link.liveAt(time.Now()) {
				image, ok = liveRecapPortrait(tx, link, index)
			}
		})
	}
	if !ok {
		http.NotFound(w, r)
		return
	}
	servePhotoVariant(w, r, image, MediumSize)
}

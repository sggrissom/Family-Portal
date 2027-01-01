package backend

import (
	"slices"

	"go.hasen.dev/vbeam"
	"go.hasen.dev/vbolt"
)

// ImmediatePeople is the one rule for who the user sees by default. The primary
// household's choice wins for anyone on its roster; anyone else is immediate if
// any other household the user belongs to has them as immediate. Whoever is
// missing is extended, or not on any of the user's rosters.
func ImmediatePeople(tx *vbolt.Tx, user User) map[int]bool {
	immediate := make(map[int]bool)
	settled := make(map[int]bool)
	for _, familyId := range familiesVisibleTo(tx, user) {
		for _, row := range GetFamilyRoster(tx, familyId) {
			if familyId == user.FamilyId {
				settled[row.PersonId] = true
			} else if settled[row.PersonId] {
				continue
			}
			if !row.Extended {
				immediate[row.PersonId] = true
			}
		}
	}
	return immediate
}

// BelongsOnHome is the one rule for which records Home shows, given the user's
// ImmediatePeople and everyone on the record: any immediate person is enough,
// and so is nobody at all. For a photo, ask photoBelongsOnHome.
func BelongsOnHome(immediate map[int]bool, personIds []int) bool {
	return len(personIds) == 0 || slices.ContainsFunc(personIds, func(id int) bool { return immediate[id] })
}

// photoBelongsOnHome judges a photo by its tags. With nobody tagged, it belongs
// to the people of the moments, performances and events it is attached to.
func photoBelongsOnHome(tx *vbolt.Tx, immediate map[int]bool, photoId int) bool {
	personIds := taggedPersonIds(tx, photoId)
	if len(personIds) == 0 {
		personIds = attachedPersonIds(tx, photoId)
	}
	return BelongsOnHome(immediate, personIds)
}

func attachedPersonIds(tx *vbolt.Tx, photoId int) (personIds []int) {
	for _, link := range milestonePhotoLinks(tx, MilestonePhotoByPhotoIndex, photoId) {
		personIds = append(personIds, GetMilestoneById(tx, link.MilestoneId).PersonId)
	}
	for id := range performanceCastIds(tx, photoId) {
		personIds = append(personIds, id)
	}
	for _, join := range readByTerm(tx, EventPhotoByPhotoIndex, EventPhotoBkt, photoId) {
		for _, appearance := range GetEventAppearances(tx, join.EventId) {
			personIds = append(personIds, GetEntryPersonIds(tx, appearance.EntryId)...)
		}
	}
	return
}

// HouseholdPeople is one household's roster with its own choice, which can
// differ from what the signed-in user sees.
type HouseholdPeople struct {
	FamilyId    int    `json:"familyId"`
	Name        string `json:"name"`
	PersonIds   []int  `json:"personIds"`
	ExtendedIds []int  `json:"extendedIds"`
}

type ListHouseholdPeopleResponse struct {
	Households []HouseholdPeople `json:"households"`
}

func householdPeople(tx *vbolt.Tx, familyId int) HouseholdPeople {
	household := HouseholdPeople{
		FamilyId: familyId, Name: GetFamily(tx, familyId).Name,
		PersonIds: []int{}, ExtendedIds: []int{},
	}
	for _, row := range GetFamilyRoster(tx, familyId) {
		household.PersonIds = append(household.PersonIds, row.PersonId)
		if row.Extended {
			household.ExtendedIds = append(household.ExtendedIds, row.PersonId)
		}
	}
	return household
}

// ListHouseholdPeople answers for every household the user belongs to, primary
// first.
func ListHouseholdPeople(ctx *vbeam.Context, req Empty) (resp ListHouseholdPeopleResponse, err error) {
	user, authErr := GetAuthUser(ctx)
	if authErr != nil {
		err = ErrAuthFailure
		return
	}
	resp.Households = []HouseholdPeople{}
	for _, familyId := range familiesVisibleTo(ctx.Tx, user) {
		resp.Households = append(resp.Households, householdPeople(ctx.Tx, familyId))
	}
	return
}

func canChoosePeople(tx *vbolt.Tx, user User) bool {
	return slices.ContainsFunc(familiesVisibleTo(tx, user), func(familyId int) bool {
		return CanAccessFamily(tx, user, familyId, AccessAdmin) && len(GetFamilyRoster(tx, familyId)) > 0
	})
}

type SetPeopleExtendedRequest struct {
	FamilyId  int   `json:"familyId"`
	PersonIds []int `json:"personIds"`
	Extended  bool  `json:"extended"`
}

type SetPeopleExtendedResponse struct {
	Household HouseholdPeople `json:"household"`
}

// SetPeopleExtended moves people between a household's immediate and extended
// family. It moves everyone named or nobody.
func SetPeopleExtended(ctx *vbeam.Context, req SetPeopleExtendedRequest) (resp SetPeopleExtendedResponse, err error) {
	user, authErr := GetAuthUser(ctx)
	if authErr != nil {
		err = ErrAuthFailure
		return
	}
	familyId, err := ResolveActingFamily(ctx.Tx, user, req.FamilyId, AccessAdmin)
	if err != nil {
		return
	}

	vbeam.UseWriteTx(ctx)
	roster := make(map[int]PersonFamily)
	for _, row := range GetFamilyRoster(ctx.Tx, familyId) {
		roster[row.PersonId] = row
	}
	for _, personId := range req.PersonIds {
		if _, onRoster := roster[personId]; !onRoster {
			err = ErrPersonNotOnRoster
			return
		}
	}
	for _, personId := range req.PersonIds {
		row := roster[personId]
		row.Extended = req.Extended
		vbolt.Write(ctx.Tx, PersonFamilyBkt, row.Id, &row)
	}
	resp.Household = householdPeople(ctx.Tx, familyId)
	vbolt.TxCommit(ctx.Tx)
	return
}

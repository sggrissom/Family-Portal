package backend

import (
	"errors"
	"family/cfg"
	"slices"
	"sort"
	"time"

	"go.hasen.dev/vbeam"
	"go.hasen.dev/vbolt"
	"go.hasen.dev/vpack"
)

func RegisterHighlightMethods(app *vbeam.Application) {
	vbeam.RegisterProc(app, GetEventHighlights)
	vbeam.RegisterProc(app, SetHighlights)
}

// HighlightSet is the family's ordered clips for one person at one event;
// PersonId 0 is the event's own set. A set with no clips is not stored.
type HighlightSet struct {
	Id        int       `json:"id"`
	FamilyId  int       `json:"familyId"`
	EventId   int       `json:"eventId"`
	PersonId  int       `json:"personId"`
	ClipIds   []int     `json:"clipIds"`
	Revision  int       `json:"revision"`
	UpdatedAt time.Time `json:"updatedAt"`
}

func PackHighlightSet(self *HighlightSet, buf *vpack.Buffer) {
	vpack.Version(1, buf)
	vpack.Int(&self.Id, buf)
	vpack.Int(&self.FamilyId, buf)
	vpack.Int(&self.EventId, buf)
	vpack.Int(&self.PersonId, buf)
	vpack.Slice(&self.ClipIds, vpack.Int, buf)
	vpack.Int(&self.Revision, buf)
	vpack.Time(&self.UpdatedAt, buf)
}

var HighlightSetBkt = vbolt.Bucket(&cfg.Info, "highlight_sets", vpack.FInt, PackHighlightSet)
var HighlightSetByEventIndex = vbolt.Index(&cfg.Info, "highlight_sets_by_event", vpack.FInt, vpack.FInt)
var HighlightSetByPersonIndex = vbolt.Index(&cfg.Info, "highlight_sets_by_person", vpack.FInt, vpack.FInt)
var HighlightSetByClipIndex = vbolt.Index(&cfg.Info, "highlight_sets_by_clip", vpack.FInt, vpack.FInt)
var HighlightSetByFamilyIndex = vbolt.Index(&cfg.Info, "highlight_sets_by_family", vpack.FInt, vpack.FInt)

var ErrHighlightsChanged = errors.New("Someone else changed these highlights after you opened them. Reload to see their changes.")
var ErrHighlightClipNotHere = errors.New("Highlights can only hold clips from this event's performance videos")
var ErrHighlightPersonNotInCast = errors.New("Highlights are only for people who performed at this event")

func GetEventHighlightSets(tx *vbolt.Tx, eventId int) []HighlightSet {
	return readByTerm(tx, HighlightSetByEventIndex, HighlightSetBkt, eventId)
}

func getHighlightSet(tx *vbolt.Tx, eventId, personId int) HighlightSet {
	for _, set := range GetEventHighlightSets(tx, eventId) {
		if set.PersonId == personId {
			return set
		}
	}
	return HighlightSet{}
}

func writeHighlightSetTx(tx *vbolt.Tx, set HighlightSet) {
	if len(set.ClipIds) == 0 {
		deleteHighlightSetTx(tx, set.Id)
		return
	}
	var personTerms []int
	if set.PersonId != 0 {
		personTerms = []int{set.PersonId}
	}
	vbolt.Write(tx, HighlightSetBkt, set.Id, &set)
	vbolt.SetTargetSingleTerm(tx, HighlightSetByEventIndex, set.Id, set.EventId)
	vbolt.SetTargetTermsPlain(tx, HighlightSetByPersonIndex, set.Id, personTerms)
	vbolt.SetTargetTermsPlain(tx, HighlightSetByClipIndex, set.Id, set.ClipIds)
	vbolt.SetTargetSingleTerm(tx, HighlightSetByFamilyIndex, set.Id, set.FamilyId)
}

func deleteHighlightSetTx(tx *vbolt.Tx, id int) {
	if id == 0 {
		return
	}
	vbolt.Delete(tx, HighlightSetBkt, id)
	vbolt.SetTargetSingleTerm(tx, HighlightSetByEventIndex, id, -1)
	vbolt.SetTargetTermsPlain(tx, HighlightSetByPersonIndex, id, nil)
	vbolt.SetTargetTermsPlain(tx, HighlightSetByClipIndex, id, nil)
	vbolt.SetTargetSingleTerm(tx, HighlightSetByFamilyIndex, id, -1)
}

// eventStage is what an event's highlights may hold: the clips of the
// family's videos attached to its performances, in show order, and the
// people who performed.
type eventStage struct {
	clips        []VideoClip
	byId         map[int]VideoClip
	appearanceOf map[int]int
	videos       map[int]Image
	cast         []int
}

func readEventStage(tx *vbolt.Tx, event Event) eventStage {
	stage := eventStage{byId: map[int]VideoClip{}, appearanceOf: map[int]int{}, videos: map[int]Image{}}
	appearances := GetEventAppearances(tx, event.Id)
	sort.SliceStable(appearances, func(i, j int) bool {
		at, bt := appearances[i].OccurredAt, appearances[j].OccurredAt
		if at.IsZero() {
			at = event.StartDate
		}
		if bt.IsZero() {
			bt = event.StartDate
		}
		if !at.Equal(bt) {
			return at.Before(bt)
		}
		return appearances[i].Id < appearances[j].Id
	})
	for _, appearance := range appearances {
		for _, id := range GetEntryPersonIds(tx, appearance.EntryId) {
			if !slices.Contains(stage.cast, id) {
				stage.cast = append(stage.cast, id)
			}
		}
		for _, videoId := range GetAppearancePhotoIds(tx, appearance.Id) {
			video := GetImageById(tx, videoId)
			if video.FamilyId != event.FamilyId || !video.IsVideo() || video.Status == PhotoFailed {
				continue
			}
			for _, clip := range GetVideoClips(tx, video.Id) {
				if _, seen := stage.byId[clip.Id]; seen || clip.Unplayable || clip.FamilyId != event.FamilyId {
					continue
				}
				stage.byId[clip.Id] = clip
				stage.appearanceOf[clip.Id] = appearance.Id
				stage.videos[video.Id] = video
				stage.clips = append(stage.clips, clip)
			}
		}
	}
	return stage
}

func (s eventStage) inCast(personId int) bool {
	return slices.Contains(s.cast, personId)
}

func (s eventStage) view(set HighlightSet, personId int, name string) EventHighlightSet {
	view := EventHighlightSet{PersonId: personId, Name: name, Revision: set.Revision, Clips: []VideoClip{}}
	for _, id := range set.ClipIds {
		if clip, ok := s.byId[id]; ok {
			view.Clips = append(view.Clips, clip)
		}
	}
	return view
}

type EventHighlightsRequest struct {
	EventId int `json:"eventId"`
}

// EventHighlightSet is one set as the event page shows it: the event's own
// when PersonId is 0, otherwise one cast member's.
type EventHighlightSet struct {
	PersonId int         `json:"personId"`
	Name     string      `json:"name"`
	Revision int         `json:"revision"`
	Clips    []VideoClip `json:"clips"`
}

type EventHighlightsResponse struct {
	EventId int                 `json:"eventId"`
	Show    EventHighlightSet   `json:"show"`
	People  []EventHighlightSet `json:"people"`
	Clips   []VideoClip         `json:"clips"`
}

func GetEventHighlights(ctx *vbeam.Context, req EventHighlightsRequest) (resp EventHighlightsResponse, err error) {
	user, authErr := GetAuthUser(ctx)
	if authErr != nil {
		err = ErrAuthFailure
		return
	}
	event, err := getEventForUser(ctx.Tx, req.EventId, user, AccessView)
	if err != nil {
		return
	}
	stage := readEventStage(ctx.Tx, event)
	sets := map[int]HighlightSet{}
	for _, set := range GetEventHighlightSets(ctx.Tx, event.Id) {
		sets[set.PersonId] = set
	}
	resp.EventId = event.Id
	resp.Show = stage.view(sets[0], 0, "")
	resp.People = []EventHighlightSet{}
	for _, personId := range stage.cast {
		person := GetPersonById(ctx.Tx, personId)
		if person.Id == 0 {
			continue
		}
		resp.People = append(resp.People, stage.view(sets[personId], personId, person.Name))
	}
	sort.SliceStable(resp.People, func(i, j int) bool {
		if resp.People[i].Name != resp.People[j].Name {
			return resp.People[i].Name < resp.People[j].Name
		}
		return resp.People[i].PersonId < resp.People[j].PersonId
	})
	resp.Clips = append([]VideoClip{}, stage.clips...)
	return
}

type SetHighlightsRequest struct {
	EventId  int   `json:"eventId"`
	PersonId int   `json:"personId"`
	Revision int   `json:"revision"`
	ClipIds  []int `json:"clipIds"`
}

type SetHighlightsResponse struct {
	Highlights EventHighlightSet `json:"highlights"`
}

func SetHighlights(ctx *vbeam.Context, req SetHighlightsRequest) (resp SetHighlightsResponse, err error) {
	user, authErr := GetAuthUser(ctx)
	if authErr != nil {
		err = ErrAuthFailure
		return
	}
	vbeam.UseWriteTx(ctx)
	event, err := getEventForUser(ctx.Tx, req.EventId, user, AccessContribute)
	if err != nil {
		return
	}
	stage := readEventStage(ctx.Tx, event)
	var name string
	if req.PersonId != 0 {
		if !stage.inCast(req.PersonId) {
			err = ErrHighlightPersonNotInCast
			return
		}
		name = GetPersonById(ctx.Tx, req.PersonId).Name
	}
	clipIds := []int{}
	for _, id := range req.ClipIds {
		if _, ok := stage.byId[id]; !ok {
			err = ErrHighlightClipNotHere
			return
		}
		if !slices.Contains(clipIds, id) {
			clipIds = append(clipIds, id)
		}
	}
	set := getHighlightSet(ctx.Tx, event.Id, req.PersonId)
	if req.Revision != set.Revision {
		err = ErrHighlightsChanged
		return
	}
	if set.Id == 0 {
		if len(clipIds) == 0 {
			resp.Highlights = stage.view(set, req.PersonId, name)
			vbolt.TxCommit(ctx.Tx)
			return
		}
		set = HighlightSet{Id: vbolt.NextIntId(ctx.Tx, HighlightSetBkt), FamilyId: event.FamilyId, EventId: event.Id, PersonId: req.PersonId}
	}
	set.ClipIds = clipIds
	set.Revision++
	set.UpdatedAt = time.Now()
	writeHighlightSetTx(ctx.Tx, set)
	if len(clipIds) == 0 {
		set = HighlightSet{}
	}
	resp.Highlights = stage.view(set, req.PersonId, name)
	vbolt.TxCommit(ctx.Tx)
	return
}

func removeClipFromHighlightsTx(tx *vbolt.Tx, clipId int) {
	for _, set := range readByTerm(tx, HighlightSetByClipIndex, HighlightSetBkt, clipId) {
		set.ClipIds = slices.DeleteFunc(set.ClipIds, func(id int) bool { return id == clipId })
		set.Revision++
		set.UpdatedAt = time.Now()
		writeHighlightSetTx(tx, set)
	}
}

func deletePersonHighlightsTx(tx *vbolt.Tx, personId int) {
	for _, set := range readByTerm(tx, HighlightSetByPersonIndex, HighlightSetBkt, personId) {
		deleteHighlightSetTx(tx, set.Id)
	}
}

func deleteEventHighlightsTx(tx *vbolt.Tx, eventId int) {
	for _, set := range GetEventHighlightSets(tx, eventId) {
		deleteHighlightSetTx(tx, set.Id)
	}
}

// moveHighlightsToPersonTx gives the target the source's sets, appending
// to the target's own set at the same event.
func moveHighlightsToPersonTx(tx *vbolt.Tx, fromPersonId, toPersonId int) {
	for _, set := range readByTerm(tx, HighlightSetByPersonIndex, HighlightSetBkt, fromPersonId) {
		target := getHighlightSet(tx, set.EventId, toPersonId)
		if target.Id == 0 {
			set.PersonId = toPersonId
			set.Revision++
			set.UpdatedAt = time.Now()
			writeHighlightSetTx(tx, set)
			continue
		}
		for _, id := range set.ClipIds {
			if !slices.Contains(target.ClipIds, id) {
				target.ClipIds = append(target.ClipIds, id)
			}
		}
		target.Revision++
		target.UpdatedAt = time.Now()
		writeHighlightSetTx(tx, target)
		deleteHighlightSetTx(tx, set.Id)
	}
}

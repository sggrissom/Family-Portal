package backend

import (
	"errors"
	"sort"
	"strings"
	"time"

	"go.hasen.dev/vbeam"
	"go.hasen.dev/vbolt"
)

func RegisterActivityViewMethods(app *vbeam.Application) {
	vbeam.RegisterProc(app, GetSeasonOverview)
	vbeam.RegisterProc(app, GetEventDetail)
	vbeam.RegisterProc(app, GetEntryHistory)
	vbeam.RegisterProc(app, GetPersonSeason)
	vbeam.RegisterProc(app, ListActivityVocabulary)
	vbeam.RegisterProc(app, GetActivitiesHome)
}

var ErrPersonNotFound = errors.New("Person not found or not in your family")

type SeasonSummary struct {
	Id        int       `json:"id"`
	Name      string    `json:"name"`
	Kind      string    `json:"kind"`
	StartDate time.Time `json:"startDate"`
	EndDate   time.Time `json:"endDate"`
}

type EventSummary struct {
	Noncompetitive bool      `json:"noncompetitive"`
	Id             int       `json:"id"`
	Name           string    `json:"name"`
	Host           string    `json:"host"`
	Location       string    `json:"location"`
	StartDate      time.Time `json:"startDate"`
	EndDate        time.Time `json:"endDate"`
}

func seasonSummary(tx *vbolt.Tx, season Season) SeasonSummary {
	return SeasonSummary{
		Id: season.Id, Name: season.Name,
		Kind:      GetActivityById(tx, season.ActivityId).Kind,
		StartDate: season.StartDate, EndDate: season.EndDate,
	}
}

func eventSummary(event Event) EventSummary {
	return EventSummary{
		Noncompetitive: event.Noncompetitive,
		Id:             event.Id, Name: event.Name, Host: event.Host, Location: event.Location,
		StartDate: event.StartDate, EndDate: event.EndDate,
	}
}

type AppearanceDetail struct {
	Appearance Appearance   `json:"appearance"`
	Results    []Result     `json:"results"`
	PhotoIds   []int        `json:"photoIds"`
	Media      []MediaRef   `json:"media"`
	Entry      Entry        `json:"entry"`
	Event      EventSummary `json:"event"`
}

func appearanceDetail(tx *vbolt.Tx, user User, appearance Appearance, entry Entry, event EventSummary) AppearanceDetail {
	view := appearanceView(tx, user, appearance)
	return AppearanceDetail{
		Appearance: view.Appearance,
		Results:    view.Results,
		PhotoIds:   view.PhotoIds,
		Media:      view.Media,
		Entry:      entry,
		Event:      event,
	}
}

func appearanceOrder(a, b AppearanceDetail) bool {
	return performanceBefore(a.Appearance, a.Event.StartDate, b.Appearance, b.Event.StartDate)
}

// performanceBefore orders performances by when they happened, falling back
// to their event's start date, then by id.
func performanceBefore(a Appearance, aEventStart time.Time, b Appearance, bEventStart time.Time) bool {
	at, bt := a.OccurredAt, b.OccurredAt
	if at.IsZero() {
		at = aEventStart
	}
	if bt.IsZero() {
		bt = bEventStart
	}
	if !at.Equal(bt) {
		return at.Before(bt)
	}
	return a.Id < b.Id
}

type eventCache map[int]EventSummary

func (c eventCache) get(tx *vbolt.Tx, eventId int) EventSummary {
	if summary, ok := c[eventId]; ok {
		return summary
	}
	summary := eventSummary(GetEventById(tx, eventId))
	c[eventId] = summary
	return summary
}

type entryCache map[int]Entry

func (c entryCache) get(tx *vbolt.Tx, entryId int) Entry {
	if entry, ok := c[entryId]; ok {
		return entry
	}
	entry := GetEntryById(tx, entryId)
	c[entryId] = entry
	return entry
}

type GetSeasonOverviewRequest struct {
	SeasonId int `json:"seasonId"`
}

type GetSeasonOverviewResponse struct {
	Activity    Activity         `json:"activity"`
	Season      Season           `json:"season"`
	Events      []Event          `json:"events"`
	Entries     []EntryView      `json:"entries"`
	Appearances []AppearanceView `json:"appearances"`
}

func GetSeasonOverview(ctx *vbeam.Context, req GetSeasonOverviewRequest) (resp GetSeasonOverviewResponse, err error) {
	user, authErr := GetAuthUser(ctx)
	if authErr != nil {
		err = ErrAuthFailure
		return
	}

	season, err := getSeasonForUser(ctx.Tx, req.SeasonId, user, AccessView)
	if err != nil {
		return
	}

	resp.Season = season
	resp.Activity = GetActivityById(ctx.Tx, season.ActivityId)

	resp.Events = seasonEvents(ctx.Tx, season.Id)
	resp.Entries = seasonEntryViews(ctx.Tx, season.Id)

	resp.Appearances = []AppearanceView{}
	for _, event := range resp.Events {
		for _, appearance := range GetEventAppearances(ctx.Tx, event.Id) {
			resp.Appearances = append(resp.Appearances, appearanceView(ctx.Tx, user, appearance))
		}
	}
	return
}

func seasonEvents(tx *vbolt.Tx, seasonId int) []Event {
	events := GetSeasonEvents(tx, seasonId)
	sort.Slice(events, func(i, j int) bool {
		if !events[i].StartDate.Equal(events[j].StartDate) {
			return events[i].StartDate.Before(events[j].StartDate)
		}
		return events[i].Id < events[j].Id
	})
	return events
}

func seasonEntryViews(tx *vbolt.Tx, seasonId int) []EntryView {
	entries := GetSeasonEntries(tx, seasonId)
	sort.Slice(entries, func(i, j int) bool {
		if entries[i].Name != entries[j].Name {
			return entries[i].Name < entries[j].Name
		}
		return entries[i].Id < entries[j].Id
	})
	views := make([]EntryView, 0, len(entries))
	for _, entry := range entries {
		views = append(views, entryView(tx, entry))
	}
	return views
}

type GetEventDetailRequest struct {
	EventId int `json:"eventId"`
}

type GetEventDetailResponse struct {
	Event       Event              `json:"event"`
	Season      SeasonSummary      `json:"season"`
	PhotoIds    []int              `json:"photoIds"`
	Media       []MediaRef         `json:"media"`
	Appearances []AppearanceDetail `json:"appearances"`
	// Activity, Events and Entries are the season around the event, for
	// navigating between events and recording each entry.
	Activity Activity    `json:"activity"`
	Events   []Event     `json:"events"`
	Entries  []EntryView `json:"entries"`
}

func GetEventDetail(ctx *vbeam.Context, req GetEventDetailRequest) (resp GetEventDetailResponse, err error) {
	user, authErr := GetAuthUser(ctx)
	if authErr != nil {
		err = ErrAuthFailure
		return
	}

	event, err := getEventForUser(ctx.Tx, req.EventId, user, AccessView)
	if err != nil {
		return
	}

	season := GetSeasonById(ctx.Tx, event.SeasonId)
	resp.Event = event
	resp.Activity = GetActivityById(ctx.Tx, season.ActivityId)
	resp.Season = SeasonSummary{
		Id: season.Id, Name: season.Name, Kind: resp.Activity.Kind,
		StartDate: season.StartDate, EndDate: season.EndDate,
	}
	resp.Events = seasonEvents(ctx.Tx, season.Id)
	resp.Entries = seasonEntryViews(ctx.Tx, season.Id)
	resp.PhotoIds, resp.Media = visibleMedia(ctx.Tx, user, GetEventPhotoIds(ctx.Tx, event.Id))

	summary := eventSummary(event)
	entries := entryCache{}
	resp.Appearances = []AppearanceDetail{}
	for _, appearance := range GetEventAppearances(ctx.Tx, event.Id) {
		resp.Appearances = append(resp.Appearances, appearanceDetail(ctx.Tx, user, appearance, entries.get(ctx.Tx, appearance.EntryId), summary))
	}
	sort.Slice(resp.Appearances, func(i, j int) bool {
		return appearanceOrder(resp.Appearances[i], resp.Appearances[j])
	})
	return
}

type GetEntryHistoryRequest struct {
	EntryId int `json:"entryId"`
}

type GetEntryHistoryResponse struct {
	Entry       EntryView          `json:"entry"`
	Season      SeasonSummary      `json:"season"`
	Appearances []AppearanceDetail `json:"appearances"`
}

func GetEntryHistory(ctx *vbeam.Context, req GetEntryHistoryRequest) (resp GetEntryHistoryResponse, err error) {
	user, authErr := GetAuthUser(ctx)
	if authErr != nil {
		err = ErrAuthFailure
		return
	}

	entry, err := getEntryForUser(ctx.Tx, req.EntryId, user, AccessView)
	if err != nil {
		return
	}

	resp.Entry = entryView(ctx.Tx, entry)
	resp.Season = seasonSummary(ctx.Tx, GetSeasonById(ctx.Tx, entry.SeasonId))

	events := eventCache{}
	resp.Appearances = []AppearanceDetail{}
	for _, appearance := range GetEntryAppearances(ctx.Tx, entry.Id) {
		resp.Appearances = append(resp.Appearances, appearanceDetail(ctx.Tx, user, appearance, entry, events.get(ctx.Tx, appearance.EventId)))
	}
	sort.Slice(resp.Appearances, func(i, j int) bool {
		return appearanceOrder(resp.Appearances[i], resp.Appearances[j])
	})
	return
}

type GetPersonSeasonRequest struct {
	PersonId int `json:"personId"`
	SeasonId int `json:"seasonId,omitempty"`
}

type GetPersonSeasonResponse struct {
	PersonId    int                `json:"personId"`
	SeasonId    int                `json:"seasonId"`
	Seasons     []SeasonSummary    `json:"seasons"`
	Entries     []EntryView        `json:"entries"`
	Appearances []AppearanceDetail `json:"appearances"`
}

func GetPersonSeason(ctx *vbeam.Context, req GetPersonSeasonRequest) (resp GetPersonSeasonResponse, err error) {
	user, authErr := GetAuthUser(ctx)
	if authErr != nil {
		err = ErrAuthFailure
		return
	}

	person := GetPersonById(ctx.Tx, req.PersonId)
	if !CanAccessPerson(ctx.Tx, user, person, ScopeActivities, AccessView) {
		err = ErrPersonNotFound
		return
	}

	resp.PersonId = person.Id
	resp.SeasonId = req.SeasonId
	resp.Seasons = []SeasonSummary{}
	resp.Entries = []EntryView{}
	resp.Appearances = []AppearanceDetail{}

	events := eventCache{}
	seenSeasons := map[int]struct{}{}
	for _, member := range GetPersonEntryMembers(ctx.Tx, person.Id) {
		entry := GetEntryById(ctx.Tx, member.EntryId)
		if entry.Id == 0 {
			continue
		}
		if req.SeasonId != 0 && entry.SeasonId != req.SeasonId {
			continue
		}
		if !canAccessEntry(ctx.Tx, user, entry, AccessView) {
			continue
		}

		resp.Entries = append(resp.Entries, entryView(ctx.Tx, entry))
		if _, seen := seenSeasons[entry.SeasonId]; !seen {
			seenSeasons[entry.SeasonId] = struct{}{}
			resp.Seasons = append(resp.Seasons, seasonSummary(ctx.Tx, GetSeasonById(ctx.Tx, entry.SeasonId)))
		}
		for _, appearance := range GetEntryAppearances(ctx.Tx, entry.Id) {
			resp.Appearances = append(resp.Appearances, appearanceDetail(ctx.Tx, user, appearance, entry, events.get(ctx.Tx, appearance.EventId)))
		}
	}

	sort.Slice(resp.Entries, func(i, j int) bool {
		if resp.Entries[i].Entry.Name != resp.Entries[j].Entry.Name {
			return resp.Entries[i].Entry.Name < resp.Entries[j].Entry.Name
		}
		return resp.Entries[i].Entry.Id < resp.Entries[j].Entry.Id
	})
	sort.Slice(resp.Seasons, func(i, j int) bool {
		if !resp.Seasons[i].StartDate.Equal(resp.Seasons[j].StartDate) {
			return resp.Seasons[i].StartDate.After(resp.Seasons[j].StartDate)
		}
		return resp.Seasons[i].Id > resp.Seasons[j].Id
	})
	sort.Slice(resp.Appearances, func(i, j int) bool {
		return appearanceOrder(resp.Appearances[i], resp.Appearances[j])
	})
	return
}

type ListActivityVocabularyRequest struct {
	ActivityId int `json:"activityId"`
}

type ListActivityVocabularyResponse struct {
	ActivityId    int      `json:"activityId"`
	Adjudications []string `json:"adjudications"`
	Awards        []string `json:"awards"`
	Categories    []string `json:"categories"`
	Styles        []string `json:"styles"`
	Divisions     []string `json:"divisions"`
	Levels        []string `json:"levels"`
	Formats       []string `json:"formats"`
	Hosts         []string `json:"hosts"`
}

const maxVocabularyEntries = 200

type vocabulary struct {
	seen   map[string]struct{}
	values []string
}

func (v *vocabulary) add(value string) {
	value = strings.TrimSpace(value)
	if value == "" || len(v.values) >= maxVocabularyEntries {
		return
	}
	if v.seen == nil {
		v.seen = map[string]struct{}{}
	}
	key := strings.ToLower(value)
	if _, already := v.seen[key]; already {
		return
	}
	v.seen[key] = struct{}{}
	v.values = append(v.values, value)
}

func (v *vocabulary) sorted() []string {
	values := v.values
	if values == nil {
		values = []string{}
	}
	sort.Slice(values, func(i, j int) bool {
		li, lj := strings.ToLower(values[i]), strings.ToLower(values[j])
		if li != lj {
			return li < lj
		}
		return values[i] < values[j]
	})
	return values
}

func ListActivityVocabulary(ctx *vbeam.Context, req ListActivityVocabularyRequest) (resp ListActivityVocabularyResponse, err error) {
	user, authErr := GetAuthUser(ctx)
	if authErr != nil {
		err = ErrAuthFailure
		return
	}

	activity, err := getActivityForUser(ctx.Tx, req.ActivityId, user, AccessView)
	if err != nil {
		return
	}
	resp.ActivityId = activity.Id

	var styles, divisions, levels, formats, hosts, adjudications, awards, categories vocabulary
	for _, season := range GetActivitySeasons(ctx.Tx, activity.Id) {
		for _, event := range GetSeasonEvents(ctx.Tx, season.Id) {
			hosts.add(event.Host)
		}
		for _, entry := range GetSeasonEntries(ctx.Tx, season.Id) {
			styles.add(entry.Style)
			divisions.add(entry.Division)
			levels.add(entry.Level)
			formats.add(entry.Format)
			for _, appearance := range GetEntryAppearances(ctx.Tx, entry.Id) {
				for _, result := range GetAppearanceResults(ctx.Tx, appearance.Id) {
					categories.add(result.Category)
					switch result.Kind {
					case ResultKindAdjudication:
						adjudications.add(result.Label)
					case ResultKindAward:
						awards.add(result.Label)
					}
				}
			}
		}
	}

	resp.Adjudications = adjudications.sorted()
	resp.Awards = awards.sorted()
	resp.Categories = categories.sorted()
	resp.Styles = styles.sorted()
	resp.Divisions = divisions.sorted()
	resp.Levels = levels.sorted()
	resp.Formats = formats.sorted()
	resp.Hosts = hosts.sorted()
	return
}

type TimelineAppearance struct {
	Detail    AppearanceDetail `json:"detail"`
	PersonIds []int            `json:"personIds"`
}

// timelineAppearances is every appearance by the given people that inWindow
// accepts, once each however many of them were in the entry.
func timelineAppearances(tx *vbolt.Tx, user User, people []Person, inWindow func(time.Time) bool) []TimelineAppearance {
	result := []TimelineAppearance{}
	byAppearance := map[int]int{}
	events := eventCache{}
	entries := entryCache{}

	for _, person := range people {
		if !CanAccessPerson(tx, user, person, ScopeActivities, AccessView) {
			continue
		}
		for _, member := range GetPersonEntryMembers(tx, person.Id) {
			entry := entries.get(tx, member.EntryId)
			if entry.Id == 0 || !canAccessEntry(tx, user, entry, AccessView) {
				continue
			}
			for _, appearance := range GetEntryAppearances(tx, entry.Id) {
				if i, seen := byAppearance[appearance.Id]; seen {
					result[i].PersonIds = append(result[i].PersonIds, person.Id)
					continue
				}
				event := events.get(tx, appearance.EventId)
				when := appearance.OccurredAt
				if when.IsZero() {
					when = event.StartDate
				}
				if !inWindow(when) {
					continue
				}
				byAppearance[appearance.Id] = len(result)
				result = append(result, TimelineAppearance{
					Detail:    appearanceDetail(tx, user, appearance, entry, event),
					PersonIds: []int{person.Id},
				})
			}
		}
	}

	sort.Slice(result, func(i, j int) bool {
		return appearanceOrder(result[i].Detail, result[j].Detail)
	})
	return result
}

type GetActivitiesHomeRequest struct {
	FamilyId int `json:"familyId"`
}

type HomeEvent struct {
	Event       Event `json:"event"`
	Appearances int   `json:"appearances"`
}

type HomeSeason struct {
	Season  Season      `json:"season"`
	Events  []HomeEvent `json:"events"`
	Entries []EntryView `json:"entries"`
}

type GetActivitiesHomeResponse struct {
	FamilyId   int          `json:"familyId"`
	Activities []Activity   `json:"activities"`
	Seasons    []HomeSeason `json:"seasons"`
}

// GetActivitiesHome is everything the activities landing page shows for one
// family: its programs, and every season with its events and entries.
func GetActivitiesHome(ctx *vbeam.Context, req GetActivitiesHomeRequest) (resp GetActivitiesHomeResponse, err error) {
	user, authErr := GetAuthUser(ctx)
	if authErr != nil {
		err = ErrAuthFailure
		return
	}

	familyId, err := ResolveActingFamily(ctx.Tx, user, req.FamilyId, AccessView)
	if err != nil {
		return
	}

	resp.FamilyId = familyId
	resp.Activities = GetFamilyActivities(ctx.Tx, familyId)
	sort.Slice(resp.Activities, func(i, j int) bool { return resp.Activities[i].Name < resp.Activities[j].Name })

	seasons := GetFamilySeasons(ctx.Tx, familyId)
	sort.Slice(seasons, func(i, j int) bool {
		if !seasons[i].StartDate.Equal(seasons[j].StartDate) {
			return seasons[i].StartDate.After(seasons[j].StartDate)
		}
		return seasons[i].Id > seasons[j].Id
	})

	resp.Seasons = make([]HomeSeason, 0, len(seasons))
	for _, season := range seasons {
		events := GetSeasonEvents(ctx.Tx, season.Id)
		sort.Slice(events, func(i, j int) bool {
			if !events[i].StartDate.Equal(events[j].StartDate) {
				return events[i].StartDate.Before(events[j].StartDate)
			}
			return events[i].Id < events[j].Id
		})
		home := HomeSeason{Season: season, Events: make([]HomeEvent, 0, len(events))}
		for _, event := range events {
			home.Events = append(home.Events, HomeEvent{
				Event:       event,
				Appearances: len(GetEventAppearances(ctx.Tx, event.Id)),
			})
		}

		entries := GetSeasonEntries(ctx.Tx, season.Id)
		sort.Slice(entries, func(i, j int) bool { return entries[i].Name < entries[j].Name })
		home.Entries = make([]EntryView, 0, len(entries))
		for _, entry := range entries {
			home.Entries = append(home.Entries, entryView(ctx.Tx, entry))
		}
		resp.Seasons = append(resp.Seasons, home)
	}
	return
}

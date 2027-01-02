package backend

import (
	"errors"
	"math"
	"sort"
	"time"

	"go.hasen.dev/vbeam"
	"go.hasen.dev/vbolt"
)

func RegisterSameAgeMethods(app *vbeam.Application) {
	vbeam.RegisterProc(app, GetSameAge)
}

const (
	sameAgePhotos          = 6
	sameAgePhotoCandidates = 24
	sameAgeMaxMonths       = 100 * 12
	daysPerMonth           = 30.4375
	// sameAgeDistanceWeight is how much a photo at the edge of the window
	// loses to one taken exactly at the age.
	sameAgeDistanceWeight = 0.25
	// Newborn photos are from the day of birth through day 27.
	sameAgeNewbornDays = 28
)

// sameAgeStep is how far one tap on the age control moves: a month for
// babies, a season for small children, half a year after that.
func sameAgeStep(ageMonths int) int {
	switch {
	case ageMonths < 24:
		return 1
	case ageMonths < 72:
		return 3
	default:
		return 6
	}
}

// Photos and milestones count as "at this age" within half a step either
// side; measurements are sparser, so the nearest within a whole step.
func sameAgeRecordWindow(ageMonths int) time.Duration {
	return monthsDuration(float64(sameAgeStep(ageMonths)) / 2)
}

func sameAgeGrowthWindow(ageMonths int) time.Duration {
	return monthsDuration(float64(sameAgeStep(ageMonths)))
}

func monthsDuration(months float64) time.Duration {
	return time.Duration(months * daysPerMonth * 24 * float64(time.Hour))
}

// sameAgePhotoDays is the inclusive day range for photos at an age, shared by
// results and age discovery.
func sameAgePhotoDays(birthday time.Time, ageMonths int) (from, to string) {
	if ageMonths == 0 {
		return dayOf(birthday), dayOf(birthday.AddDate(0, 0, sameAgeNewbornDays-1))
	}
	target := birthday.AddDate(0, ageMonths, 0)
	window := sameAgeRecordWindow(ageMonths)
	return max(dayOf(birthday), dayOf(target.Add(-window))), dayOf(target.Add(window))
}

type GetSameAgeRequest struct {
	// IncludeAvailableAges opts the full browse page into discovering saved
	// ages. Profile strips avoid scanning the photo history.
	IncludeAvailableAges bool `json:"includeAvailableAges,omitempty"`
	// Details picks the starting age by all records rather than portraits.
	Details bool `json:"details,omitempty"`
	// AgeMonths null starts from the person's current age. With age discovery
	// and no person given, start at the richest comparison instead.
	AgeMonths    *int   `json:"ageMonths"`
	FromPersonId int    `json:"fromPersonId"`
	Today        string `json:"today"`
	// ImmediateOnly leaves out extended people other than FromPersonId.
	ImmediateOnly bool `json:"immediateOnly,omitempty"`
}

type SameAgeRow struct {
	Person     Person      `json:"person"`
	Date       time.Time   `json:"date"`
	Height     *GrowthData `json:"height"`
	Weight     *GrowthData `json:"weight"`
	Milestones []Milestone `json:"milestones"`
	// ContextMilestones are approximate or period moments whose span
	// overlaps this age, narrowest first. They are never placed at the age.
	ContextMilestones []Milestone `json:"contextMilestones"`
	Interviews        []Interview `json:"interviews"`
	PhotoIds          []int       `json:"photoIds"`
	// Portraits are the photos in the window that best show this person,
	// best first, for the side-by-side montage.
	Portraits []PortraitPhoto `json:"portraits"`
}

type SameAgeOption struct {
	AgeMonths   int `json:"ageMonths"`
	PeopleCount int `json:"peopleCount"`
}

type GetSameAgeResponse struct {
	AvailableAges []SameAgeOption `json:"availableAges"`
	PortraitAges  []SameAgeOption `json:"portraitAges"`
	PeopleCount   int             `json:"peopleCount"`
	AgeMonths     int             `json:"ageMonths"`
	FromPersonId  int             `json:"fromPersonId"`
	MaxAgeMonths  int             `json:"maxAgeMonths"`
	// MoreFamilyCount is how many people ImmediateOnly leaves out, whether or
	// not it was asked for.
	MoreFamilyCount int          `json:"moreFamilyCount"`
	Rows            []SameAgeRow `json:"rows"`
}

var ErrInvalidAge = errors.New("Age must be between 0 and 100 years")

func GetSameAge(ctx *vbeam.Context, req GetSameAgeRequest) (resp GetSameAgeResponse, err error) {
	user, authErr := GetAuthUser(ctx)
	if authErr != nil {
		err = ErrAuthFailure
		return
	}
	if req.AgeMonths != nil && (*req.AgeMonths < 0 || *req.AgeMonths > sameAgeMaxMonths) {
		err = ErrInvalidAge
		return
	}

	today := dashboardToday(req.Today)
	timeline, err := GetFamilyTimeline(ctx, GetFamilyTimelineRequest{SkipPhotos: true})
	if err != nil {
		return
	}

	var candidates []FamilyTimelineItem
	for _, item := range timeline.People {
		if item.Person.IsPregnancy || item.Person.Birthday.IsZero() || item.Person.Birthday.After(today) {
			continue
		}
		candidates = append(candidates, item)
	}
	immediate := sameAgeImmediate(candidates, req.FromPersonId)
	resp.MoreFamilyCount = len(candidates) - len(immediate)
	if req.ImmediateOnly {
		candidates = immediate
	}
	for _, item := range candidates {
		resp.MaxAgeMonths = max(resp.MaxAgeMonths, monthsBetween(item.Person.Birthday, item.Person.lastAgedDay(today)))
	}

	resp.FromPersonId, resp.AgeMonths = sameAgeDefaults(ctx, user, candidates, req, today)
	resp.PeopleCount = len(candidates)
	resp.AvailableAges = []SameAgeOption{}
	resp.PortraitAges = []SameAgeOption{}
	if req.IncludeAvailableAges {
		resp.AvailableAges, resp.PortraitAges = sameAgeOptions(ctx, user, candidates, today)
	}
	// A direct visit starts at the richest comparison for the view. Contextual
	// links and explicit ages keep their requested age, even without records.
	if req.AgeMonths == nil && req.FromPersonId == 0 {
		if req.Details || len(resp.PortraitAges) == 0 {
			resp.AgeMonths = bestSameAge(resp.AvailableAges, resp.AgeMonths)
		} else {
			resp.AgeMonths = bestSameAge(resp.PortraitAges, resp.AgeMonths)
		}
	}
	resp.Rows = []SameAgeRow{}

	recordWindow := sameAgeRecordWindow(resp.AgeMonths)
	growthWindow := sameAgeGrowthWindow(resp.AgeMonths)

	for _, item := range candidates {
		target := item.Person.Birthday.AddDate(0, resp.AgeMonths, 0)
		if dayOf(target) > dayOf(item.Person.lastAgedDay(today)) {
			continue
		}
		row := SameAgeRow{Person: item.Person, Date: target, Milestones: []Milestone{}, ContextMilestones: []Milestone{}}

		for _, milestone := range item.Milestones {
			if !milestone.RecordTime.ExactDay() {
				if sameAgeOverlaps(milestone.RecordTime, item.Person, resp.AgeMonths) {
					row.ContextMilestones = append(row.ContextMilestones, milestone)
				}
				continue
			}
			if absDuration(milestone.MilestoneDate.Sub(target)) <= recordWindow {
				row.Milestones = append(row.Milestones, milestone)
			}
		}
		sort.Slice(row.Milestones, func(i, j int) bool {
			return row.Milestones[i].MilestoneDate.Before(row.Milestones[j].MilestoneDate)
		})
		sortByNarrowestSpan(row.ContextMilestones, item.Person)
		row.Interviews = interviewsOfAnswers(ctx.Tx, row.Milestones)

		row.Height = nearestGrowth(item.GrowthData, Height, target, growthWindow)
		row.Weight = nearestGrowth(item.GrowthData, Weight, target, growthWindow)

		row.PhotoIds, row.Portraits, err = sameAgePhotosFor(ctx, item.Person, resp.AgeMonths)
		if err != nil {
			return
		}
		resp.Rows = append(resp.Rows, row)
	}

	sortSameAgeRows(resp.Rows, resp.FromPersonId)
	return
}

// sameAgeImmediate keeps the immediate people and the one the comparison was
// opened for, or everyone when nobody immediate can be compared.
func sameAgeImmediate(candidates []FamilyTimelineItem, fromPersonId int) []FamilyTimelineItem {
	var kept []FamilyTimelineItem
	anyImmediate := false
	for _, item := range candidates {
		if !item.Person.Extended || item.Person.Id == fromPersonId {
			kept = append(kept, item)
			anyImmediate = anyImmediate || !item.Person.Extended
		}
	}
	if !anyImmediate {
		return candidates
	}
	return kept
}

func sameAgeDefaults(ctx *vbeam.Context, user User, candidates []FamilyTimelineItem, req GetSameAgeRequest, today time.Time) (fromPersonId int, ageMonths int) {
	var from *Person
	for i := range candidates {
		if candidates[i].Person.Id == req.FromPersonId {
			from = &candidates[i].Person
		}
	}
	youngest := func(keep func(Person) bool) *Person {
		var found *Person
		for i := range candidates {
			person := &candidates[i].Person
			if keep(*person) && (found == nil || person.Birthday.After(found.Birthday)) {
				found = person
			}
		}
		return found
	}
	contributes := func(p Person) bool { return CanAccessFamily(ctx.Tx, user, p.FamilyId, AccessContribute) }
	child := func(p Person) bool { return !p.Died && monthsBetween(p.Birthday, today) < 18*12 }
	if from == nil {
		from = youngest(func(p Person) bool { return contributes(p) && child(p) })
	}
	if from == nil {
		from = youngest(child)
	}
	if from == nil {
		from = youngest(contributes)
	}
	if from != nil {
		fromPersonId = from.Id
	}

	if req.AgeMonths != nil {
		ageMonths = *req.AgeMonths
	} else if from != nil {
		ageMonths = max(0, monthsBetween(from.Birthday, from.lastAgedDay(today)))
	}
	return
}

// sameAgeOverlaps reports whether an approximate record's age span overlaps
// the same half-step window exact records use.
func sameAgeOverlaps(rt RecordTime, person Person, ageMonths int) bool {
	from, to, ok := rt.AgeMonthsFor(person)
	if !ok {
		return false
	}
	half := sameAgeStep(ageMonths) / 2
	return from < ageMonths+half+1 && to > ageMonths-half
}

func sortByNarrowestSpan(milestones []Milestone, person Person) {
	width := func(m Milestone) int {
		from, to, _ := m.RecordTime.AgeMonthsFor(person)
		return to - from
	}
	sort.SliceStable(milestones, func(i, j int) bool {
		if wi, wj := width(milestones[i]), width(milestones[j]); wi != wj {
			return wi < wj
		}
		return milestones[i].Id < milestones[j].Id
	})
}

func absDuration(d time.Duration) time.Duration {
	if d < 0 {
		return -d
	}
	return d
}

func nearestGrowth(growth []GrowthData, kind MeasurementType, target time.Time, window time.Duration) *GrowthData {
	var best *GrowthData
	bestGap := time.Duration(math.MaxInt64)
	for i := range growth {
		if growth[i].MeasurementType != kind {
			continue
		}
		gap := absDuration(growth[i].MeasurementDate.Sub(target))
		if gap <= window && gap < bestGap {
			best = &growth[i]
			bestGap = gap
		}
	}
	return best
}

func sameAgePhotosFor(ctx *vbeam.Context, person Person, ageMonths int) (ids []int, portraits []PortraitPhoto, err error) {
	target := person.Birthday.AddDate(0, ageMonths, 0)
	window := sameAgeRecordWindow(ageMonths)
	if ageMonths == 0 {
		window = sameAgeNewbornDays * 24 * time.Hour
	}
	from, to := sameAgePhotoDays(person.Birthday, ageMonths)
	photos, err := ListFamilyPhotos(ctx, ListFamilyPhotosRequest{
		PersonId:       person.Id,
		DateFrom:       from,
		DateTo:         to,
		Limit:          sameAgePhotoCandidates,
		ExactDatesOnly: true,
	})
	if err != nil {
		return
	}
	images := make([]Image, 0, len(photos.Photos))
	for _, photo := range photos.Photos {
		if !photo.Image.IsVideo() {
			images = append(images, photo.Image)
		}
	}
	sort.SliceStable(images, func(i, j int) bool {
		return absDuration(images[i].PhotoDate.Sub(target)) < absDuration(images[j].PhotoDate.Sub(target))
	})

	ids = []int{}
	candidates := make([]candidatePortrait, 0, len(images))
	for _, image := range images {
		if len(ids) < sameAgePhotos {
			ids = append(ids, image.Id)
		}
		c := scorePortrait(ctx.Tx, image, person, len(GetPhotoPersonsByPhoto(ctx.Tx, image.Id)))
		c.score -= sameAgeDistanceWeight * float64(absDuration(image.PhotoDate.Sub(target))) / float64(max(window, time.Hour))
		candidates = append(candidates, c)
	}
	sort.SliceStable(candidates, func(i, j int) bool { return candidates[i].score > candidates[j].score })

	portraits = []PortraitPhoto{}
	for _, c := range candidates[:min(len(candidates), sameAgePhotos)] {
		portraits = append(portraits, c.PortraitPhoto)
	}
	return
}

func (row SameAgeRow) hasRecords() bool {
	return row.Height != nil || row.Weight != nil || len(row.Milestones) > 0 || len(row.ContextMilestones) > 0 || len(row.PhotoIds) > 0
}

// sortSameAgeRows puts the person the comparison starts from first, then
// everyone with something at that age, then the rest; youngest first within
// each.
func sortSameAgeRows(rows []SameAgeRow, fromPersonId int) {
	rank := func(row SameAgeRow) int {
		switch {
		case row.Person.Id == fromPersonId:
			return 0
		case row.hasRecords():
			return 1
		default:
			return 2
		}
	}
	sort.SliceStable(rows, func(i, j int) bool {
		if ri, rj := rank(rows[i]), rank(rows[j]); ri != rj {
			return ri < rj
		}
		return rows[i].Person.Birthday.After(rows[j].Person.Birthday)
	})
}

// Count people, rather than entries, so a burst of photos for one child
// cannot outweigh an age where several family members can be compared.
// Use the same windows as the rows; only record-bearing ages on the age
// control's grid are offered as shortcuts. Portrait ages count photos alone.
func sameAgeOptions(ctx *vbeam.Context, user User, people []FamilyTimelineItem, today time.Time) (records []SameAgeOption, portraits []SameAgeOption) {
	recordCounts, portraitCounts := map[int]int{}, map[int]int{}
	for _, item := range people {
		today := item.Person.lastAgedDay(today)
		seen, pictured := map[int]bool{}, map[int]bool{}
		add := func(date time.Time, growth bool, photo bool) {
			if date.Before(item.Person.Birthday) || dayOf(date) > dayOf(today) {
				return
			}
			age := monthsBetween(item.Person.Birthday, date)
			for m := max(0, age-12); m <= min(sameAgeMaxMonths, age+12); m++ {
				if m%sameAgeStep(m) != 0 {
					continue
				}
				target := item.Person.Birthday.AddDate(0, m, 0)
				if dayOf(target) > dayOf(today) {
					continue
				}
				if photo {
					from, to := sameAgePhotoDays(item.Person.Birthday, m)
					if day := dayOf(date); day >= from && day <= to {
						seen[m] = true
						pictured[m] = true
					}
					continue
				}
				window := sameAgeRecordWindow(m)
				if growth {
					window = sameAgeGrowthWindow(m)
				}
				if absDuration(date.Sub(target)) <= window {
					seen[m] = true
				}
			}
		}
		for _, m := range item.Milestones {
			if m.RecordTime.ExactDay() {
				add(m.MilestoneDate, false, false)
			}
		}
		for _, g := range item.GrowthData {
			if g.MeasurementType == Height || g.MeasurementType == Weight {
				add(g.MeasurementDate, true, false)
			}
		}
		// The index supplies dates without loading the whole photo timeline.
		// Apply the listing's visibility/deleted-photo filter before counting.
		listing := newPhotoListing(ctx.Tx, user, []int{item.Person.Id}, nil, "", "", "")
		vbolt.IterateTerm(ctx.Tx, ImageByPersonDateIndex, item.Person.Id, func(id int, seconds int64) bool {
			if image := GetImageById(ctx.Tx, id); !image.IsVideo() && image.RecordTime.ExactDay() && listing.passes(image) {
				add(time.Unix(seconds, 0), false, true)
			}
			return true
		})
		for m := range seen {
			recordCounts[m]++
		}
		for m := range pictured {
			portraitCounts[m]++
		}
	}
	return sameAgeOptionList(recordCounts), sameAgeOptionList(portraitCounts)
}

func sameAgeOptionList(counts map[int]int) []SameAgeOption {
	options := make([]SameAgeOption, 0, len(counts))
	for m, count := range counts {
		options = append(options, SameAgeOption{AgeMonths: m, PeopleCount: count})
	}
	sort.Slice(options, func(i, j int) bool { return options[i].AgeMonths < options[j].AgeMonths })
	return options
}

func bestSameAge(options []SameAgeOption, fallback int) int {
	var childhood []SameAgeOption
	for _, option := range options {
		if option.AgeMonths < 18*12 && option.PeopleCount > 0 {
			childhood = append(childhood, option)
		}
	}
	if len(childhood) > 0 {
		options = childhood
	}
	best, count := fallback, 0
	for _, option := range options {
		if option.PeopleCount > count || (option.PeopleCount == count && math.Abs(float64(option.AgeMonths-fallback)) < math.Abs(float64(best-fallback))) {
			best, count = option.AgeMonths, option.PeopleCount
		}
	}
	return best
}

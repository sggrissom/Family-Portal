package backend

import (
	"errors"
	"fmt"
	"strconv"
	"strings"
	"time"

	"go.hasen.dev/vpack"
)

const RecordTimeVersion = 1
const recordResolverVersion = 1

const (
	MeaningOccurrence = "occurrence"
	MeaningPeriod     = "period"
)

const (
	BasisCalendar = "calendar"
	BasisAge      = "age"
	BasisUnknown  = "unknown"
)

const (
	PrecisionDay     = "day"
	PrecisionMonth   = "month"
	PrecisionYear    = "year"
	PrecisionRange   = "range"
	PrecisionUnknown = "unknown"
)

const (
	SourceFamily      = "family"
	SourceInscription = "inscription"
	SourceMetadata    = "metadata"
	SourceLegacy      = "legacy"
	SourceAI          = "ai"
)

// RecordTime is what a family asserted about when a moment or piece of media
// happened, or which period of life it describes. Start and End are derived by
// the server as a half-open range of civil days; both are empty when the
// assertion cannot be placed on the calendar. RangeEstimated is derived with
// them: the age is counted from around a year of birth.
type RecordTime struct {
	Version   int    `json:"version"`
	Meaning   string `json:"meaning"`
	Basis     string `json:"basis"`
	Precision string `json:"precision"`
	Estimated bool   `json:"estimated"`

	From   string `json:"from,omitempty"`
	To     string `json:"to,omitempty"`
	Around string `json:"around,omitempty"`

	AnchorPersonId int `json:"anchorPersonId,omitempty"`
	AgeYears       int `json:"ageYears"`
	AgeMonths      int `json:"ageMonths"`
	AgeToYears     int `json:"ageToYears"`

	Source    string    `json:"source"`
	Note      string    `json:"note,omitempty"`
	ChangedBy int       `json:"changedBy,omitempty"`
	ChangedAt time.Time `json:"changedAt"`

	Start           string `json:"start"`
	End             string `json:"end"`
	Resolved        bool   `json:"resolved"`
	RangeEstimated  bool   `json:"rangeEstimated"`
	ResolverVersion int    `json:"resolverVersion"`
}

func PackRecordTime(self *RecordTime, buf *vpack.Buffer) {
	version := vpack.Version(2, buf)
	vpack.Int(&self.Version, buf)
	vpack.String(&self.Meaning, buf)
	vpack.String(&self.Basis, buf)
	vpack.String(&self.Precision, buf)
	vpack.Bool(&self.Estimated, buf)
	vpack.String(&self.From, buf)
	vpack.String(&self.To, buf)
	vpack.String(&self.Around, buf)
	vpack.Int(&self.AnchorPersonId, buf)
	vpack.Int(&self.AgeYears, buf)
	vpack.Int(&self.AgeMonths, buf)
	vpack.Int(&self.AgeToYears, buf)
	vpack.String(&self.Source, buf)
	vpack.String(&self.Note, buf)
	vpack.Int(&self.ChangedBy, buf)
	vpack.Time(&self.ChangedAt, buf)
	vpack.String(&self.Start, buf)
	vpack.String(&self.End, buf)
	vpack.Bool(&self.Resolved, buf)
	vpack.Int(&self.ResolverVersion, buf)
	if version >= 2 {
		vpack.Bool(&self.RangeEstimated, buf)
	}
}

// civilDate is a calendar day with no time zone.
type civilDate struct {
	Year  int
	Month time.Month
	Day   int
}

func civilOf(t time.Time) civilDate {
	return civilDate{t.Year(), t.Month(), t.Day()}
}

func (d civilDate) String() string {
	return fmt.Sprintf("%04d-%02d-%02d", d.Year, d.Month, d.Day)
}

func (d civilDate) Time() time.Time {
	return time.Date(d.Year, d.Month, d.Day, 0, 0, 0, 0, time.UTC)
}

func daysIn(year int, month time.Month) int {
	return time.Date(year, month+1, 0, 0, 0, 0, 0, time.UTC).Day()
}

// addMonths clamps to the last day of the target month, so Jan 31 plus a
// month is Feb 28/29 and Feb 29 plus a year is Feb 28.
func (d civilDate) addMonths(n int) civilDate {
	total := d.Year*12 + int(d.Month-1) + n
	year, month := total/12, time.Month(total%12+1)
	return civilDate{year, month, min(d.Day, daysIn(year, month))}
}

func (d civilDate) addDays(n int) civilDate {
	return civilOf(d.Time().AddDate(0, 0, n))
}

// parseCivil reads "YYYY", "YYYY-MM" or "YYYY-MM-DD" and returns the first day
// it names, the first day after it, and its precision.
func parseCivil(value string) (start, end civilDate, precision string, err error) {
	parts := strings.Split(value, "-")
	invalid := fmt.Errorf("%q is not a valid date", value)
	if len(parts) > 3 || len(parts[0]) != 4 {
		return start, end, "", invalid
	}
	nums := make([]int, len(parts))
	for i, part := range parts {
		if i > 0 && len(part) != 2 {
			return start, end, "", invalid
		}
		if nums[i], err = strconv.Atoi(part); err != nil || nums[i] < 0 {
			return start, end, "", invalid
		}
	}
	year := nums[0]
	if year < 1 {
		return start, end, "", invalid
	}
	switch len(nums) {
	case 1:
		start = civilDate{year, time.January, 1}
		return start, start.addMonths(12), PrecisionYear, nil
	case 2:
		if nums[1] < 1 || nums[1] > 12 {
			return start, end, "", invalid
		}
		start = civilDate{year, time.Month(nums[1]), 1}
		return start, start.addMonths(1), PrecisionMonth, nil
	}
	if nums[1] < 1 || nums[1] > 12 || nums[2] < 1 || nums[2] > daysIn(year, time.Month(nums[1])) {
		return start, end, "", invalid
	}
	start = civilDate{year, time.Month(nums[1]), nums[2]}
	return start, start.addDays(1), PrecisionDay, nil
}

// anchorBirth is the birth date someone's ages are counted from, and unknown
// for an expected baby, whose date is only a due date.
func anchorBirth(person Person) StatedDate {
	if person.Id == 0 || person.IsPregnancy {
		return StatedDate{Kind: StatedUnknown}
	}
	return person.birth()
}

func validateRecordTime(rt RecordTime, allowPeriod bool) error {
	if rt.Version != RecordTimeVersion {
		return fmt.Errorf("Unsupported date format version %d", rt.Version)
	}
	switch rt.Meaning {
	case MeaningOccurrence:
	case MeaningPeriod:
		if !allowPeriod {
			return errors.New("Only moments can describe a period of life")
		}
	default:
		return errors.New("Choose whether this happened then or describes that period")
	}
	switch rt.Source {
	case SourceFamily, SourceInscription, SourceMetadata, SourceLegacy, SourceAI:
	default:
		return errors.New("Unknown date source")
	}
	if rt.Around != "" && !rt.Estimated {
		return errors.New("Only an estimate can have a central value")
	}

	switch rt.Basis {
	case BasisUnknown:
		if rt.Precision != PrecisionUnknown {
			return errors.New("An unknown date has no precision")
		}
		if rt.Estimated || rt.Meaning != MeaningOccurrence {
			return errors.New("An unknown date can't be an estimate or a period")
		}
		if rt.From != "" || rt.To != "" || rt.AnchorPersonId != 0 || rt.AgeYears != 0 || rt.AgeMonths != 0 || rt.AgeToYears != 0 {
			return errors.New("An unknown date can't also have a date or age")
		}
		return nil
	case BasisCalendar:
		return validateCalendarAssertion(rt)
	case BasisAge:
		return validateAgeAssertion(rt)
	}
	return errors.New("Choose a date, an age, or unknown")
}

func validateCalendarAssertion(rt RecordTime) error {
	if rt.AnchorPersonId != 0 || rt.AgeYears != 0 || rt.AgeMonths != 0 || rt.AgeToYears != 0 {
		return errors.New("A calendar date can't also have an age")
	}
	fromStart, fromEnd, fromPrecision, err := parseCivil(rt.From)
	if err != nil {
		return err
	}
	end := fromEnd
	switch rt.Precision {
	case PrecisionDay, PrecisionMonth, PrecisionYear:
		if rt.To != "" {
			return errors.New("Only a range has an end date")
		}
		if fromPrecision != rt.Precision {
			return fmt.Errorf("%q is not a %s", rt.From, rt.Precision)
		}
	case PrecisionRange:
		_, toEnd, _, err := parseCivil(rt.To)
		if err != nil {
			return err
		}
		if toEnd.String() < fromEnd.String() {
			return errors.New("The range ends before it starts")
		}
		end = toEnd
	default:
		return errors.New("Unsupported date precision")
	}
	if rt.Around != "" {
		aroundStart, aroundEnd, _, err := parseCivil(rt.Around)
		if err != nil {
			return err
		}
		if aroundStart.String() < fromStart.String() || aroundEnd.String() > end.String() {
			return errors.New("The best guess should fall inside the range")
		}
	}
	return nil
}

func validateAgeAssertion(rt RecordTime) error {
	if rt.From != "" || rt.To != "" {
		return errors.New("An age can't also have a calendar date")
	}
	if rt.AnchorPersonId <= 0 {
		return errors.New("Choose whose age this is")
	}
	if rt.AgeYears < 0 || rt.AgeMonths < 0 || rt.AgeToYears < 0 {
		return errors.New("Ages can't be negative")
	}
	switch rt.Precision {
	case PrecisionYear:
		if rt.AgeMonths != 0 || rt.AgeToYears != 0 {
			return errors.New("An age in years has no months or end age")
		}
	case PrecisionMonth:
		if rt.AgeMonths > 11 {
			return errors.New("Months should be 0 to 11")
		}
		if rt.AgeToYears != 0 {
			return errors.New("An age in months has no end age")
		}
	case PrecisionRange:
		if rt.AgeMonths != 0 {
			return errors.New("An age range is in whole years")
		}
		if rt.AgeToYears < rt.AgeYears {
			return errors.New("The age range ends before it starts")
		}
	default:
		return errors.New("Unsupported age precision")
	}
	if rt.Around != "" {
		n, err := strconv.Atoi(rt.Around)
		if err != nil || n < 0 {
			return errors.New("An estimated age is a whole number of years")
		}
		maxAge := rt.AgeYears
		if rt.Precision == PrecisionRange {
			maxAge = rt.AgeToYears
		}
		if n < rt.AgeYears || n > maxAge {
			return errors.New("The best guess should fall inside the age range")
		}
	}
	return nil
}

// resolveRecordTime fills the derived range. It assumes rt is valid. An age
// covers every day it could mean, from the earliest day of birth to the latest.
func resolveRecordTime(rt *RecordTime, birth StatedDate) {
	rt.ResolverVersion = recordResolverVersion
	rt.Start, rt.End, rt.Resolved, rt.RangeEstimated = "", "", false, false

	var start, end civilDate
	switch rt.Basis {
	case BasisCalendar:
		start, end, _, _ = parseCivil(rt.From)
		if rt.Precision == PrecisionRange {
			_, end, _, _ = parseCivil(rt.To)
		}
	case BasisAge:
		first, last, known := birth.Days()
		if !known {
			return
		}
		from, to := rt.AgeYears*12, (rt.AgeYears+1)*12
		switch rt.Precision {
		case PrecisionMonth:
			from += rt.AgeMonths
			to = from + 1
		case PrecisionRange:
			to = (rt.AgeToYears + 1) * 12
		}
		start, end = civilOf(first).addMonths(from), civilOf(last).addMonths(to)
		rt.RangeEstimated = birth.Kind == StatedAround
	default:
		return
	}
	rt.Start, rt.End, rt.Resolved = start.String(), end.String(), true
}

// checkRecordTimeNotFuture rejects a resolved assertion that starts after today.
func checkRecordTimeNotFuture(rt RecordTime, today time.Time) error {
	if rt.Resolved && rt.Start > civilOf(today).String() {
		if rt.Basis == BasisAge {
			return errors.New("That age hasn't happened yet")
		}
		return errors.New("That date hasn't happened yet")
	}
	return nil
}

// ExactDay reports whether rt is a known occurrence on one calendar day, the
// only kind of record an anniversary can be built from.
func (rt RecordTime) ExactDay() bool {
	return rt.Meaning == MeaningOccurrence && rt.Basis == BasisCalendar &&
		rt.Precision == PrecisionDay && !rt.Estimated
}

// Overlaps reports whether rt's derived range overlaps [start, end), both
// given as civil days.
func (rt RecordTime) Overlaps(start, end string) bool {
	return rt.Resolved && rt.Start < end && rt.End > start
}

// SortKey is a deterministic ordering position, the start of the derived
// range; unresolved records have none and belong in an undated group.
func (rt RecordTime) SortKey() (time.Time, bool) {
	if !rt.Resolved {
		return time.Time{}, false
	}
	start, _, _, _ := parseCivil(rt.Start)
	return start.Time(), true
}

func exactRecordTime(day time.Time, source string) RecordTime {
	rt := RecordTime{
		Version:   RecordTimeVersion,
		Meaning:   MeaningOccurrence,
		Basis:     BasisCalendar,
		Precision: PrecisionDay,
		From:      civilOf(day).String(),
		Source:    source,
	}
	resolveRecordTime(&rt, StatedDate{})
	return rt
}

var monthNames = [...]string{"January", "February", "March", "April", "May", "June", "July",
	"August", "September", "October", "November", "December"}

func civilLabel(value string) string {
	start, _, precision, err := parseCivil(value)
	if err != nil {
		return value
	}
	switch precision {
	case PrecisionYear:
		return strconv.Itoa(start.Year)
	case PrecisionMonth:
		return monthNames[start.Month-1] + " " + strconv.Itoa(start.Year)
	}
	return start.Time().Format("Jan 2, 2006")
}

func joinRange(from, to string) string {
	if strings.Contains(from, " ") || strings.Contains(to, " ") {
		return from + " – " + to
	}
	return from + "–" + to
}

func plural(n int, unit string) string {
	if n == 1 {
		return "1 " + unit
	}
	return strconv.Itoa(n) + " " + unit + "s"
}

// Label is the plain-language form of what the family asserted. Shared
// fixtures keep it identical to the web and iOS labels.
func (rt RecordTime) Label() string {
	switch rt.Basis {
	case BasisCalendar:
		base := civilLabel(rt.From)
		if rt.Precision == PrecisionRange {
			base = joinRange(base, civilLabel(rt.To))
		}
		if !rt.Estimated {
			return base
		}
		if rt.Around != "" {
			return "Around " + civilLabel(rt.Around) + " (" + base + ")"
		}
		return "Around " + base
	case BasisAge:
		var age string
		switch rt.Precision {
		case PrecisionYear:
			age = "age " + strconv.Itoa(rt.AgeYears)
		case PrecisionMonth:
			age = "age " + plural(rt.AgeYears, "year") + ", " + plural(rt.AgeMonths, "month")
			if rt.AgeYears == 0 {
				age = "age " + plural(rt.AgeMonths, "month")
			}
		case PrecisionRange:
			age = "ages " + strconv.Itoa(rt.AgeYears) + "–" + strconv.Itoa(rt.AgeToYears)
		}
		if rt.Estimated {
			if rt.Around != "" {
				return "Around age " + rt.Around + " (" + age + ")"
			}
			return "Around " + age
		}
		if rt.Meaning == MeaningPeriod {
			return "At " + age
		}
		return "Sometime at " + age
	}
	return "Date unknown"
}

// OverlapsTimes is Overlaps for a half-open range of UTC-labelled days.
func (rt RecordTime) OverlapsTimes(from, to time.Time) bool {
	return rt.Overlaps(civilOf(from).String(), civilOf(to).String())
}

// AgeMonthsFor is the half-open span of person's age, in months, that rt
// covers. An age assertion anchored to the person answers without a birthday;
// anything else needs a calendar placement and the person's full birthday.
func (rt RecordTime) AgeMonthsFor(person Person) (from, to int, ok bool) {
	if rt.Basis == BasisAge && rt.AnchorPersonId == person.Id && person.Id != 0 {
		switch rt.Precision {
		case PrecisionYear:
			return rt.AgeYears * 12, (rt.AgeYears + 1) * 12, true
		case PrecisionMonth:
			months := rt.AgeYears*12 + rt.AgeMonths
			return months, months + 1, true
		case PrecisionRange:
			return rt.AgeYears * 12, (rt.AgeToYears + 1) * 12, true
		}
	}
	birthday, full := anchorBirth(person).Day()
	if !rt.Resolved || !full {
		return 0, 0, false
	}
	start, _, _, _ := parseCivil(rt.Start)
	end, _, _, _ := parseCivil(rt.End)
	if person.diedBefore(start.Time()) {
		return 0, 0, false
	}
	return ageInMonths(birthday, start.Time()), ageInMonths(birthday, person.lastAgedDay(end.addDays(-1).Time())) + 1, true
}

// Years lists the calendar years rt's range touches, at most limit of them.
func (rt RecordTime) Years(limit int) []int {
	if !rt.Resolved {
		return nil
	}
	start, _, _, _ := parseCivil(rt.Start)
	end, _, _, _ := parseCivil(rt.End)
	var years []int
	for y := start.Year; y <= end.addDays(-1).Year && len(years) < limit; y++ {
		years = append(years, y)
	}
	return years
}

// recordFileDate names a record's date in a filename without inventing a day.
func recordFileDate(rt RecordTime) string {
	if rt.ExactDay() {
		return rt.From
	}
	slug := strings.Map(func(r rune) rune {
		switch {
		case r >= 'a' && r <= 'z', r >= '0' && r <= '9':
			return r
		case r >= 'A' && r <= 'Z':
			return r + 'a' - 'A'
		}
		return '-'
	}, rt.Label())
	for strings.Contains(slug, "--") {
		slug = strings.ReplaceAll(slug, "--", "-")
	}
	return strings.Trim(slug, "-")
}

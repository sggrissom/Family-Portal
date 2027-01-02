package backend

import (
	"errors"
	"time"

	"go.hasen.dev/vpack"
)

const (
	StatedDay     = "day"
	StatedMonth   = "month"
	StatedYear    = "year"
	StatedAround  = "around"
	StatedUnknown = "unknown"
)

const minStatedYear = 1000

// StatedDate is a date in someone's life as exactly as the family knows it.
// Value is YYYY-MM-DD, YYYY-MM or YYYY to match Kind, and empty when unknown.
type StatedDate struct {
	Kind  string `json:"kind"`
	Value string `json:"value"`
}

func PackStatedDate(self *StatedDate, buf *vpack.Buffer) {
	vpack.Version(1, buf)
	vpack.String(&self.Kind, buf)
	vpack.String(&self.Value, buf)
}

// statedDayOf states a full date, or unknown for a zero time.
func statedDayOf(day time.Time) StatedDate {
	if day.IsZero() {
		return StatedDate{Kind: StatedUnknown}
	}
	return StatedDate{Kind: StatedDay, Value: civilOf(day).String()}
}

func (d StatedDate) Validate() error {
	if d.Kind == StatedUnknown {
		if d.Value != "" {
			return errors.New("An unknown date can't also have a date")
		}
		return nil
	}
	want := d.Kind
	switch d.Kind {
	case StatedDay, StatedMonth, StatedYear:
	case StatedAround:
		want = StatedYear
	default:
		return errors.New("Choose how exactly you know the date")
	}
	start, _, precision, err := parseCivil(d.Value)
	if err != nil {
		return err
	}
	if precision != want {
		return errors.New("The date doesn't match how exactly it is known")
	}
	if start.Year < minStatedYear {
		return errors.New("Enter a four-digit year")
	}
	return nil
}

// Days are the earliest and latest days the date allows, as UTC midnights.
func (d StatedDate) Days() (first, last time.Time, ok bool) {
	if d.Validate() != nil || d.Kind == StatedUnknown {
		return
	}
	start, end, _, _ := parseCivil(d.Value)
	return start.Time(), end.addDays(-1).Time(), true
}

// Day is the one day a full date names.
func (d StatedDate) Day() (day time.Time, full bool) {
	if d.Kind != StatedDay {
		return
	}
	day, _, full = d.Days()
	return
}

// StartsAfter reports whether every day the date allows is after day.
func (d StatedDate) StartsAfter(day time.Time) bool {
	first, _, ok := d.Days()
	return ok && dayOf(first) > dayOf(day)
}

// Label is the date in words, and empty when unknown. Shared fixtures keep it
// and AgeAt identical on the web.
func (d StatedDate) Label() string {
	if d.Kind == StatedUnknown {
		return ""
	}
	if d.Kind == StatedAround {
		return "Around " + civilLabel(d.Value)
	}
	return civilLabel(d.Value)
}

// AgeAt is the age in whole months on day of someone born on this date,
// counted from the earliest day it allows. About marks an age too uncertain to
// state plainly. It is not ok when the date is unknown or still to come.
func (d StatedDate) AgeAt(day time.Time) (months int, about, ok bool) {
	first, _, known := d.Days()
	if !known || d.StartsAfter(day) {
		return
	}
	months = monthsBetween(first, day)
	about = d.Kind == StatedYear || d.Kind == StatedAround || (d.Kind == StatedMonth && months < 24)
	return months, about, true
}

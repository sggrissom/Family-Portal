package backend

import (
	"errors"
	"time"

	"go.hasen.dev/vbolt"
)

var ErrDateRequired = errors.New("Choose when this happened")

// checkRecordTime validates a client's assertion and recomputes its derived
// range; clients never set the range themselves.
func checkRecordTime(tx *vbolt.Tx, familyId int, requested RecordTime, allowPeriod bool) (RecordTime, error) {
	switch requested.Source {
	case "":
		requested.Source = SourceFamily
	case SourceFamily, SourceInscription:
	default:
		return requested, errors.New("Unknown date source")
	}
	if err := validateRecordTime(requested, allowPeriod); err != nil {
		return requested, err
	}

	birth := StatedDate{}
	if requested.Basis == BasisAge {
		person := GetPersonById(tx, requested.AnchorPersonId)
		if person.Id == 0 || !CanFamilyAccess(tx, familyId, person.FamilyId, AccessView) {
			return requested, errors.New("Choose whose age this is")
		}
		birth = anchorBirth(person)
	}
	resolveRecordTime(&requested, birth)
	// A family east of UTC can already be on tomorrow's UTC day. A coarser
	// calendar date gets no such slack: a year can't start tomorrow.
	today := time.Now().UTC()
	if requested.Basis == BasisAge || requested.Precision == PrecisionDay {
		today = today.AddDate(0, 0, 1)
	}
	if err := checkRecordTimeNotFuture(requested, today); err != nil {
		return requested, err
	}
	return requested, nil
}

// applyRecordTime puts a client's assertion on a moment or photo.
func applyRecordTime(tx *vbolt.Tx, familyId int, userId int, requested RecordTime, allowPeriod bool, rt *RecordTime, at *time.Time) error {
	requested, err := checkRecordTime(tx, familyId, requested, allowPeriod)
	if err != nil {
		return err
	}
	if requested.ExactDay() && rt.ExactDay() && rt.From == requested.From && rt.Source == requested.Source && rt.Note == requested.Note {
		return nil
	}

	requested.ChangedBy = userId
	requested.ChangedAt = time.Now().UTC()
	if requested.ExactDay() && civilOf(*at).String() != requested.From {
		start, _, _, _ := parseCivil(requested.From)
		*at = start.Time()
	}
	*rt = requested
	return nil
}

// recordDay is the one day a measurement or interview names: an exact day, or
// the person's own age in years or in years and months.
func recordDay(tx *vbolt.Tx, familyId int, requested *RecordTime, person Person) (time.Time, error) {
	if requested == nil {
		return time.Time{}, ErrDateRequired
	}
	rt := *requested
	age := rt.Basis == BasisAge && (rt.Precision == PrecisionYear || rt.Precision == PrecisionMonth)
	if rt.Estimated || rt.Meaning != MeaningOccurrence || !(age || rt.ExactDay()) {
		return time.Time{}, errors.New("Choose a day or an age")
	}
	if age && rt.AnchorPersonId != person.Id {
		return time.Time{}, errors.New("Use " + person.Name + "'s own age")
	}
	if _, full := anchorBirth(person).Day(); age && !full {
		return time.Time{}, errors.New("Add a full birthday to date this by age")
	}
	rt, err := checkRecordTime(tx, familyId, rt, false)
	if err != nil {
		return time.Time{}, err
	}
	start, _, _, _ := parseCivil(rt.Start)
	return start.Time(), nil
}

package backend

import (
	"errors"
	"time"
)

// DeathDetails are optional on AddPerson and UpdatePerson. A nil field leaves
// what is stored alone, and clearing Died clears the date too.
type DeathDetails struct {
	Died        *bool       `json:"died,omitempty"`
	StatedDeath *StatedDate `json:"statedDeath,omitempty"`
}

// death is the stated date of death, unknown for everyone living.
func (p Person) death() StatedDate {
	if !p.Died || p.StatedDeath.Kind == "" {
		return StatedDate{Kind: StatedUnknown}
	}
	return p.StatedDeath
}

func (p *Person) setDeath(died bool, death StatedDate) {
	p.Died = died
	p.StatedDeath = death
	p.StatedDeath = p.death()
}

// applyDeathDetails changes what a request states about a death and checks the
// result against the birth date, which must already be set.
func applyDeathDetails(person *Person, d DeathDetails) error {
	died, death := person.Died, person.death()
	if d.Died != nil {
		died = *d.Died
	}
	if d.StatedDeath != nil {
		death = *d.StatedDeath
	}
	person.setDeath(died, death)
	return validateDeath(*person)
}

func validateDeath(person Person) error {
	if !person.Died {
		return nil
	}
	if person.IsPregnancy {
		return errors.New("Enter a birth date before marking that someone has died")
	}
	death := person.death()
	if err := death.Validate(); err != nil {
		return err
	}
	// A family east of UTC can already be on tomorrow's UTC day.
	if death.StartsAfter(time.Now().UTC().AddDate(0, 0, 1)) {
		return errors.New("The date of death can't be in the future")
	}
	_, last, deathKnown := death.Days()
	first, _, birthKnown := person.birth().Days()
	if deathKnown && birthKnown && last.Before(first) {
		return errors.New("The date of death can't be before the birth date")
	}
	return nil
}

// takeDeath fills in a mark or date this person doesn't have from another
// record of them. A date that can't follow this person's birth is left out.
func (p *Person) takeDeath(from Person) (changed bool) {
	known := p.death()
	if !from.Died || p.IsPregnancy || known.Kind != StatedUnknown || p.Died && from.death() == known {
		return false
	}
	wasDied := p.Died
	p.setDeath(true, from.death())
	if validateDeath(*p) != nil {
		p.setDeath(true, StatedDate{Kind: StatedUnknown})
	}
	return !wasDied || p.death() != known
}

// diedBefore reports whether day is certainly after the person's death.
func (p Person) diedBefore(day time.Time) bool {
	_, last, known := p.death().Days()
	return known && dayOf(day) > dayOf(last)
}

// lastAgedDay is today, or the day a person's age stopped.
func (p Person) lastAgedDay(today time.Time) time.Time {
	if !p.diedBefore(today) {
		return today
	}
	_, last, _ := p.death().Days()
	return last
}

// ageAtDeath is empty unless both dates are known well enough to say.
func ageAtDeath(person Person) string {
	bornFirst, bornLast, bornKnown := person.birth().Days()
	diedFirst, diedLast, diedKnown := person.death().Days()
	if !bornKnown || !diedKnown {
		return ""
	}
	oldest := calculateAgeAt(bornFirst, diedLast)
	if diedFirst.Before(bornLast) {
		return ""
	}
	if oldest == calculateAgeAt(bornLast, diedFirst) {
		return oldest
	}
	if monthsBetween(bornFirst, diedLast) < 24 {
		return ""
	}
	return "about " + oldest
}

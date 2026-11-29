package backend

import (
	"errors"
	"testing"
	"time"

	"go.hasen.dev/vbolt"
)

func ageOf(person Person, years, months int) *RecordTime {
	precision := PrecisionYear
	if months > 0 {
		precision = PrecisionMonth
	}
	return &RecordTime{Version: RecordTimeVersion, Meaning: MeaningOccurrence, Basis: BasisAge, Precision: precision,
		AnchorPersonId: person.Id, AgeYears: years, AgeMonths: months, Source: SourceFamily}
}

func TestMeasurementsAreDatedByADayOrTheirPersonsAge(t *testing.T) {
	fx := setupResultsFixture(t)
	add := func(rt *RecordTime) (AddGrowthDataResponse, error) {
		return callAs(t, fx, AddGrowthData, AddGrowthDataRequest{PersonId: fx.alice.Id, MeasurementType: "height", Value: 40, Unit: "in", RecordTime: rt})
	}

	byDay, err := add(onDay("2016-01-02"))
	if err != nil || !byDay.GrowthData.MeasurementDate.Equal(day("2016-01-02")) {
		t.Fatalf("by day: %+v %v", byDay.GrowthData, err)
	}
	byAge, err := add(ageOf(fx.alice, 2, 0))
	if err != nil || !byAge.GrowthData.MeasurementDate.Equal(day("2016-03-02")) {
		t.Fatalf("by age: %+v %v", byAge.GrowthData, err)
	}
	updated, err := callAs(t, fx, UpdateGrowthData, UpdateGrowthDataRequest{Id: byAge.GrowthData.Id, MeasurementType: "weight", Value: 30, Unit: "lbs", RecordTime: ageOf(fx.alice, 3, 4)})
	if err != nil || !updated.GrowthData.MeasurementDate.Equal(day("2017-07-02")) {
		t.Fatalf("update by age: %+v %v", updated.GrowthData, err)
	}
	if _, err := callAs(t, fx, UpdateGrowthData, UpdateGrowthDataRequest{Id: byAge.GrowthData.Id, MeasurementType: "weight", Value: 30, Unit: "lbs", RecordTime: ageOf(fx.alice, 40, 0)}); err == nil {
		t.Error("an update to an age that hasn't happened must be rejected")
	}
	vbolt.WithReadTx(fx.db, func(tx *vbolt.Tx) {
		if got := GetGrowthDataById(tx, byAge.GrowthData.Id); !got.MeasurementDate.Equal(day("2017-07-02")) {
			t.Errorf("a rejected update changed the record: %v", got.MeasurementDate)
		}
	})
	checkup, err := callAs(t, fx, AddCheckup, AddCheckupRequest{PersonId: fx.alice.Id, RecordTime: ageOf(fx.alice, 1, 0), Height: &CheckupValue{30, "in"}})
	if err != nil || !checkup.GrowthData[0].MeasurementDate.Equal(day("2015-03-02")) {
		t.Fatalf("checkup by age: %+v %v", checkup.GrowthData, err)
	}

	if _, err := add(nil); !errors.Is(err, ErrDateRequired) {
		t.Errorf("no date: %v", err)
	}
	if _, err := add(ageOf(fx.bob, 2, 0)); err == nil {
		t.Error("a measurement dated by someone else's age must be rejected")
	}
	if _, err := add(ageOf(fx.alice, 40, 0)); err == nil {
		t.Error("an age that hasn't happened must be rejected")
	}
	tomorrow := onDay(civilOf(time.Now().UTC().AddDate(0, 0, 1)).String())
	if _, err := add(tomorrow); err != nil {
		t.Errorf("a family east of UTC can already be on tomorrow's UTC day: %v", err)
	}
	if _, err := add(onDay(civilOf(time.Now().UTC().AddDate(0, 0, 2)).String())); err == nil {
		t.Error("a day after tomorrow must be rejected")
	}

	approximate := map[string]RecordTime{
		"year":    {Version: RecordTimeVersion, Meaning: MeaningOccurrence, Basis: BasisCalendar, Precision: PrecisionYear, From: "2016", Source: SourceFamily},
		"guess":   {Version: RecordTimeVersion, Meaning: MeaningOccurrence, Basis: BasisCalendar, Precision: PrecisionDay, Estimated: true, From: "2016-01-02", Source: SourceFamily},
		"period":  {Version: RecordTimeVersion, Meaning: MeaningPeriod, Basis: BasisAge, Precision: PrecisionYear, AnchorPersonId: fx.alice.Id, AgeYears: 2, Source: SourceFamily},
		"range":   {Version: RecordTimeVersion, Meaning: MeaningOccurrence, Basis: BasisAge, Precision: PrecisionRange, AnchorPersonId: fx.alice.Id, AgeYears: 2, AgeToYears: 3, Source: SourceFamily},
		"unknown": unknownRecordTime(SourceFamily),
	}
	for name, rt := range approximate {
		if _, err := add(&rt); err == nil {
			t.Errorf("%s: a measurement needs one day", name)
		}
	}

	vbolt.WithReadTx(fx.db, func(tx *vbolt.Tx) {
		if n := len(GetPersonGrowthDataTx(tx, fx.alice.Id)); n != 4 {
			t.Errorf("stored %d measurements, want the 4 valid ones", n)
		}
	})
}

func TestAMeasurementByAgeNeedsABirthday(t *testing.T) {
	fx := setupResultsFixture(t)
	var due Person
	vbolt.WithWriteTx(fx.db, func(tx *vbolt.Tx) {
		var err error
		due, err = AddPersonTx(tx, AddPersonRequest{Name: "Baby", Birthdate: "2020-01-01", IsPregnancy: true}, fx.familyId)
		if err != nil {
			t.Fatal(err)
		}
		vbolt.TxCommit(tx)
	})
	if _, err := callAs(t, fx, AddGrowthData, AddGrowthDataRequest{PersonId: due.Id, MeasurementType: "weight", Value: 7, Unit: "lbs", RecordTime: ageOf(due, 0, 1)}); err == nil {
		t.Error("an age with no birthday names no day")
	}
}

func TestHistoricalInterviewsAreDatedByADayOrTheirPersonsAge(t *testing.T) {
	fx := setupResultsFixture(t)
	save := func(person Person, rt *RecordTime) (InterviewResponse, error) {
		return callAs(t, fx, SaveHistoricalInterview, SaveHistoricalInterviewRequest{PersonId: person.Id, Interview: HistoricalInterview{
			RecordTime: rt, Answers: []ImportAnswer{{Ref: "key:fav-color", Answer: "orange"}},
		}})
	}
	byAge, err := save(fx.bob, ageOf(fx.bob, 4, 0))
	if err != nil || !byAge.Interview.Date.Equal(day("2018-03-02")) {
		t.Fatalf("by age: %+v %v", byAge.Interview, err)
	}
	byDay, err := save(fx.alice, onDay("2019-05-03"))
	if err != nil || !byDay.Interview.Date.Equal(day("2019-05-03")) {
		t.Fatalf("by day: %+v %v", byDay.Interview, err)
	}
	if _, err := save(fx.alice, ageOf(fx.bob, 4, 0)); err == nil {
		t.Error("an interview dated by someone else's age must be rejected")
	}
	if _, err := save(fx.alice, nil); !errors.Is(err, ErrDateRequired) {
		t.Errorf("no date: %v", err)
	}
}

func TestLiveInterviewsNeedTheClientsDay(t *testing.T) {
	fx := setupResultsFixture(t)
	if _, err := callAs(t, fx, StartInterview, StartInterviewRequest{PersonId: fx.alice.Id, DefaultKeys: []string{"fav-food"}}); !errors.Is(err, ErrDateRequired) {
		t.Errorf("a blank date must not fall back to the server's UTC day: %v", err)
	}
}

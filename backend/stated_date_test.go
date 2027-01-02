package backend

import (
	"encoding/json"
	"os"
	"testing"
	"time"
)

func TestStatedDateFixtures(t *testing.T) {
	data, err := os.ReadFile("../frontend/lib/statedDateFixtures.json")
	if err != nil {
		t.Fatal(err)
	}
	var fixtures struct {
		Valid []struct {
			Date        StatedDate
			Label       string
			First, Last string
			Ages        []struct {
				At     string
				Months *int
				About  bool
			}
		}
		Invalid []StatedDate
	}
	if err := json.Unmarshal(data, &fixtures); err != nil {
		t.Fatal(err)
	}
	for _, f := range fixtures.Valid {
		if err := f.Date.Validate(); err != nil {
			t.Errorf("%+v: %v", f.Date, err)
		}
		if got := f.Date.Label(); got != f.Label {
			t.Errorf("%+v label = %q, want %q", f.Date, got, f.Label)
		}
		first, last, ok := f.Date.Days()
		if ok != (f.First != "") || (ok && (dayOf(first) != f.First || dayOf(last) != f.Last)) {
			t.Errorf("%+v days = %v to %v (%v), want %s to %s", f.Date, first, last, ok, f.First, f.Last)
		}
		for _, a := range f.Ages {
			at, _ := time.Parse("2006-01-02", a.At)
			months, about, ok := f.Date.AgeAt(at)
			if ok != (a.Months != nil) || about != a.About || (ok && months != *a.Months) {
				t.Errorf("%+v at %s = %d about=%v ok=%v", f.Date, a.At, months, about, ok)
			}
		}
	}
	for _, d := range fixtures.Invalid {
		if d.Validate() == nil {
			t.Errorf("%+v was accepted", d)
		}
	}
}

package backend

import (
	"reflect"
	"testing"
	"time"

	"go.hasen.dev/vbeam"
	"go.hasen.dev/vbolt"
	"go.hasen.dev/vpack"
)

// legacyRecapLinkBytes is a recap link as stored before snapshots held
// structure: RecapLink v3 around a PublishedRecap v1 of composed text.
func legacyRecapLinkBytes(id, familyId, eventId int, tokenHash string, createdAt time.Time) []byte {
	buf := vpack.NewWriter()
	str := func(s string) { vpack.String(&s, buf) }
	num := func(n int) { vpack.Int(&n, buf) }

	num(3)
	num(id)
	num(familyId)
	num(eventId)
	num(0)
	str(tokenHash)
	vpack.Time(&createdAt, buf)
	var never time.Time
	vpack.Time(&never, buf)

	num(1)
	str("Harbor Lights Invitational")
	str("2025-26 · 3/14/2026")
	str("Bayview Center")
	str("Results so far, as of 3/14/2026")
	num(1)
	num(1)
	str("Northern Star")
	str("Group · Lyrical")
	str("Alice, Bob")
	str("")
	num(1)
	num(1)
	str("")
	str("Final · vs Riverside Rhythm · Won")
	num(2)
	num(1)
	str(ResultKindPlacement)
	str("1st of 9")
	str("Teen Lyrical")
	num(1)
	str(ResultKindAward)
	str("Spirit Award")
	str("Individual")

	num(0)
	num(0)
	return buf.Data
}

func TestRecapLinkStoredInTheOldFormatStillOpens(t *testing.T) {
	fx, _ := setupRecapFixture(t)

	token := "0123456789abcdef0123456789abcdef"
	var link RecapLink
	if !vpack.FromBytesInto(legacyRecapLinkBytes(77, fx.familyId, fx.event.Id, hashRecapToken(token), time.Now()), &link, PackRecapLink) {
		t.Fatal("old-format recap link did not decode")
	}
	vbolt.WithWriteTx(fx.db, func(tx *vbolt.Tx) {
		writeRecapLinkTx(tx, &link)
		vbolt.TxCommit(tx)
	})

	read, err := fx.readRecap(token)
	if err != nil {
		t.Fatalf("GetRecap() of an old-format link: %v", err)
	}
	recap := read.Recap
	if recap.EventName != "Harbor Lights Invitational" || !recap.IsSnapshot {
		t.Errorf("event = %q snapshot %v, want the stored name, flagged as results so far", recap.EventName, recap.IsSnapshot)
	}
	if len(recap.Routines) != 1 || recap.Routines[0].Name != "Northern Star" {
		t.Fatalf("routines = %+v, want Northern Star", recap.Routines)
	}
	var labels []string
	for _, result := range recap.Routines[0].Performances[0].Results {
		labels = append(labels, result.Kind+": "+result.Label)
	}
	if want := []string{"placement: 1st of 9", "award: Spirit Award"}; !reflect.DeepEqual(labels, want) {
		t.Errorf("result labels = %v, want %v", labels, want)
	}
	performance := recap.Routines[0].Performances[0]
	if performance.Round != "Final · vs Riverside Rhythm · Won" {
		t.Errorf("round = %q, want the stored matchup line", performance.Round)
	}
	var details []string
	for _, result := range performance.Results {
		details = append(details, result.Category)
	}
	if want := []string{"Teen Lyrical", "Individual"}; !reflect.DeepEqual(details, want) {
		t.Errorf("result categories = %v, want the stored details %v", details, want)
	}

	var views ListRecapLinksResponse
	fx.as(t, func(ctx *vbeam.Context) {
		views, err = ListRecapLinks(ctx, ListRecapLinksRequest{EventId: fx.event.Id})
	})
	if err != nil || len(views.Links) != 1 || views.Links[0].SnapshotLabel != "Results so far, as of 3/14/2026" {
		t.Errorf("ListRecapLinks() = %+v, %v; want the stored snapshot label for older iOS apps", views.Links, err)
	}
}

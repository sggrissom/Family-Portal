package backend

import (
	"encoding/json"
	"fmt"
	"reflect"
	"testing"
)

// The iOS app still sends the recap as composed text, with no showsNames or
// isSnapshot: a roster means names were shown, a snapshot label a snapshot.
func TestRecapLinkAcceptsTheOldIosRequestShape(t *testing.T) {
	fx, appearance := setupRecapFixture(t)
	current := fx.currentAppearance(t, appearance.Id)

	body := fmt.Sprintf(`{"eventId":%d,"expiresInDays":30,"recap":{
		"eventName":"Nuvo Nashville","subtitle":"2025-26","place":"","snapshotLabel":"Results so far, as of Feb 7, 2026",
		"routines":[{"entryId":%d,"name":"Rise Up","descriptors":"Group","roster":"Alice, Bob","summary":"",
			"performances":[{"appearanceId":%d,"revision":%d,"when":"","matchup":"",
				"results":[{"kind":"placement","text":"1st of 12","detail":""}],"mediaIds":[]}]}],
		"mediaIds":[],"previewMediaId":0}}`, fx.event.Id, fx.entry.Id, current.Id, current.Revision)
	var req CreateRecapLinkRequest
	if err := json.Unmarshal([]byte(body), &req); err != nil {
		t.Fatalf("old request did not decode: %v", err)
	}

	resp := fx.publishRecap(t, req)
	if !resp.Link.IsSnapshot || resp.Link.SnapshotLabel != "Results so far, as of Feb 7, 2026" {
		t.Errorf("link = snapshot %v label %q, want a snapshot keeping the label iOS shows", resp.Link.IsSnapshot, resp.Link.SnapshotLabel)
	}
	read, err := fx.readRecap(recapTokenFromURL(t, resp.URL))
	if err != nil {
		t.Fatal(err)
	}
	if !read.Recap.IsSnapshot {
		t.Error("recap is not flagged as results so far")
	}
	if want := []string{"Alice", "Bob"}; !reflect.DeepEqual(read.Recap.Routines[0].Dancers, want) {
		t.Errorf("dancers = %v, want %v", read.Recap.Routines[0].Dancers, want)
	}
}

func TestRecapLinkOldIosRequestWithoutRosterOrLabelHidesNamesAndIsFinal(t *testing.T) {
	fx, appearance := setupRecapFixture(t)
	current := fx.currentAppearance(t, appearance.Id)

	body := fmt.Sprintf(`{"eventId":%d,"expiresInDays":0,"recap":{"eventName":"Nuvo Nashville","subtitle":"","place":"","snapshotLabel":"",
		"routines":[{"entryId":%d,"name":"Rise Up","descriptors":"","roster":"","summary":"",
			"performances":[{"appearanceId":%d,"revision":%d,"when":"","matchup":"","results":[]}]}]}}`,
		fx.event.Id, fx.entry.Id, current.Id, current.Revision)
	var req CreateRecapLinkRequest
	if err := json.Unmarshal([]byte(body), &req); err != nil {
		t.Fatalf("old request did not decode: %v", err)
	}

	resp := fx.publishRecap(t, req)
	if resp.Link.IsSnapshot || resp.Link.SnapshotLabel != "" {
		t.Errorf("link = snapshot %v label %q, want final with no label", resp.Link.IsSnapshot, resp.Link.SnapshotLabel)
	}
	read, err := fx.readRecap(recapTokenFromURL(t, resp.URL))
	if err != nil {
		t.Fatal(err)
	}
	if len(read.Recap.Routines[0].Dancers) != 0 {
		t.Errorf("dancers = %v, want hidden", read.Recap.Routines[0].Dancers)
	}
	if !read.CreatedAt.IsZero() {
		t.Errorf("createdAt = %v on a final recap, want none", read.CreatedAt)
	}
}

func TestRecapSnapshotCarriesItsCreationTime(t *testing.T) {
	fx, appearance := setupRecapFixture(t)
	input := fx.recapInput(t, appearance)
	input.IsSnapshot = true

	resp := fx.publishRecap(t, CreateRecapLinkRequest{EventId: fx.event.Id, Recap: input})
	read, err := fx.readRecap(recapTokenFromURL(t, resp.URL))
	if err != nil {
		t.Fatal(err)
	}
	if !read.CreatedAt.Equal(resp.Link.CreatedAt) {
		t.Errorf("createdAt = %v, want %v", read.CreatedAt, resp.Link.CreatedAt)
	}
}

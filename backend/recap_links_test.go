package backend

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"reflect"
	"strings"
	"testing"
	"time"

	"go.hasen.dev/vbeam"
	"go.hasen.dev/vbolt"
	"golang.org/x/crypto/bcrypt"
)

func (fx resultsFixture) addMember(t *testing.T, email string, role AccessLevel) User {
	t.Helper()

	hash, _ := bcrypt.GenerateFromPassword([]byte("password123"), bcrypt.MinCost)
	var user User
	vbolt.WithWriteTx(fx.db, func(tx *vbolt.Tx) {
		user = AddUserTx(tx, CreateAccountRequest{Name: email, Email: email}, hash)
		addMembershipTx(tx, user.Id, fx.familyId, role, time.Now())
		vbolt.TxCommit(tx)
	})
	return user
}

func (fx resultsFixture) currentAppearance(t *testing.T, id int) Appearance {
	t.Helper()

	var appearance Appearance
	vbolt.WithReadTx(fx.db, func(tx *vbolt.Tx) {
		appearance = GetAppearanceById(tx, id)
	})
	return appearance
}

func (fx resultsFixture) recapInput(t *testing.T, appearance Appearance) RecapInput {
	t.Helper()

	current := fx.currentAppearance(t, appearance.Id)
	return RecapInput{
		ShowsNames: true,
		Routines: []RecapRoutineInput{{
			EntryId: fx.entry.Id,
			Performances: []RecapPerformanceInput{{
				AppearanceId: current.Id,
				Revision:     current.Revision,
			}},
		}},
	}
}

func (fx resultsFixture) publishRecap(t *testing.T, req CreateRecapLinkRequest) CreateRecapLinkResponse {
	t.Helper()

	var resp CreateRecapLinkResponse
	fx.as(t, func(ctx *vbeam.Context) {
		var err error
		resp, err = CreateRecapLink(ctx, req)
		if err != nil {
			t.Fatalf("CreateRecapLink() error = %v", err)
		}
	})
	return resp
}

func (fx resultsFixture) readRecap(token string) (resp GetRecapResponse, err error) {
	vbolt.WithReadTx(fx.db, func(tx *vbolt.Tx) {
		resp, err = GetRecap(&vbeam.Context{Tx: tx}, GetRecapRequest{Token: token})
	})
	return
}

func recapTokenFromURL(t *testing.T, url string) string {
	t.Helper()
	_, token, found := strings.Cut(url, RecapPathPrefix)
	if !found || token == "" {
		t.Fatal("published URL is missing a recap token")
	}
	return token
}

func setupRecapFixture(t *testing.T) (resultsFixture, Appearance) {
	t.Helper()

	fx := setupResultsFixture(t)
	appearance := fx.newAppearance(t)
	rank, outOf := 1, 12
	fx.setResults(t, appearance.Id, []ResultInput{
		{Kind: ResultKindPlacement, Rank: &rank, OutOf: &outOf},
		{Kind: ResultKindAward, Label: "Judges' Choice", PersonId: &fx.alice.Id},
	})
	return fx, appearance
}

func TestRecapLinkServesTheApprovedSnapshotWithoutSigningIn(t *testing.T) {
	fx, appearance := setupRecapFixture(t)

	resp := fx.publishRecap(t, CreateRecapLinkRequest{EventId: fx.event.Id, Recap: fx.recapInput(t, appearance)})
	snapshot, err := fx.readRecap(recapTokenFromURL(t, resp.URL))
	if err != nil {
		t.Fatalf("GetRecap() without a session: %v", err)
	}
	body, err := json.Marshal(snapshot.Recap)
	if err != nil {
		t.Fatal(err)
	}
	want := `{"kind":"dance","eventName":"Nuvo Nashville","seasonName":"2025-26","startDay":"2026-02-07T00:00:00Z","endDay":"0001-01-01T00:00:00Z","location":"","host":"Nuvo","isSnapshot":false,` +
		`"routines":[{"name":"Rise Up","format":"group","style":"","division":"","level":"","dancers":["Alice","Bob"],` +
		`"performances":[{"day":"0001-01-01T00:00:00Z","round":"","opponent":"","outcome":"","results":[` +
		`{"kind":"placement","label":"","rank":1,"outOf":12,"category":"","dancerName":"","individual":false},` +
		`{"kind":"award","label":"Judges' Choice","category":"","dancerName":"Alice","individual":true}],"media":[]}]}],"groupBy":"","sortByPlacement":false,"cover":null,"media":[],"highlights":[],"peopleHighlights":[],"people":[]}`
	if string(body) != want {
		t.Errorf("public recap = %s\nwant            %s", body, want)
	}
}

func TestRecapLinkBuildsEveryFieldFromTheRecords(t *testing.T) {
	fx := setupResultsFixture(t)
	start, end := "2026-11-14", "2026-11-15"
	var event Event
	fx.as(t, func(ctx *vbeam.Context) {
		resp, err := CreateEvent(ctx, CreateEventRequest{
			SeasonId: fx.season.Id, Name: "Starlight Regionals", Host: "Starlight Dance", Location: "Maple Hall, Riverton",
			StartDate: &start, EndDate: &end,
		})
		if err != nil {
			t.Fatalf("CreateEvent() error = %v", err)
		}
		event = resp.Event
	})
	solo := fx.createEntry(t, fx.season.Id, CreateEntryRequest{
		Name: "Paper Wings", Format: "Solo", Style: "Contemporary", Division: "Teen", Level: "Competitive",
		PersonIds: []int{fx.carol.Id},
	})
	duo := fx.createEntry(t, fx.season.Id, CreateEntryRequest{
		Name: "Head to Head", Format: "Duo", PersonIds: []int{fx.bob.Id, fx.alice.Id},
	})
	heats := fx.createAppearance(t, event.Id, solo.Id, "2026-11-14")
	finals := fx.createAppearance(t, event.Id, solo.Id, "2026-11-15")
	battle := fx.createAppearance(t, event.Id, duo.Id, "")
	scoreFor, scoreAgainst := 3, 1
	fx.as(t, func(ctx *vbeam.Context) {
		if _, err := UpdateAppearance(ctx, UpdateAppearanceRequest{Id: battle.Id, Matchup: &MatchupInput{
			Round: "Semifinal", Opponent: "The Comets", Outcome: "win", ScoreFor: &scoreFor, ScoreAgainst: &scoreAgainst,
		}}); err != nil {
			t.Fatalf("UpdateAppearance() error = %v", err)
		}
	})
	second, field, points := 2, 22, 287.5
	fx.setResults(t, finals.Id, []ResultInput{
		{Kind: ResultKindAward, Label: "Choreography Award"},
		{Kind: ResultKindScore, Score: &points},
		{Kind: ResultKindAward, Label: "Category Winner", Category: "Open", PersonId: &fx.carol.Id},
		{Kind: ResultKindAdjudication, Label: "Elite"},
		{Kind: ResultKindPlacement, Rank: &second, OutOf: &field, Category: "Teen Solo"},
	})

	input := func(showsNames bool) RecapInput {
		return RecapInput{
			ShowsNames: showsNames,
			IsSnapshot: true,
			Routines: []RecapRoutineInput{
				{EntryId: duo.Id, Performances: []RecapPerformanceInput{
					{AppearanceId: battle.Id, Revision: fx.currentAppearance(t, battle.Id).Revision},
				}},
				{EntryId: solo.Id, Performances: []RecapPerformanceInput{
					{AppearanceId: heats.Id, Revision: fx.currentAppearance(t, heats.Id).Revision},
					{AppearanceId: finals.Id, Revision: fx.currentAppearance(t, finals.Id).Revision},
				}},
			},
		}
	}

	shown := fx.publishRecap(t, CreateRecapLinkRequest{EventId: event.Id, Recap: input(true)})
	read, err := fx.readRecap(recapTokenFromURL(t, shown.URL))
	if err != nil {
		t.Fatalf("GetRecap() error = %v", err)
	}
	if !read.CreatedAt.Equal(shown.Link.CreatedAt) || read.CreatedAt.IsZero() {
		t.Errorf("GetRecap().CreatedAt = %v, want the link's creation time %v", read.CreatedAt, shown.Link.CreatedAt)
	}
	body, _ := json.Marshal(read.Recap)
	want := `{"kind":"dance","eventName":"Starlight Regionals","seasonName":"2025-26","startDay":"2026-11-14T00:00:00Z","endDay":"2026-11-15T00:00:00Z","location":"Maple Hall, Riverton","host":"Starlight Dance","isSnapshot":true,"routines":[` +
		`{"name":"Head to Head","format":"Duo","style":"","division":"","level":"","dancers":["Bob","Alice"],"performances":[` +
		`{"day":"0001-01-01T00:00:00Z","round":"Semifinal","opponent":"The Comets","outcome":"win","scoreFor":3,"scoreAgainst":1,"results":[],"media":[]}]},` +
		`{"name":"Paper Wings","format":"Solo","style":"Contemporary","division":"Teen","level":"Competitive","dancers":["Carol"],"performances":[` +
		`{"day":"2026-11-14T00:00:00Z","round":"","opponent":"","outcome":"","results":[],"media":[]},` +
		`{"day":"2026-11-15T00:00:00Z","round":"","opponent":"","outcome":"","results":[` +
		`{"kind":"placement","label":"","rank":2,"outOf":22,"category":"Teen Solo","dancerName":"","individual":false},` +
		`{"kind":"adjudication","label":"Elite","category":"","dancerName":"","individual":false},` +
		`{"kind":"award","label":"Choreography Award","category":"","dancerName":"","individual":false},` +
		`{"kind":"award","label":"Category Winner","category":"Open","dancerName":"Carol","individual":true},` +
		`{"kind":"score","label":"","category":"","score":287.5,"dancerName":"","individual":false}],"media":[]}]}],"groupBy":"","sortByPlacement":false,"cover":null,"media":[],"highlights":[],"peopleHighlights":[],"people":[]}`
	if string(body) != want {
		t.Errorf("public recap = %s\nwant            %s", body, want)
	}

	hidden := fx.publishRecap(t, CreateRecapLinkRequest{EventId: event.Id, Recap: input(false)})
	read, err = fx.readRecap(recapTokenFromURL(t, hidden.URL))
	if err != nil {
		t.Fatalf("GetRecap(hidden names) error = %v", err)
	}
	solo0 := read.Recap.Routines[1]
	if len(read.Recap.Routines[0].Dancers) != 0 || len(solo0.Dancers) != 0 {
		t.Errorf("hidden names: dancers = %v / %v, want none", read.Recap.Routines[0].Dancers, solo0.Dancers)
	}
	winner := solo0.Performances[1].Results[3]
	if winner.Label != "Category Winner" || !winner.Individual || winner.DancerName != "" {
		t.Errorf("hidden names: per-dancer result = %+v, want individual with no name", winner)
	}
}

func TestRecapPageHeaders(t *testing.T) {
	app := vbeam.NewApplication("Recap header test", nil)
	path := RecapPathPrefix + "test-token"
	app.HandleFunc(path, func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusOK)
	})
	rec := httptest.NewRecorder()
	NewSecurityWrapper(app).ServeHTTP(rec, httptest.NewRequest(http.MethodGet, path, nil))
	headers := rec.Header()
	if got := headers.Get("Cache-Control"); got != "no-store" {
		t.Errorf("Cache-Control = %q, want no-store", got)
	}
	if got := headers.Get("Referrer-Policy"); got != "no-referrer" {
		t.Errorf("Referrer-Policy = %q, want no-referrer", got)
	}
	if got := headers.Get("X-Robots-Tag"); !strings.Contains(got, "noindex") {
		t.Errorf("X-Robots-Tag = %q, want noindex", got)
	}
}

func TestRecapLinkStaysAsApprovedAfterTheEventChanges(t *testing.T) {
	fx, appearance := setupRecapFixture(t)

	resp := fx.publishRecap(t, CreateRecapLinkRequest{EventId: fx.event.Id, Recap: fx.recapInput(t, appearance)})
	token := recapTokenFromURL(t, resp.URL)
	before, err := fx.readRecap(token)
	if err != nil {
		t.Fatalf("GetRecap() before editing: %v", err)
	}

	rank := 3
	fx.setResults(t, appearance.Id, []ResultInput{{Kind: ResultKindPlacement, Rank: &rank}})
	fx.as(t, func(ctx *vbeam.Context) {
		if _, err := UpdateEntry(ctx, UpdateEntryRequest{Id: fx.entry.Id, Name: "Renamed"}); err != nil {
			t.Fatalf("UpdateEntry() error = %v", err)
		}
	})

	after, err := fx.readRecap(token)
	if err != nil {
		t.Fatalf("GetRecap() after editing: %v", err)
	}
	if !reflect.DeepEqual(after, before) {
		t.Error("published recap changed after the event was edited")
	}
}

func TestRecapLinkFailsOnceRevokedOrExpired(t *testing.T) {
	fx, appearance := setupRecapFixture(t)

	revoked := fx.publishRecap(t, CreateRecapLinkRequest{EventId: fx.event.Id, Recap: fx.recapInput(t, appearance)})
	expiring := fx.publishRecap(t, CreateRecapLinkRequest{EventId: fx.event.Id, ExpiresInDays: 7, Recap: fx.recapInput(t, appearance)})

	if _, err := fx.readRecap(recapTokenFromURL(t, expiring.URL)); err != nil {
		t.Fatalf("GetRecap() before expiry: %v", err)
	}

	fx.as(t, func(ctx *vbeam.Context) {
		if _, err := RevokeRecapLink(ctx, RevokeRecapLinkRequest{Id: revoked.Link.Id}); err != nil {
			t.Fatalf("RevokeRecapLink() error = %v", err)
		}
	})
	vbolt.WithWriteTx(fx.db, func(tx *vbolt.Tx) {
		link := GetRecapLinkById(tx, expiring.Link.Id)
		link.ExpiresAt = time.Now().Add(-time.Minute)
		writeRecapLinkTx(tx, &link)
		vbolt.TxCommit(tx)
	})

	for name, token := range map[string]string{
		"revoked": recapTokenFromURL(t, revoked.URL),
		"expired": recapTokenFromURL(t, expiring.URL),
		"unknown": "not-a-token",
		"empty":   "",
	} {
		if _, err := fx.readRecap(token); err != ErrRecapUnavailable {
			t.Errorf("%s: GetRecap() error = %v, want %v", name, err, ErrRecapUnavailable)
		}
	}
}

func TestCreateRecapLinkChecksEveryIncludedRecord(t *testing.T) {
	fx, appearance := setupRecapFixture(t)

	otherEvent := fx.createEvent(t, fx.season.Id, "Other", "", "2026-03-01")
	otherAppearance := fx.createAppearance(t, otherEvent.Id, fx.entry.Id, "")

	stale := fx.recapInput(t, appearance)
	stale.Routines[0].Performances[0].Revision--

	foreignAppearance := fx.recapInput(t, appearance)
	foreignAppearance.Routines[0].Performances[0].AppearanceId = otherAppearance.Id

	foreignEntry := fx.recapInput(t, appearance)
	foreignEntry.Routines[0].EntryId = fx.otherEntry.Id

	duplicated := fx.recapInput(t, appearance)
	duplicated.Routines = append(duplicated.Routines, duplicated.Routines[0])

	appearanceTwice := fx.recapInput(t, appearance)
	appearanceTwice.Routines[0].Performances = append(appearanceTwice.Routines[0].Performances, appearanceTwice.Routines[0].Performances[0])

	empty := fx.recapInput(t, appearance)
	empty.Routines = nil

	cases := []struct {
		name string
		req  CreateRecapLinkRequest
		want error
	}{
		{"stale revision", CreateRecapLinkRequest{EventId: fx.event.Id, Recap: stale}, ErrRecapOutOfDate},
		{"appearance from another event", CreateRecapLinkRequest{EventId: fx.event.Id, Recap: foreignAppearance}, ErrRecapNotThisEvent},
		{"entry from another season", CreateRecapLinkRequest{EventId: fx.event.Id, Recap: foreignEntry}, ErrRecapNotThisEvent},
		{"routine twice", CreateRecapLinkRequest{EventId: fx.event.Id, Recap: duplicated}, ErrRecapNotThisEvent},
		{"performance twice", CreateRecapLinkRequest{EventId: fx.event.Id, Recap: appearanceTwice}, ErrRecapNotThisEvent},
		{"no routines", CreateRecapLinkRequest{EventId: fx.event.Id, Recap: empty}, ErrRecapEmpty},
		{"expiry over a year", CreateRecapLinkRequest{EventId: fx.event.Id, ExpiresInDays: 400, Recap: fx.recapInput(t, appearance)}, ErrRecapExpiry},
	}
	for _, tc := range cases {
		fx.as(t, func(ctx *vbeam.Context) {
			if _, err := CreateRecapLink(ctx, tc.req); err != tc.want {
				t.Errorf("%s: CreateRecapLink() error = %v, want %v", tc.name, err, tc.want)
			}
		})
	}

	vbolt.WithReadTx(fx.db, func(tx *vbolt.Tx) {
		if links := getEventRecapLinks(tx, fx.event.Id); len(links) != 0 {
			t.Errorf("rejected requests stored %d links", len(links))
		}
	})
}

func TestRecapLinkPermissions(t *testing.T) {
	fx, appearance := setupRecapFixture(t)

	viewer := fx.addMember(t, "viewer@example.com", AccessView)
	contributor := fx.addMember(t, "contributor@example.com", AccessContribute)
	otherContributor := fx.addMember(t, "other@example.com", AccessContribute)
	req := CreateRecapLinkRequest{EventId: fx.event.Id, Recap: fx.recapInput(t, appearance)}

	fx.asUser(t, viewer, func(ctx *vbeam.Context) {
		if _, err := CreateRecapLink(ctx, req); err != ErrEventNotFound {
			t.Errorf("viewer CreateRecapLink() error = %v, want %v", err, ErrEventNotFound)
		}
	})

	var contributorLink CreateRecapLinkResponse
	fx.asUser(t, contributor, func(ctx *vbeam.Context) {
		var err error
		contributorLink, err = CreateRecapLink(ctx, req)
		if err != nil {
			t.Fatalf("contributor CreateRecapLink() error = %v", err)
		}
	})

	fx.asUser(t, otherContributor, func(ctx *vbeam.Context) {
		resp, err := ListRecapLinks(ctx, ListRecapLinksRequest{EventId: fx.event.Id})
		if err != nil || len(resp.Links) != 1 {
			t.Fatalf("ListRecapLinks() = %+v, %v; want the one link", resp, err)
		}
		if resp.Links[0].CanRevoke {
			t.Error("another contributor is offered revoke on a link they did not create")
		}
		if _, err := RevokeRecapLink(ctx, RevokeRecapLinkRequest{Id: contributorLink.Link.Id}); err != ErrRecapLinkNotAllowed {
			t.Errorf("other contributor RevokeRecapLink() error = %v, want %v", err, ErrRecapLinkNotAllowed)
		}
	})

	fx.as(t, func(ctx *vbeam.Context) {
		resp, err := ListRecapLinks(ctx, ListRecapLinksRequest{EventId: fx.event.Id})
		if err != nil || len(resp.Links) != 1 || !resp.Links[0].CanRevoke {
			t.Fatalf("owner ListRecapLinks() = %+v, %v; want a revocable link", resp, err)
		}
		if resp.Links[0].CreatedByName != contributor.Name {
			t.Errorf("CreatedByName = %q, want %q", resp.Links[0].CreatedByName, contributor.Name)
		}
		if _, err := RevokeRecapLink(ctx, RevokeRecapLinkRequest{Id: contributorLink.Link.Id}); err != nil {
			t.Errorf("owner RevokeRecapLink() error = %v", err)
		}
	})
}

func TestDeletingAnEventRemovesItsRecapLinks(t *testing.T) {
	fx, appearance := setupRecapFixture(t)

	resp := fx.publishRecap(t, CreateRecapLinkRequest{EventId: fx.event.Id, Recap: fx.recapInput(t, appearance)})
	fx.as(t, func(ctx *vbeam.Context) {
		if _, err := DeleteEvent(ctx, EventIdRequest{Id: fx.event.Id}); err != nil {
			t.Fatalf("DeleteEvent() error = %v", err)
		}
	})

	if _, err := fx.readRecap(recapTokenFromURL(t, resp.URL)); err != ErrRecapUnavailable {
		t.Errorf("GetRecap() after deleting event = %v, want %v", err, ErrRecapUnavailable)
	}
	vbolt.WithReadTx(fx.db, func(tx *vbolt.Tx) {
		if link := GetRecapLinkById(tx, resp.Link.Id); link.Id != 0 {
			t.Error("recap link row survived its event")
		}
	})
}

func TestRecapPathsAreRedactedAndRateLimited(t *testing.T) {
	if got := redactRecapPath("/recap/abc123"); got != "/recap/[redacted]" {
		t.Errorf("redactRecapPath(page) = %q", got)
	}
	if got := redactRecapPath("/recap/abc123/recap.css"); got != "/recap/[redacted]/recap.css" {
		t.Errorf("redactRecapPath(asset) = %q", got)
	}
	if got := redactRecapPath("/api/photo/1"); got != "/api/photo/1" {
		t.Errorf("redactRecapPath(other) = %q", got)
	}
	if rule, ok := ruleForPath("/recap/abc123"); !ok || rule.Name != rateRuleRecapRead.Name {
		t.Errorf("ruleForPath(/recap/...) = %+v, %v; want the recap-read rule", rule, ok)
	}
}

func TestPerformanceRecapPublishesCastOnlyWhenNamesAreShared(t *testing.T) {
	fx := setupResultsFixture(t)
	opening := "2026-12-10"
	closing := "2026-12-11"
	var production EntryResponse
	fx.as(t, func(ctx *vbeam.Context) {
		var err error
		production, err = CreateEntry(ctx, CreateEntryRequest{
			SeasonId:      fx.season.Id,
			Name:          "The Winter Show",
			PersonIds:     []int{fx.alice.Id, fx.bob.Id},
			Roles:         map[int]string{fx.alice.Id: "Narrator"},
			ProductionRun: &ProductionRunInput{StartDate: &opening, EndDate: &closing, Location: "School theater"},
		})
		if err != nil {
			t.Fatal(err)
		}
	})
	if production.Event == nil || !production.Event.Noncompetitive || production.Entry.Roles[fx.alice.Id] != "Narrator" {
		t.Fatalf("production missing run or roles: %+v", production)
	}

	var showing Appearance
	vbolt.WithReadTx(fx.db, func(tx *vbolt.Tx) {
		appearances := GetEventAppearances(tx, production.Event.Id)
		if len(appearances) != 1 || appearances[0].EntryId != production.Entry.Entry.Id {
			t.Fatalf("want one showing linked to the production, got %+v", appearances)
		}
		showing = appearances[0]
	})

	// Saving from a client that only knows the roster IDs retains existing roles.
	fx.as(t, func(ctx *vbeam.Context) {
		_, err := SetEntryRoster(ctx, SetEntryRosterRequest{
			EntryId: production.Entry.Entry.Id, PersonIds: production.Entry.PersonIds,
		})
		if err != nil {
			t.Fatal(err)
		}
	})

	for _, showsNames := range []bool{false, true} {
		link := fx.publishRecap(t, CreateRecapLinkRequest{
			EventId: production.Event.Id, ExpiresInDays: 7,
			Recap: RecapInput{
				ShowsNames: showsNames, IsSnapshot: true, Introduction: "  The opening night recording.  ",
				GroupBy: "dancer", SortByPlacement: true,
				Routines: []RecapRoutineInput{{
					EntryId:      showing.EntryId,
					Performances: []RecapPerformanceInput{{AppearanceId: showing.Id, Revision: showing.Revision}},
				}},
			},
		})
		read, err := fx.readRecap(recapTokenFromURL(t, link.URL))
		if err != nil {
			t.Fatal(err)
		}
		recap := read.Recap
		if !recap.Noncompetitive || recap.IsSnapshot || recap.SortByPlacement || recap.GroupBy != "none" ||
			recap.Introduction != "The opening night recording." {
			t.Fatalf("incorrect published performance recap: %+v", recap)
		}
		routine := recap.Routines[0]
		if showsNames {
			if len(routine.Cast) != 2 || routine.Cast[0].Role != "Narrator" {
				t.Fatalf("cast should contain both members and the saved role: %+v", routine.Cast)
			}
		} else if len(routine.Cast) != 0 || len(routine.Dancers) != 0 {
			t.Fatalf("cast names and roles should be omitted: %+v", routine)
		}
	}
}

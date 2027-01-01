package backend

import (
	"testing"
	"time"

	"go.hasen.dev/vbolt"
	"go.hasen.dev/vpack"
)

type homeQuestionFixture struct {
	parent      User
	grandparent User
	parents     int
	elders      int
}

func setupHomeQuestionFixture(t *testing.T) homeQuestionFixture {
	t.Helper()
	pf, cleanup := setupPersonFamilyFixture(t)
	t.Cleanup(cleanup)
	fx := homeQuestionFixture{parent: pf.both, grandparent: pf.soloB, parents: pf.famA, elders: pf.famB}
	vbolt.WithWriteTx(appDb, func(tx *vbolt.Tx) {
		if err := RemovePersonFromFamilyTx(tx, pf.shared.Id, pf.famB); err != nil {
			t.Fatal(err)
		}
		vbolt.TxCommit(tx)
	})
	return fx
}

func (fx homeQuestionFixture) offerLink(t *testing.T) FamilyLinkView {
	t.Helper()
	var code string
	vbolt.WithReadTx(appDb, func(tx *vbolt.Tx) { code = GetFamily(tx, fx.elders).InviteCode })
	resp, err := callProc(t, fx.parent, CreateFamilyLink, CreateFamilyLinkRequest{
		FamilyId: fx.parents, InviteCode: code, Scopes: LinkScopes{People: true},
	})
	if err != nil || !resp.Success {
		t.Fatalf("CreateFamilyLink: %v %q", err, resp.Error)
	}
	return resp.Link
}

func (fx homeQuestionFixture) accept(t *testing.T, linkId int, showOnHome *bool) {
	t.Helper()
	resp, err := callProc(t, fx.grandparent, AcceptFamilyLink, AcceptFamilyLinkRequest{
		Id: linkId, ShowOnHome: showOnHome,
	})
	if err != nil || !resp.Success {
		t.Fatalf("AcceptFamilyLink: %v %q", err, resp.Error)
	}
}

func (fx homeQuestionFixture) newGrandchild(t *testing.T, name string) Person {
	t.Helper()
	var child Person
	vbolt.WithWriteTx(appDb, func(tx *vbolt.Tx) {
		var err error
		child, err = AddPersonTx(tx, AddPersonRequest{Name: name, Birthdate: "2025-02-03"}, fx.parents)
		if err != nil {
			t.Fatal(err)
		}
		vbolt.TxCommit(tx)
	})
	return child
}

func (fx homeQuestionFixture) share(t *testing.T, person Person, relationship string) {
	t.Helper()
	resp, err := callProc(t, fx.parent, SharePersonWithFamily, SharePersonRequest{
		PersonId: person.Id, FamilyId: fx.elders, Kind: relationship,
	})
	if err != nil || !resp.Success {
		t.Fatalf("SharePersonWithFamily: %v %q", err, resp.Error)
	}
}

func (fx homeQuestionFixture) wantExtended(t *testing.T, name string, want bool) {
	t.Helper()
	got, listed := listedExtended(t, fx.grandparent)[name]
	if !listed || got != want {
		t.Errorf("%s: listed = %v, extended = %v; want extended = %v", name, listed, got, want)
	}
}

func TestLinkAnswerDecidesTheGroupOfPeopleSharedLater(t *testing.T) {
	yes, no := true, false
	for _, c := range []struct {
		name     string
		answer   *bool
		extended bool
	}{
		{"yes", &yes, false},
		{"no", &no, true},
		{"a client that sends no answer", nil, false},
	} {
		t.Run(c.name, func(t *testing.T) {
			fx := setupHomeQuestionFixture(t)
			fx.accept(t, fx.offerLink(t).Id, c.answer)
			fx.share(t, fx.newGrandchild(t, "Wren"), "Granddaughter")
			fx.wantExtended(t, "Wren", c.extended)
			if listedExtended(t, fx.parent)["Wren"] {
				t.Error("the answer changed the sharing household's own group")
			}
		})
	}
}

func TestSharingAgainKeepsTheHouseholdsChoice(t *testing.T) {
	for name, showOnHome := range map[string]bool{"shown, then moved off": true, "not shown, then moved on": false} {
		t.Run(name, func(t *testing.T) {
			fx := setupHomeQuestionFixture(t)
			fx.accept(t, fx.offerLink(t).Id, &showOnHome)
			wren := fx.newGrandchild(t, "Wren")
			fx.share(t, wren, "")

			moveTo(t, fx.grandparent, fx.elders, showOnHome, wren.Id)
			fx.share(t, wren, "Granddaughter")
			fx.wantExtended(t, "Wren", showOnHome)
		})
	}
}

func TestOnlyTheReceivingHouseholdAnswers(t *testing.T) {
	yes, no := true, false
	fx := setupHomeQuestionFixture(t)
	// The fixture's parent also belongs to the receiving household.
	vbolt.WithWriteTx(appDb, func(tx *vbolt.Tx) {
		detachUserFromFamilyTx(tx, fx.parent, fx.elders)
		vbolt.TxCommit(tx)
	})
	link := fx.offerLink(t)
	fx.accept(t, link.Id, &no)

	if _, err := callProc(t, fx.parent, AcceptFamilyLink, AcceptFamilyLinkRequest{
		Id: link.Id, ShowOnHome: &yes,
	}); err == nil {
		t.Error("the sharing household answered for the receiving one")
	}
	if resp, err := callProc(t, fx.parent, UpdateFamilyLink, UpdateFamilyLinkRequest{
		Id: link.Id, Kind: "grandparents", Scopes: LinkScopes{People: true, Photos: true},
	}); err != nil || !resp.Success {
		t.Fatalf("UpdateFamilyLink: %v %q", err, resp.Error)
	}
	fx.share(t, fx.newGrandchild(t, "Wren"), "")
	fx.wantExtended(t, "Wren", true)
}

func TestAcceptingAgainWithoutAnAnswerKeepsTheOneGiven(t *testing.T) {
	no := false
	fx := setupHomeQuestionFixture(t)
	link := fx.offerLink(t)
	fx.accept(t, link.Id, &no)
	fx.accept(t, link.Id, nil)
	fx.share(t, fx.newGrandchild(t, "Wren"), "")
	fx.wantExtended(t, "Wren", true)
}

func TestLinksFromBeforeTheQuestionReadAsYes(t *testing.T) {
	created := time.Date(2026, 3, 4, 5, 6, 7, 0, time.UTC)
	old := FamilyLink{
		Id: 4, FromFamilyId: 2, ToFamilyId: 7, Kind: "grandparents",
		Access: AccessView, Scopes: 6, Status: LinkAccepted, CreatedAt: created,
	}
	packV1 := func(self *FamilyLink, buf *vpack.Buffer) {
		vpack.Version(1, buf)
		vpack.Int(&self.Id, buf)
		vpack.Int(&self.FromFamilyId, buf)
		vpack.Int(&self.ToFamilyId, buf)
		vpack.String(&self.Kind, buf)
		vpack.IntEnum(&self.Access, buf)
		vpack.Int(&self.Scopes, buf)
		vpack.IntEnum(&self.Status, buf)
		vpack.Time(&self.CreatedAt, buf)
	}

	got := vpack.FromBytes(vpack.ToBytes(&old, packV1), PackFamilyLink)
	if got == nil || !got.CreatedAt.Equal(created) {
		t.Fatalf("version 1 link decoded as %+v", got)
	}
	got.CreatedAt = old.CreatedAt
	if *got != old {
		t.Errorf("version 1 link decoded as %+v, want %+v", *got, old)
	}
}

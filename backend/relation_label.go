package backend

import "go.hasen.dev/vbolt"

type genderedTerm struct {
	male    string
	female  string
	neutral string
}

func (t genderedTerm) forGender(gender GenderType) string {
	switch gender {
	case Male:
		return t.male
	case Female:
		return t.female
	}
	return t.neutral
}

var (
	termChild       = genderedTerm{"son", "daughter", "child"}
	termParent      = genderedTerm{"father", "mother", "parent"}
	termSibling     = genderedTerm{"brother", "sister", "sibling"}
	termPartner     = genderedTerm{"husband", "wife", "partner"}
	termGrandchild  = genderedTerm{"grandson", "granddaughter", "grandchild"}
	termGrandparent = genderedTerm{"grandfather", "grandmother", "grandparent"}
	termSiblingKid  = genderedTerm{"nephew", "niece", "nibling"}
	termParentSib   = genderedTerm{"uncle", "aunt", "aunt or uncle"}
	termCousin      = genderedTerm{"cousin", "cousin", "cousin"}

	termGreatGrandchild  = genderedTerm{"great-grandson", "great-granddaughter", "great-grandchild"}
	termGreatGrandparent = genderedTerm{"great-grandfather", "great-grandmother", "great-grandparent"}
	termSiblingGrandkid  = genderedTerm{"grandnephew", "grandniece", "grandnibling"}
	termGrandparentSib   = genderedTerm{"great-uncle", "great-aunt", "great-aunt or great-uncle"}

	termFormerPartner = genderedTerm{"former husband", "former wife", "former partner"}

	termStepchild    = genderedTerm{"stepson", "stepdaughter", "stepchild"}
	termStepparent   = genderedTerm{"stepfather", "stepmother", "stepparent"}
	termStepsibling  = genderedTerm{"stepbrother", "stepsister", "stepsibling"}
	termParentInLaw  = genderedTerm{"father-in-law", "mother-in-law", "parent-in-law"}
	termChildInLaw   = genderedTerm{"son-in-law", "daughter-in-law", "child-in-law"}
	termSiblingInLaw = genderedTerm{"brother-in-law", "sister-in-law", "sibling-in-law"}
)

type relationMatch struct {
	term  genderedTerm
	group string
}

const (
	GroupParent   = "parent"
	GroupChild    = "child"
	GroupSibling  = "sibling"
	GroupPartner  = "partner"
	GroupExtended = "extended"
)

// RelationLabel names what target is to subject, or returns "" when they are
// not related closely enough to have a name.
func RelationLabel(tx *vbolt.Tx, subject Person, target Person) string {
	return newRelationNamer(tx, subject).label(target)
}

// relationNamer names many people against one subject, walking the further
// generations at most once.
type relationNamer struct {
	tx      *vbolt.Tx
	subject Person
	further map[int]genderedTerm
}

func newRelationNamer(tx *vbolt.Tx, subject Person) *relationNamer {
	return &relationNamer{tx: tx, subject: subject}
}

func (n *relationNamer) label(target Person) string {
	match, found := n.match(target)
	if !found {
		return ""
	}
	return match.term.forGender(target.Gender)
}

// match prefers any closer relation, in-laws and steps included, to a further one.
func (n *relationNamer) match(target Person) (relationMatch, bool) {
	if n.subject.Id == 0 || target.Id == 0 || n.subject.Id == target.Id {
		return relationMatch{}, false
	}
	if match, found := closeRelationBetween(n.tx, n.subject, target); found {
		return match, true
	}
	if n.further == nil {
		n.further = furtherRelatives(n.tx, n.subject.Id)
	}
	term, found := n.further[target.Id]
	return relationMatch{term, GroupExtended}, found
}

func furtherRelatives(tx *vbolt.Tx, subjectId int) map[int]genderedTerm {
	terms := make(map[int]genderedTerm)
	name := func(ids []int, term genderedTerm) {
		for _, id := range ids {
			if _, named := terms[id]; !named {
				terms[id] = term
			}
		}
	}
	grandparents := stepOut(tx, parentsOf(tx, subjectId), parentsOf)
	grandchildren := stepOut(tx, childrenOf(tx, subjectId), childrenOf)
	siblingKids := stepOut(tx, SiblingsOf(tx, subjectId), childrenOf)

	name(stepOut(tx, grandchildren, childrenOf), termGreatGrandchild)
	name(stepOut(tx, grandparents, parentsOf), termGreatGrandparent)
	name(stepOut(tx, siblingKids, childrenOf), termSiblingGrandkid)
	name(stepOut(tx, grandparents, SiblingsOf), termGrandparentSib)
	return terms
}

// stepOut follows one kind of relation from each person, listing everyone once.
func stepOut(tx *vbolt.Tx, from []int, next func(*vbolt.Tx, int) []int) (ids []int) {
	seen := make(map[int]bool)
	for _, personId := range from {
		for _, id := range next(tx, personId) {
			if !seen[id] {
				seen[id] = true
				ids = append(ids, id)
			}
		}
	}
	return
}

func closeRelationBetween(tx *vbolt.Tx, subject Person, target Person) (relationMatch, bool) {
	subjectParents := parentsOf(tx, subject.Id)
	subjectChildren := childrenOf(tx, subject.Id)
	subjectPartners := partnersOf(tx, subject.Id)

	if containsId(subjectChildren, target.Id) {
		return relationMatch{termChild, GroupChild}, true
	}
	if containsId(subjectParents, target.Id) {
		return relationMatch{termParent, GroupParent}, true
	}
	if containsId(subjectPartners, target.Id) {
		return relationMatch{termPartner, GroupPartner}, true
	}
	if containsId(formerPartnersOf(tx, subject.Id), target.Id) {
		return relationMatch{termFormerPartner, GroupExtended}, true
	}
	if containsId(SiblingsOf(tx, subject.Id), target.Id) {
		return relationMatch{termSibling, GroupSibling}, true
	}

	for _, childId := range subjectChildren {
		if containsId(childrenOf(tx, childId), target.Id) {
			return relationMatch{termGrandchild, GroupExtended}, true
		}
	}
	for _, parentId := range subjectParents {
		if containsId(parentsOf(tx, parentId), target.Id) {
			return relationMatch{termGrandparent, GroupExtended}, true
		}
	}
	for _, siblingId := range SiblingsOf(tx, subject.Id) {
		if containsId(childrenOf(tx, siblingId), target.Id) {
			return relationMatch{termSiblingKid, GroupExtended}, true
		}
	}
	for _, parentId := range subjectParents {
		if containsId(SiblingsOf(tx, parentId), target.Id) {
			return relationMatch{termParentSib, GroupExtended}, true
		}
	}
	for _, parentId := range subjectParents {
		for _, auntId := range SiblingsOf(tx, parentId) {
			if containsId(childrenOf(tx, auntId), target.Id) {
				return relationMatch{termCousin, GroupExtended}, true
			}
		}
	}

	// Step and in-law relationships are checked after blood ones so a person who
	// is both keeps the closer name.
	for _, partnerId := range subjectPartners {
		if containsId(childrenOf(tx, partnerId), target.Id) {
			return relationMatch{termStepchild, GroupExtended}, true
		}
		if containsId(parentsOf(tx, partnerId), target.Id) {
			return relationMatch{termParentInLaw, GroupExtended}, true
		}
		if containsId(SiblingsOf(tx, partnerId), target.Id) {
			return relationMatch{termSiblingInLaw, GroupExtended}, true
		}
	}
	for _, parentId := range subjectParents {
		if containsId(partnersOf(tx, parentId), target.Id) {
			return relationMatch{termStepparent, GroupExtended}, true
		}
		for _, stepparentId := range partnersOf(tx, parentId) {
			if containsId(childrenOf(tx, stepparentId), target.Id) {
				return relationMatch{termStepsibling, GroupExtended}, true
			}
		}
	}
	for _, childId := range subjectChildren {
		if containsId(partnersOf(tx, childId), target.Id) {
			return relationMatch{termChildInLaw, GroupExtended}, true
		}
	}
	for _, siblingId := range SiblingsOf(tx, subject.Id) {
		if containsId(partnersOf(tx, siblingId), target.Id) {
			return relationMatch{termSiblingInLaw, GroupExtended}, true
		}
	}

	return relationMatch{}, false
}

// viewerPerson is the person record standing in for the acting user, used as
// the subject that derived relationship labels are phrased against.
func viewerPerson(tx *vbolt.Tx, user User) Person {
	if user.PersonId == 0 {
		return Person{}
	}
	return GetPersonById(tx, user.PersonId)
}

func labelPeopleFor(tx *vbolt.Tx, user User, people []Person) {
	subject := viewerPerson(tx, user)
	if subject.Id == 0 {
		return
	}
	namer := newRelationNamer(tx, subject)
	for i := range people {
		people[i].Relationship = namer.label(people[i])
	}
}

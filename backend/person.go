package backend

import (
	"encoding/binary"
	"errors"
	"family/cfg"
	"fmt"
	"math"
	"sort"
	"strings"
	"time"

	"go.hasen.dev/vbeam"
	"go.hasen.dev/vbolt"
	"go.hasen.dev/vpack"
)

func RegisterPersonMethods(app *vbeam.Application) {
	vbeam.RegisterProc(app, AddPerson)
	vbeam.RegisterProc(app, ListPeople)
	vbeam.RegisterProc(app, GetPerson)
	vbeam.RegisterProc(app, UpdatePerson)
	vbeam.RegisterProc(app, SetProfilePhoto)
	vbeam.RegisterProc(app, MergePeople)
	vbeam.RegisterProc(app, GetPersonDeletionSummary)
	vbeam.RegisterProc(app, DeletePerson)
	vbeam.RegisterProc(app, GetFamilyTimeline)
	vbeam.RegisterProc(app, ListHouseholdPeople)
	vbeam.RegisterProc(app, SetPeopleExtended)
}

type GenderType int

const (
	Male GenderType = iota
	Female
	Unknown
)

type AddPersonRequest struct {
	Name      string `json:"name"`
	Gender    int    `json:"gender"`
	Birthdate string `json:"birthdate"`
	// StatedBirth replaces Birthdate. Clients that predate it leave it out.
	StatedBirth *StatedDate `json:"statedBirth,omitempty"`
	IsPregnancy bool        `json:"isPregnancy"`
	FamilyId    int         `json:"familyId,omitempty"`
	Extended    bool        `json:"extended,omitempty"`
	BirthDetails
	DeathDetails
	UserId int `json:"-"`

	Stated   StatedRelation `json:"stated,omitempty"`
	AnchorId int            `json:"anchorId,omitempty"`
	// AdditionalAnchorIds states the same relation against more people, so a
	// child can be linked to both parents as they are added.
	AdditionalAnchorIds []int `json:"additionalAnchorIds,omitempty"`
	// ChildIds makes the new person a parent of these people too, so a
	// partner added after the children isn't left a step-parent.
	ChildIds []int `json:"childIds,omitempty"`
}

type UpdatePersonRequest struct {
	Id        int    `json:"id"`
	Name      string `json:"name"`
	Gender    int    `json:"gender"`
	Birthdate string `json:"birthdate"`
	// StatedBirth replaces Birthdate. Without it, a stored birth date that
	// isn't a full date is kept and Birthdate is ignored.
	StatedBirth *StatedDate `json:"statedBirth,omitempty"`
	IsPregnancy bool        `json:"isPregnancy"`
	BirthDetails
	DeathDetails
}

type GetPersonRequest struct {
	Id int `json:"id"`
}

type SetProfilePhotoRequest struct {
	PersonId  int     `json:"personId"`
	PhotoId   int     `json:"photoId"`
	CropX     float64 `json:"cropX"`
	CropY     float64 `json:"cropY"`
	CropScale float64 `json:"cropScale"`
}

type SetProfilePhotoResponse struct {
	Person Person `json:"person"`
}

type MergePeopleRequest struct {
	SourcePersonId int `json:"sourcePersonId"`
	TargetPersonId int `json:"targetPersonId"`
}

type MergePeopleResponse struct {
	Success           bool   `json:"success"`
	TargetPerson      Person `json:"targetPerson"`
	MergedGrowthCount int    `json:"mergedGrowthCount"`
	MergedMilestones  int    `json:"mergedMilestones"`
	MergedPhotos      int    `json:"mergedPhotos"`
	MergedEntries     int    `json:"mergedEntries"`
	MergedResults     int    `json:"mergedResults"`
}

type ListPeopleResponse struct {
	People []Person `json:"people"`
	// Relations are the stored edges among People, so a client can offer
	// relationship shortcuts without a round trip per person.
	Relations []Relation    `json:"relations"`
	Families  []FamilyLabel `json:"families"`
}

type FamilyLabel struct {
	Id   int    `json:"id"`
	Name string `json:"name"`
}

func familyLabelsOf(tx *vbolt.Tx, people []Person) []FamilyLabel {
	labels := []FamilyLabel{}
	seen := map[int]bool{}
	for _, person := range people {
		if seen[person.FamilyId] {
			continue
		}
		seen[person.FamilyId] = true
		labels = append(labels, FamilyLabel{Id: person.FamilyId, Name: GetFamily(tx, person.FamilyId).Name})
	}
	return labels
}

type GetPersonResponse struct {
	Person     Person       `json:"person,omitempty"`
	GrowthData []GrowthData `json:"growthData"`
	Milestones []Milestone  `json:"milestones"`
	Photos     []Image      `json:"photos"`
	Interviews []Interview  `json:"interviews"`
}

type GetFamilyTimelineRequest struct {
	// From and To (YYYY-MM-DD, inclusive) window the growth data, milestones
	// and photos. Both empty returns the whole record.
	From           string `json:"from,omitempty"`
	To             string `json:"to,omitempty"`
	SkipMilestones bool   `json:"skipMilestones,omitempty"`
	SkipPhotos     bool   `json:"skipPhotos,omitempty"`
	// IncludeActivities adds the family's activity appearances in the window.
	IncludeActivities bool `json:"includeActivities,omitempty"`
	// IncludeUntaggedPhotos adds the photos in the window that have nobody
	// tagged, from every household the caller belongs to.
	IncludeUntaggedPhotos bool `json:"includeUntaggedPhotos,omitempty"`
}

type FamilyTimelineItem struct {
	Person     Person       `json:"person"`
	GrowthData []GrowthData `json:"growthData"`
	Milestones []Milestone  `json:"milestones"`
	Photos     []Image      `json:"photos"`
	Interviews []Interview  `json:"interviews"`
}

type GetFamilyTimelineResponse struct {
	People []FamilyTimelineItem `json:"people"`
	// Relations are the stored edges among People, the same set ListPeople
	// returns. The mobile client syncs through this one proc, so without them
	// it has no way to group a roster or suggest a co-parent short of a call
	// per person.
	Relations []Relation `json:"relations"`
	// Years holds every year with an entry, newest first, whatever the window.
	Years []int `json:"years"`
	// Appearances is empty unless IncludeActivities was set.
	Appearances []TimelineAppearance `json:"appearances"`
	// UntaggedPhotos is empty unless IncludeUntaggedPhotos was set.
	UntaggedPhotos []Image `json:"untaggedPhotos"`
}

type Person struct {
	Id       int        `json:"id"`
	FamilyId int        `json:"familyId"`
	Name     string     `json:"name"`
	Gender   GenderType `json:"gender"`
	// Birthday is set only when StatedBirth is a full date.
	Birthday    time.Time  `json:"birthday"`
	StatedBirth StatedDate `json:"statedBirth"`
	Died        bool       `json:"died"`
	// StatedDeath is unknown unless Died, and may be unknown then too.
	StatedDeath      StatedDate `json:"statedDeath"`
	Age              string     `json:"age"`
	ProfilePhotoId   int        `json:"profilePhotoId"`
	ProfileCropX     float64    `json:"profileCropX"`
	ProfileCropY     float64    `json:"profileCropY"`
	ProfileCropScale float64    `json:"profileCropScale"`
	FaceDescriptor   []float32  `json:"-"`
	IsPregnancy      bool       `json:"isPregnancy"`
	BirthTime        string     `json:"birthTime"`
	BirthPlace       string     `json:"birthPlace"`
	Relationship     string     `json:"relationship,omitempty"`
	// Extended is the signed-in user's view from ImmediatePeople, never stored
	// here. Only the roster and the person procs fill it in.
	Extended bool `json:"extended"`
}

func packFloat32Slice(data *[]float32, buf *vpack.Buffer) {
	if buf.Writing {
		b := make([]byte, len(*data)*4)
		for i, f := range *data {
			binary.LittleEndian.PutUint32(b[i*4:], math.Float32bits(f))
		}
		vpack.ByteSlice(&b, buf)
	} else {
		var b []byte
		vpack.ByteSlice(&b, buf)
		if len(b) > 0 && len(b)%4 == 0 {
			*data = make([]float32, len(b)/4)
			for i := range *data {
				(*data)[i] = math.Float32frombits(binary.LittleEndian.Uint32(b[i*4:]))
			}
		}
	}
}

func PackPerson(self *Person, buf *vpack.Buffer) {
	version := vpack.Version(8, buf)
	vpack.Int(&self.Id, buf)
	vpack.Int(&self.FamilyId, buf)
	vpack.String(&self.Name, buf)
	// Retired parent/child enum: read past it so existing records still decode.
	var legacyType int
	vpack.IntEnum(&legacyType, buf)
	vpack.IntEnum(&self.Gender, buf)
	vpack.Time(&self.Birthday, buf)
	if version >= 2 {
		vpack.Int(&self.ProfilePhotoId, buf)
	}
	if version >= 3 {
		vpack.Float64(&self.ProfileCropX, buf)
		vpack.Float64(&self.ProfileCropY, buf)
		vpack.Float64(&self.ProfileCropScale, buf)
	}
	if version >= 4 {
		packFloat32Slice(&self.FaceDescriptor, buf)
	}
	if version >= 5 {
		vpack.Bool(&self.IsPregnancy, buf)
	}
	if version >= 6 {
		vpack.String(&self.BirthTime, buf)
		vpack.String(&self.BirthPlace, buf)
	}
	if buf.Writing {
		self.StatedBirth = self.birth()
		self.StatedDeath = self.death()
	}
	if version >= 7 {
		PackStatedDate(&self.StatedBirth, buf)
	}
	if version >= 8 {
		vpack.Bool(&self.Died, buf)
		PackStatedDate(&self.StatedDeath, buf)
	}
	if !buf.Writing {
		self.StatedBirth = self.birth()
		self.StatedDeath = self.death()
	}
}

// birth is the stated birth date. Birthday decides a full one, so the two
// can't disagree.
func (p Person) birth() StatedDate {
	if p.StatedBirth.Kind == "" || p.StatedBirth.Kind == StatedDay {
		return statedDayOf(p.Birthday)
	}
	return p.StatedBirth
}

func (p *Person) setBirth(birth StatedDate) {
	p.StatedBirth = birth
	p.Birthday, _ = birth.Day()
}

// bornBefore orders people by the earliest day their birth date allows, with
// unknown last.
func bornBefore(a, b Person) bool {
	aFirst, _, aKnown := a.birth().Days()
	bFirst, _, bKnown := b.birth().Days()
	if !aKnown || !bKnown {
		return aKnown && !bKnown
	}
	return aFirst.Before(bFirst)
}

var PeopleBkt = vbolt.Bucket(&cfg.Info, "people", vpack.FInt, PackPerson)

var PersonIndex = vbolt.Index(&cfg.Info, "person_by_family", vpack.FInt, vpack.FInt)

func GetPersonById(tx *vbolt.Tx, personId int) (person Person) {
	vbolt.Read(tx, PeopleBkt, personId, &person)
	return
}

func GetFamilyPeople(tx *vbolt.Tx, familyId int) (people []Person) {
	for _, row := range GetFamilyRoster(tx, familyId) {
		var person Person
		if !vbolt.Read(tx, PeopleBkt, row.PersonId, &person) {
			continue
		}
		person.Age = personAge(person)
		people = append(people, person)
	}
	return
}

func GetFamilyOwnPeople(tx *vbolt.Tx, familyId int) (people []Person) {
	var personIds []int
	vbolt.ReadTermTargets(tx, PersonIndex, familyId, &personIds, vbolt.Window{})
	vbolt.ReadSlice(tx, PeopleBkt, personIds, &people)
	for i := range people {
		people[i].Age = personAge(people[i])
	}
	return
}

func GetVisiblePeople(tx *vbolt.Tx, user User) (people []Person) {
	seen := make(map[int]bool)
	immediate := ImmediatePeople(tx, user)
	for _, familyId := range familiesVisibleTo(tx, user) {
		for _, person := range GetFamilyPeople(tx, familyId) {
			if seen[person.Id] {
				continue
			}
			seen[person.Id] = true
			person.Extended = !immediate[person.Id]
			people = append(people, person)
		}
	}
	return
}

func AddPersonTx(tx *vbolt.Tx, req AddPersonRequest, familyId int) (Person, error) {
	birth, err := requestedBirth(req.StatedBirth, req.Birthdate, req.IsPregnancy)
	if err != nil {
		return Person{}, err
	}

	var person Person
	person.Id = vbolt.NextIntId(tx, PeopleBkt)
	person.FamilyId = familyId
	person.Name = req.Name
	person.Gender = GenderType(req.Gender)
	person.setBirth(birth)
	person.IsPregnancy = req.IsPregnancy
	if err := applyDeathDetails(&person, req.DeathDetails); err != nil {
		return Person{}, err
	}
	person.Age = personAge(person)
	person.ProfilePhotoId = 0
	applyBirthDetails(tx, &person, req.UserId, req.BirthDetails)

	vbolt.Write(tx, PeopleBkt, person.Id, &person)

	updatePersonIndex(tx, person)
	setPersonFamilyExtendedTx(tx, person.Id, familyId, req.Extended)

	return person, nil
}

func updatePersonIndex(tx *vbolt.Tx, person Person) {
	vbolt.SetTargetSingleTerm(tx, PersonIndex, person.Id, person.FamilyId)
	EnsurePersonFamilyTx(tx, person.Id, person.FamilyId)
}

func calculateAgeAt(birthdate, referenceDate time.Time) string {
	if referenceDate.Before(birthdate) {
		birthdateUTC := time.Date(birthdate.Year(), birthdate.Month(), birthdate.Day(), 0, 0, 0, 0, time.UTC)
		referenceDateUTC := time.Date(referenceDate.Year(), referenceDate.Month(), referenceDate.Day(), 0, 0, 0, 0, time.UTC)
		daysUntilDue := int(birthdateUTC.Sub(referenceDateUTC).Hours() / 24)
		weeksPregnant := 40 - int(math.Ceil(float64(daysUntilDue)/7.0))
		if weeksPregnant < 0 {
			weeksPregnant = 0
		}
		if weeksPregnant == 1 {
			return "1 week"
		}
		return fmt.Sprintf("%d weeks", weeksPregnant)
	}

	years := referenceDate.Year() - birthdate.Year()
	months := int(referenceDate.Month()) - int(birthdate.Month())
	days := referenceDate.Day() - birthdate.Day()

	if months < 0 || (months == 0 && days < 0) {
		years--
		months += 12
	}

	if days < 0 {
		months--
		if months < 0 {
			years--
			months += 12
		}
	}

	if years == 0 {
		totalMonths := months
		if totalMonths <= 0 {
			return "< 1 month"
		}
		if totalMonths == 1 {
			return "1 month"
		}
		return fmt.Sprintf("%d months", totalMonths)
	}

	if years == 1 {
		return "1 year"
	}
	return fmt.Sprintf("%d years", years)
}

func calculatePersonAgeAt(birthdate, referenceDate time.Time, isPregnancy bool) string {
	if isPregnancy {
		return calculateGestationalAgeAt(birthdate, referenceDate)
	}
	return calculateAgeAt(birthdate, referenceDate)
}

// personAge is the person's age today, and empty when their birth date is only
// a year or unknown. For someone who has died it is their age at death.
func personAge(person Person) string {
	if person.Died {
		return ageAtDeath(person)
	}
	now := time.Now()
	birth := person.birth()
	if _, full := birth.Day(); full {
		return calculatePersonAgeAt(person.Birthday, now, person.IsPregnancy)
	}
	if birth.Kind != StatedMonth {
		return ""
	}
	months, about, ok := birth.AgeAt(now)
	if !ok {
		return ""
	}
	first, _, _ := birth.Days()
	age := calculateAgeAt(first, now)
	if about && months > 0 {
		return "about " + age
	}
	return age
}

func calculateGestationalAgeAt(dueDate, referenceDate time.Time) string {
	dueDateUTC := time.Date(dueDate.Year(), dueDate.Month(), dueDate.Day(), 0, 0, 0, 0, time.UTC)
	referenceDateUTC := time.Date(referenceDate.Year(), referenceDate.Month(), referenceDate.Day(), 0, 0, 0, 0, time.UTC)
	daysUntilDue := int(dueDateUTC.Sub(referenceDateUTC).Hours() / 24)
	weeksPregnant := 40 - int(math.Ceil(float64(daysUntilDue)/7.0))
	if weeksPregnant < 0 {
		weeksPregnant = 0
	}
	if weeksPregnant == 1 {
		return "1 week"
	}
	return fmt.Sprintf("%d weeks", weeksPregnant)
}

func AddPerson(ctx *vbeam.Context, req AddPersonRequest) (resp GetPersonResponse, err error) {
	user, authErr := GetAuthUser(ctx)
	if authErr != nil {
		err = ErrAuthFailure
		return
	}

	req.Name = strings.TrimSpace(req.Name)
	if err = validateAddPersonRequest(req); err != nil {
		return
	}
	if err = validateBirthDetails(req.BirthDetails); err != nil {
		return
	}

	familyId, err := ResolveActingFamily(ctx.Tx, user, req.FamilyId, AccessContribute)
	if err != nil {
		return
	}

	req.UserId = user.Id
	vbeam.UseWriteTx(ctx)
	person, err := AddPersonTx(ctx.Tx, req, familyId)
	if err != nil {
		return
	}

	if req.Stated != StatedNone && req.AnchorId != 0 {
		anchorIds := append([]int{req.AnchorId}, req.AdditionalAnchorIds...)
		if relErr := applyStatedRelationTx(ctx.Tx, user, person.Id, req.Stated, anchorIds); relErr != nil {
			err = relErr
			return
		}
	}
	if len(req.ChildIds) > 0 {
		if relErr := applyStatedRelationTx(ctx.Tx, user, person.Id, StatedParent, req.ChildIds); relErr != nil {
			err = relErr
			return
		}
	}
	person.Relationship = RelationLabel(ctx.Tx, viewerPerson(ctx.Tx, user), person)
	person.Extended = !ImmediatePeople(ctx.Tx, user)[person.Id]

	vbolt.TxCommit(ctx.Tx)

	resp.Person = person
	resp.GrowthData = []GrowthData{}
	resp.Milestones = []Milestone{}
	resp.Photos = []Image{}
	return
}

func UpdatePerson(ctx *vbeam.Context, req UpdatePersonRequest) (resp GetPersonResponse, err error) {
	user, authErr := GetAuthUser(ctx)
	if authErr != nil {
		err = ErrAuthFailure
		return
	}

	req.Name = strings.TrimSpace(req.Name)
	if err = validatePersonFields(req.Name, req.Gender); err != nil {
		return
	}
	if err = validateBirthDetails(req.BirthDetails); err != nil {
		return
	}

	vbeam.UseWriteTx(ctx)

	person := GetPersonById(ctx.Tx, req.Id)
	if person.Id == 0 || !CanAccessFamily(ctx.Tx, user, person.FamilyId, AccessContribute) {
		err = errors.New("Person not found or not in your family")
		return
	}

	stated := req.StatedBirth
	if _, full := person.birth().Day(); stated == nil && !full {
		stated = &person.StatedBirth
	}
	birth, err := requestedBirth(stated, req.Birthdate, req.IsPregnancy)
	if err != nil {
		return
	}

	oldBirthday := person.Birthday
	person.Name = req.Name
	person.Gender = GenderType(req.Gender)
	person.setBirth(birth)
	person.IsPregnancy = req.IsPregnancy
	if err = applyDeathDetails(&person, req.DeathDetails); err != nil {
		return
	}
	if birthday, full := birth.Day(); full && !oldBirthday.IsZero() && !req.IsPregnancy {
		moveBirthRecords(ctx.Tx, person.Id, oldBirthday, birthday)
	}
	person.Age = personAge(person)
	applyBirthDetails(ctx.Tx, &person, user.Id, req.BirthDetails)

	vbolt.Write(ctx.Tx, PeopleBkt, person.Id, &person)
	ReresolveAnchoredRecords(ctx.Tx, person.Id)
	person.Relationship = RelationLabel(ctx.Tx, viewerPerson(ctx.Tx, user), person)
	person.Extended = !ImmediatePeople(ctx.Tx, user)[person.Id]

	resp.Person = person
	resp.GrowthData = GetPersonGrowthDataTx(ctx.Tx, req.Id)
	resp.Milestones = GetPersonMilestonesTx(ctx.Tx, req.Id)
	for i := range resp.Milestones {
		resp.Milestones[i].PhotoIds = GetMilestonePhotoIds(ctx.Tx, resp.Milestones[i].Id)
	}
	resp.Photos = GetPersonImages(ctx.Tx, req.Id)

	vbolt.TxCommit(ctx.Tx)
	return
}

func ListPeople(ctx *vbeam.Context, req Empty) (resp ListPeopleResponse, err error) {
	user, authErr := GetAuthUser(ctx)
	if authErr != nil {
		err = ErrAuthFailure
		return
	}

	resp.People = GetVisiblePeople(ctx.Tx, user)
	labelPeopleFor(ctx.Tx, user, resp.People)
	resp.Relations = relationsAmong(ctx.Tx, resp.People)
	resp.Families = familyLabelsOf(ctx.Tx, resp.People)
	return
}

func GetPerson(ctx *vbeam.Context, req GetPersonRequest) (resp GetPersonResponse, err error) {
	user, authErr := GetAuthUser(ctx)
	if authErr != nil {
		err = ErrAuthFailure
		return
	}

	resp.Person = GetPersonById(ctx.Tx, req.Id)

	if !CanAccessPerson(ctx.Tx, user, resp.Person, ScopePeople, AccessView) {
		resp.Person = Person{}
		err = errors.New("Person not found or not in your family")
		return
	}

	resp.Person.Age = personAge(resp.Person)
	resp.Person.Relationship = RelationLabel(ctx.Tx, viewerPerson(ctx.Tx, user), resp.Person)
	resp.Person.Extended = !ImmediatePeople(ctx.Tx, user)[resp.Person.Id]

	if CanAccessPerson(ctx.Tx, user, resp.Person, ScopeGrowth, AccessView) {
		resp.GrowthData = GetPersonGrowthDataTx(ctx.Tx, req.Id)
	}

	if CanAccessPerson(ctx.Tx, user, resp.Person, ScopeMilestones, AccessView) {
		resp.Milestones = GetPersonMilestonesTx(ctx.Tx, req.Id)
		for i := range resp.Milestones {
			resp.Milestones[i].PhotoIds = GetMilestonePhotoIds(ctx.Tx, resp.Milestones[i].Id)
			resp.Milestones[i].TagIds = GetMilestoneTagIds(ctx.Tx, resp.Milestones[i].Id)
		}
		resp.Interviews = interviewsOfAnswers(ctx.Tx, resp.Milestones)
	}

	if CanAccessPerson(ctx.Tx, user, resp.Person, ScopePhotos, AccessView) {
		resp.Photos = GetPersonImages(ctx.Tx, req.Id)
		for i := range resp.Photos {
			resp.Photos[i].TagIds = GetPhotoTagIds(ctx.Tx, resp.Photos[i].Id)
		}
	}

	return
}

func validatePersonFields(name string, gender int) error {
	if name == "" {
		return errors.New("Name is required")
	}
	if gender < 0 || gender > 2 {
		return errors.New("Invalid gender")
	}
	return nil
}

func validateAddPersonRequest(req AddPersonRequest) error {
	if err := validatePersonFields(req.Name, req.Gender); err != nil {
		return err
	}
	_, err := requestedBirth(req.StatedBirth, req.Birthdate, req.IsPregnancy)
	return err
}

// requestedBirth is the birth date a request states, falling back to the
// birthdate that older clients send.
func requestedBirth(stated *StatedDate, birthdate string, isPregnancy bool) (StatedDate, error) {
	if stated == nil {
		if birthdate == "" {
			return StatedDate{}, errors.New("Birthdate is required")
		}
		stated = &StatedDate{Kind: StatedDay, Value: birthdate}
		if _, err := time.Parse(dateOnlyLayout, birthdate); err != nil {
			return StatedDate{}, errors.New("Invalid birthdate format. Use YYYY-MM-DD")
		}
	}
	if err := stated.Validate(); err != nil {
		return StatedDate{}, err
	}
	if isPregnancy {
		if stated.Kind != StatedDay {
			return StatedDate{}, errors.New("An expected baby needs a due date")
		}
		return *stated, nil
	}
	// A family east of UTC can already be on tomorrow's UTC day.
	if stated.StartsAfter(time.Now().UTC().AddDate(0, 0, 1)) {
		return StatedDate{}, errors.New("That birthday is in the future. For an expected baby, tick \"Baby isn't born yet\".")
	}
	return *stated, nil
}

func SetProfilePhoto(ctx *vbeam.Context, req SetProfilePhotoRequest) (resp SetProfilePhotoResponse, err error) {
	user, authErr := GetAuthUser(ctx)
	if authErr != nil {
		err = ErrAuthFailure
		return
	}

	if req.PersonId <= 0 {
		err = errors.New("Invalid person ID")
		return
	}
	if req.PhotoId <= 0 {
		err = errors.New("Invalid photo ID")
		return
	}

	vbeam.UseWriteTx(ctx)

	person := GetPersonById(ctx.Tx, req.PersonId)
	if person.Id == 0 || !CanAccessFamily(ctx.Tx, user, person.FamilyId, AccessContribute) {
		err = errors.New("Person not found or access denied")
		return
	}

	photo := GetImageById(ctx.Tx, req.PhotoId)
	if photo.Id == 0 || !CanAccessFamily(ctx.Tx, user, photo.FamilyId, AccessView) {
		err = errors.New("Photo not found or access denied")
		return
	}
	if photo.IsVideo() {
		err = errors.New("A video cannot be a profile photo")
		return
	}

	photoPeople := GetPhotoPeople(ctx.Tx, req.PhotoId)
	personInPhoto := false
	for _, photoPerson := range photoPeople {
		if photoPerson.Id == req.PersonId {
			personInPhoto = true
			break
		}
	}

	if !personInPhoto {
		err = errors.New("Person is not associated with this photo")
		return
	}

	person.ProfilePhotoId = req.PhotoId
	if req.CropX == 0 && req.CropY == 0 {
		person.ProfileCropX = 50
		person.ProfileCropY = 50
	} else {
		person.ProfileCropX = req.CropX
		person.ProfileCropY = req.CropY
	}
	if req.CropScale == 0 {
		person.ProfileCropScale = 1.0
	} else {
		person.ProfileCropScale = req.CropScale
	}
	vbolt.Write(ctx.Tx, PeopleBkt, person.Id, &person)

	vbolt.TxCommit(ctx.Tx)

	TriggerPersonFaceUpdate(req.PersonId)

	person.Age = personAge(person)
	resp.Person = person
	return
}

func MergePeople(ctx *vbeam.Context, req MergePeopleRequest) (resp MergePeopleResponse, err error) {
	user, authErr := GetAuthUser(ctx)
	if authErr != nil {
		err = ErrAuthFailure
		return
	}

	if req.SourcePersonId <= 0 || req.TargetPersonId <= 0 {
		err = errors.New("Both source and target person IDs are required")
		return
	}

	if req.SourcePersonId == req.TargetPersonId {
		err = errors.New("Cannot merge a person with themselves")
		return
	}

	vbeam.UseWriteTx(ctx)

	sourcePerson := GetPersonById(ctx.Tx, req.SourcePersonId)
	if sourcePerson.Id == 0 || !CanAccessFamily(ctx.Tx, user, sourcePerson.FamilyId, AccessAdmin) {
		err = errors.New("Source person not found or not in your family")
		return
	}

	targetPerson := GetPersonById(ctx.Tx, req.TargetPersonId)
	if targetPerson.Id == 0 || !CanAccessFamily(ctx.Tx, user, targetPerson.FamilyId, AccessAdmin) {
		err = errors.New("Target person not found or not in your family")
		return
	}

	if sourcePerson.FamilyId != targetPerson.FamilyId {
		err = errors.New("Cannot merge people from different families")
		return
	}

	// Before anything moves: records dated by age are placed from the survivor.
	if sourceBirth := sourcePerson.birth(); targetPerson.birth().Kind == StatedUnknown && sourceBirth.Kind != StatedUnknown {
		dated := targetPerson
		dated.setBirth(sourceBirth)
		dated.IsPregnancy = sourcePerson.IsPregnancy
		if validateDeath(dated) == nil {
			targetPerson = dated
			vbolt.Write(ctx.Tx, PeopleBkt, targetPerson.Id, &targetPerson)
			ReresolveAnchoredRecords(ctx.Tx, targetPerson.Id)
		}
	}

	growthData := GetPersonGrowthDataTx(ctx.Tx, req.SourcePersonId)
	for _, gd := range growthData {
		gd.PersonId = req.TargetPersonId
		writeGrowthData(ctx.Tx, gd)
	}
	resp.MergedGrowthCount = len(growthData)

	milestones := GetPersonMilestonesTx(ctx.Tx, req.SourcePersonId)
	for _, milestone := range milestones {
		milestone.PersonId = req.TargetPersonId
		writeMilestone(ctx.Tx, &milestone)
	}
	movePersonInterviewsTx(ctx.Tx, req.SourcePersonId, req.TargetPersonId)
	ReanchorRecords(ctx.Tx, req.SourcePersonId, req.TargetPersonId)
	resp.MergedMilestones = len(milestones)

	photoPersons := GetPhotoPersonsByPerson(ctx.Tx, req.SourcePersonId)
	mergedPhotoCount := 0
	for _, photoPerson := range photoPersons {
		if movePhotoPerson(ctx.Tx, photoPerson, req.TargetPersonId) {
			mergedPhotoCount++
		}
	}
	resp.MergedPhotos = mergedPhotoCount

	moveFacesToPersonTx(ctx.Tx, req.SourcePersonId, req.TargetPersonId)
	filled := targetPerson.takeDeath(sourcePerson)
	if len(targetPerson.FaceDescriptor) != 128 && len(sourcePerson.FaceDescriptor) == 128 {
		targetPerson.FaceDescriptor = sourcePerson.FaceDescriptor
		filled = true
	}
	if targetPerson.BirthTime == "" && sourcePerson.BirthTime != "" {
		targetPerson.BirthTime = sourcePerson.BirthTime
		filled = true
	}
	if targetPerson.BirthPlace == "" && sourcePerson.BirthPlace != "" {
		targetPerson.BirthPlace = sourcePerson.BirthPlace
		filled = true
	}
	if filled {
		vbolt.Write(ctx.Tx, PeopleBkt, targetPerson.Id, &targetPerson)
	}

	for _, row := range GetPersonFamilies(ctx.Tx, req.SourcePersonId) {
		if _, found := FindPersonFamily(ctx.Tx, req.TargetPersonId, row.FamilyId); !found {
			EnsurePersonFamilyTx(ctx.Tx, req.TargetPersonId, row.FamilyId)
			setPersonFamilyExtendedTx(ctx.Tx, req.TargetPersonId, row.FamilyId, row.Extended)
		}
	}

	resp.MergedEntries, resp.MergedResults = movePersonActivitiesTx(ctx.Tx, req.SourcePersonId, req.TargetPersonId)
	repointUserPersonTx(ctx.Tx, req.SourcePersonId, req.TargetPersonId)
	movePersonBooksTx(ctx.Tx, req.SourcePersonId, req.TargetPersonId)
	repointClipPeopleTx(ctx.Tx, req.SourcePersonId, req.TargetPersonId)
	moveHighlightsToPersonTx(ctx.Tx, req.SourcePersonId, req.TargetPersonId)

	movePersonRelationsTx(ctx.Tx, req.SourcePersonId, req.TargetPersonId)
	deletePersonRostersTx(ctx.Tx, req.SourcePersonId)
	vbolt.Delete(ctx.Tx, PeopleBkt, req.SourcePersonId)
	vbolt.SetTargetSingleTerm(ctx.Tx, PersonIndex, req.SourcePersonId, -1)
	targetPerson.Extended = !ImmediatePeople(ctx.Tx, user)[targetPerson.Id]

	vbolt.TxCommit(ctx.Tx)
	for _, m := range milestones {
		QueueMilestoneEmbedding(m.Id)
	}

	resp.Success = true
	targetPerson.Age = personAge(targetPerson)
	resp.TargetPerson = targetPerson

	LogInfo("DATA", "People merged", map[string]any{
		"userId":           user.Id,
		"familyId":         user.FamilyId,
		"sourcePersonId":   req.SourcePersonId,
		"targetPersonId":   req.TargetPersonId,
		"mergedGrowth":     resp.MergedGrowthCount,
		"mergedMilestones": resp.MergedMilestones,
		"mergedPhotos":     resp.MergedPhotos,
		"mergedEntries":    resp.MergedEntries,
		"mergedResults":    resp.MergedResults,
	})

	return
}

// withOverlappingApprox adds the approximately dated photos the date index
// placed outside the window but whose span overlaps it.
func withOverlappingApprox(tx *vbolt.Tx, photoIds []int, approxIds []int, inWindow func(RecordTime) bool) []int {
	have := map[int]bool{}
	for _, id := range photoIds {
		have[id] = true
	}
	for _, id := range approxIds {
		if !have[id] && inWindow(GetImageById(tx, id).RecordTime) {
			have[id] = true
			photoIds = append(photoIds, id)
		}
	}
	return photoIds
}

func untaggedPhotos(tx *vbolt.Tx, user User, inWindow func(time.Time) bool, recordInWindow func(RecordTime) bool) []Image {
	photos := []Image{}
	for _, familyId := range familiesVisibleTo(tx, user) {
		var photoIds []int
		vbolt.IterateTerm(tx, ImageByFamilyDateIndex, familyId, func(photoId int, seconds int64) bool {
			if len(GetPhotoPersonsByPhoto(tx, photoId)) == 0 && inWindow(time.Unix(seconds, 0)) {
				photoIds = append(photoIds, photoId)
			}
			return true
		})
		var untaggedApprox []int
		for _, id := range approxPhotoIds(tx, ImageApproxByFamilyIndex, familyId) {
			if len(GetPhotoPersonsByPhoto(tx, id)) == 0 {
				untaggedApprox = append(untaggedApprox, id)
			}
		}
		photoIds = withOverlappingApprox(tx, photoIds, untaggedApprox, recordInWindow)
		for _, photoId := range photoIds {
			photo := GetImageById(tx, photoId)
			if photo.Id == 0 {
				continue
			}
			photo.TagIds = GetPhotoTagIds(tx, photo.Id)
			photos = append(photos, photo)
		}
	}
	return photos
}

const timelineMaxSpanYears = 20

func GetFamilyTimeline(ctx *vbeam.Context, req GetFamilyTimelineRequest) (resp GetFamilyTimelineResponse, err error) {
	user, authErr := GetAuthUser(ctx)
	if authErr != nil {
		err = ErrAuthFailure
		return
	}

	from, to, err := parsePhotoDateRange(req.From, req.To)
	if err != nil {
		return
	}

	years := make(map[int]bool)
	inWindow := func(date time.Time) bool {
		date = date.UTC()
		years[date.Year()] = true
		day := date.Format(dateOnlyLayout)
		return (from == "" || day >= from) && (to == "" || day <= to)
	}
	recordInWindow := func(rt RecordTime) bool {
		for _, year := range rt.Years(timelineMaxSpanYears) {
			years[year] = true
		}
		if from == "" && to == "" {
			return true
		}
		start, end := "0001-01-01", "9999-12-31"
		if from != "" {
			start = from
		}
		if to != "" {
			last, _, _, _ := parseCivil(to)
			end = last.addDays(1).String()
		}
		return rt.Overlaps(start, end)
	}

	people := GetVisiblePeople(ctx.Tx, user)
	labelPeopleFor(ctx.Tx, user, people)

	resp.People = make([]FamilyTimelineItem, 0, len(people))

	for _, person := range people {
		timelineItem := FamilyTimelineItem{Person: person}

		if !req.SkipMilestones && CanAccessPerson(ctx.Tx, user, person, ScopeMilestones, AccessView) {
			timelineItem.Milestones = []Milestone{}
			for _, milestone := range GetPersonMilestonesTx(ctx.Tx, person.Id) {
				if !recordInWindow(milestone.RecordTime) {
					continue
				}
				milestone.PhotoIds = GetMilestonePhotoIds(ctx.Tx, milestone.Id)
				milestone.TagIds = GetMilestoneTagIds(ctx.Tx, milestone.Id)
				timelineItem.Milestones = append(timelineItem.Milestones, milestone)
			}
			timelineItem.Interviews = interviewsOfAnswers(ctx.Tx, timelineItem.Milestones)
		}

		if !req.SkipPhotos && CanAccessPerson(ctx.Tx, user, person, ScopePhotos, AccessView) {
			// The date index answers both the years and the window without
			// reading a photo outside it.
			var photoIds []int
			vbolt.IterateTerm(ctx.Tx, ImageByPersonDateIndex, person.Id, func(photoId int, seconds int64) bool {
				if inWindow(time.Unix(seconds, 0)) {
					photoIds = append(photoIds, photoId)
				}
				return true
			})
			photoIds = withOverlappingApprox(ctx.Tx, photoIds, approxPhotoIds(ctx.Tx, ImageApproxByPersonIndex, person.Id), recordInWindow)
			timelineItem.Photos = make([]Image, 0, len(photoIds))
			for _, photoId := range photoIds {
				photo := GetImageById(ctx.Tx, photoId)
				if photo.Id == 0 {
					continue
				}
				photo.TagIds = GetPhotoTagIds(ctx.Tx, photo.Id)
				timelineItem.Photos = append(timelineItem.Photos, photo)
			}
		}

		if CanAccessPerson(ctx.Tx, user, person, ScopeGrowth, AccessView) {
			timelineItem.GrowthData = []GrowthData{}
			for _, growth := range GetPersonGrowthDataTx(ctx.Tx, person.Id) {
				if inWindow(growth.MeasurementDate) {
					timelineItem.GrowthData = append(timelineItem.GrowthData, growth)
				}
			}
		}

		resp.People = append(resp.People, timelineItem)
	}

	resp.Relations = relationsAmong(ctx.Tx, people)

	resp.Appearances = []TimelineAppearance{}
	if req.IncludeActivities {
		resp.Appearances = timelineAppearances(ctx.Tx, user, people, inWindow)
	}

	resp.UntaggedPhotos = []Image{}
	if req.IncludeUntaggedPhotos && !req.SkipPhotos {
		resp.UntaggedPhotos = untaggedPhotos(ctx.Tx, user, inWindow, recordInWindow)
	}

	resp.Years = make([]int, 0, len(years))
	for year := range years {
		resp.Years = append(resp.Years, year)
	}
	sort.Sort(sort.Reverse(sort.IntSlice(resp.Years)))

	return
}

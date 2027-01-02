package backend

import (
	"archive/zip"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"strings"
	"time"

	"go.hasen.dev/vbeam"
	"go.hasen.dev/vbolt"
)

// archiveFormatVersion is the newest version this site reads. Files from
// before versions existed carry none and are read as version 1. Version 2 is
// version 1 with a death in it: sites that only read version 1 would drop the
// death without saying so.
const archiveFormatVersion = 2

// writtenVersion is the oldest version that says everything in the records, so
// an archive without deaths still imports on older sites.
func (r archiveRecords) writtenVersion() int {
	for _, person := range r.People {
		if person.Died {
			return 2
		}
	}
	return 1
}

const maxArchiveRecordsBytes = 64 << 20

var errArchiveRecordsTooLarge = fmt.Errorf("Family Record data can be at most %s before compression.", formatBytes(maxArchiveRecordsBytes))

var errUnreadableArchive = errors.New("That file is not a valid Family Record export. Check that you picked the right file.")

// familyArchive is one archive in the current shape, whichever file it came
// from. media holds the files a zip carries; a Records file has none. staged
// holds the photos unpacked for this import, by their id in the archive.
// warnings are what reading it changed, for the import to report.
type familyArchive struct {
	archiveRecords
	media    map[string]*zip.File
	staged   map[int]stagedMedia
	warnings []string
}

// archiveLedger maps the archive's ids to the target family's. Each step of
// the pipeline fills its own map and reads the ones before it.
type archiveLedger struct {
	people     map[int]int
	tags       map[int]int
	tagByName  map[string]int
	moments    map[int]int
	photos     map[int]int
	interviews map[int]int
	activities map[int]int
	seasons    map[int]int
	entries    map[int]int
	events     map[int]int
	clips      map[int]int
}

func (l *archiveLedger) mapClip(archiveId, id int) {
	if archiveId != 0 {
		l.clips[archiveId] = id
	}
}

func newArchiveLedger() *archiveLedger {
	return &archiveLedger{
		people: map[int]int{}, tags: map[int]int{}, tagByName: map[string]int{},
		moments: map[int]int{}, photos: map[int]int{}, interviews: map[int]int{},
		activities: map[int]int{}, seasons: map[int]int{}, entries: map[int]int{}, events: map[int]int{},
		clips: map[int]int{},
	}
}

// archiveImported is the work left for after the import commits. A job keeps
// it on its record until the work is done, so the next start can finish it.
type archiveImported struct {
	MilestoneIds []int           `json:"milestoneIds,omitempty"`
	Photos       []importedPhoto `json:"photos,omitempty"`
	Videos       []importedVideo `json:"videos,omitempty"`
	ClipIds      []int           `json:"clipIds,omitempty"`
}

// importedPhoto and importedVideo are committed media whose staged files
// still have to be put in place before they are processed.
type importedPhoto struct {
	ImageId  int        `json:"imageId"`
	FamilyId int        `json:"familyId"`
	FilePath string     `json:"filePath"`
	MimeType string     `json:"mimeType"`
	File     stagedMove `json:"file"`
}

type importedVideo struct {
	ImageId int          `json:"imageId"`
	File    stagedUpload `json:"file"`
}

// Place all originals before queueing workers. A retry can safely resume
// placement, and workers only receive jobs once every original is in place.
func (done archiveImported) place() error {
	for _, photo := range done.Photos {
		if archiveImportsStopping.Load() {
			return errArchiveImportStopped
		}
		if err := photo.File.run(); err != nil {
			return fmt.Errorf("place photo %d: %w", photo.ImageId, err)
		}
	}
	for _, video := range done.Videos {
		if archiveImportsStopping.Load() {
			return errArchiveImportStopped
		}
		if err := video.File.run(); err != nil {
			return fmt.Errorf("place video %d: %w", video.ImageId, err)
		}
	}
	return nil
}

func (done archiveImported) queue() {
	for _, id := range done.MilestoneIds {
		QueueMilestoneEmbedding(id)
	}
	for _, photo := range done.Photos {
		EnqueueMedia(Image{Id: photo.ImageId})
	}
	for _, video := range done.Videos {
		EnqueueMedia(Image{Id: video.ImageId, MediaKind: MediaVideo})
	}
	for _, id := range done.ClipIds {
		queueClipThumb(id)
	}
}

func readArchiveRecordsFile(r io.Reader) (archive familyArchive, err error) {
	data, err := io.ReadAll(io.LimitReader(r, maxArchiveRecordsBytes+1))
	if err != nil {
		return archive, errUnreadableArchive
	}
	if len(data) > maxArchiveRecordsBytes {
		return archive, errArchiveRecordsTooLarge
	}
	return readArchiveRecords(data)
}

func readArchiveRecords(data []byte) (archive familyArchive, err error) {
	var header struct {
		FormatVersion int `json:"formatVersion"`
	}
	if json.Unmarshal(data, &header) != nil {
		return archive, errUnreadableArchive
	}
	switch {
	case header.FormatVersion <= archiveFormatVersion:
		archive.archiveRecords, err = readArchiveV1(data)
		if err == nil && header.FormatVersion == 0 {
			archive.warnings = markLegacyPregnancies(archive.People)
		}
	default:
		return archive, errors.New("That file was exported by a newer version of Family Record, so it can't be imported here yet.")
	}
	if err != nil {
		return archive, err
	}
	return archive, validateImportData(archive.archiveRecords)
}

// readArchiveV1 reads versions 1 and 2, whose people and measurements keep the
// capitalised Id, FamilyId and PersonId keys.
func readArchiveV1(data []byte) (records archiveRecords, err error) {
	if json.Unmarshal(data, &records) != nil {
		return records, errUnreadableArchive
	}
	records.FormatVersion = archiveFormatVersion
	return records, nil
}

// markLegacyPregnancies treats a future birthday in an unversioned file as a
// due date: those files don't carry the pregnancy flag, and only a pregnancy
// can have a birthday in the future.
func markLegacyPregnancies(people []ImportPerson) (warnings []string) {
	now := time.Now()
	for i := range people {
		if people[i].Birthday.After(now) && !people[i].IsPregnancy {
			people[i].IsPregnancy = true
			warnings = append(warnings, people[i].Name+"'s birthday is in the future, so they were imported as a pregnancy.")
		}
	}
	return
}

func readArchiveZip(zr *zip.Reader) (archive familyArchive, err error) {
	media := make(map[string]*zip.File, len(zr.File))
	var records *zip.File
	incomplete := false
	for _, zf := range zr.File {
		switch zf.Name {
		case "data.json":
			records = zf
		case incompleteArchiveEntry:
			incomplete = true
		default:
			media[zf.Name] = zf
		}
	}
	if records == nil {
		return archive, errors.New("That zip has no data.json, so it isn't a Family Record export.")
	}
	if records.UncompressedSize64 > maxArchiveRecordsBytes {
		return archive, errArchiveRecordsTooLarge
	}
	rc, err := records.Open()
	if err != nil {
		return archive, errUnreadableArchive
	}
	archive, err = readArchiveRecordsFile(rc)
	rc.Close()
	if err != nil {
		return archive, err
	}
	archive.media = media
	if incomplete {
		archive.warnings = append(archive.warnings, "This export is incomplete. Open "+incompleteArchiveEntry+" inside the ZIP for the list of missing originals.")
	}
	return archive, nil
}

// importFamilyArchive is the one import pipeline. It merges the archive into
// familyId inside tx and leaves committing, or rolling back a dry run, to the
// caller.
func importFamilyArchive(tx *vbolt.Tx, user User, familyId int, archive familyArchive, req ImportDataRequest) (resp ImportDataResponse, done archiveImported, err error) {
	resp.Warnings = append(resp.Warnings, archive.warnings...)
	resp.AvailableFamilyIds = getUniqueFamilyIds(archive.People)
	resp.AvailablePeople = archive.People
	people := filterPeople(archive.People, req.FilterFamilyIds, req.FilterPersonIds)
	matcher := newPersonMatcher(tx, familyId, archive.People)

	if req.PreviewOnly {
		for _, importPerson := range people {
			matches := matcher.potentialMatches(importPerson)
			if len(matches) == 0 {
				matches = []PersonMatch{{ImportPerson: importPerson, MatchType: "none"}}
			}
			resp.MatchedPeople = append(resp.MatchedPeople, matches...)
		}
		return
	}
	if len(people) == 0 {
		err = errors.New("No people match the specified filters")
		return
	}

	l := newArchiveLedger()
	importFamilySettings(tx, familyId, archive.Family)
	importedPeople, mergedPeople, peopleWarnings := importPeople(tx, people, matcher, familyId, l)
	resp.Warnings = append(resp.Warnings, peopleWarnings...)
	resp.report("people", ImportSection{
		Imported: importedPeople, Merged: mergedPeople, Skipped: len(people) - importedPeople - mergedPeople,
	})
	resp.PersonIdMapping = l.people
	resp.report("tags", importTags(tx, archive.Tags, familyId, l))

	heights, weights := filterMeasurements(archive.Heights, archive.Weights, l.people)
	counts, errs := importMeasurements(tx, heights, weights, l.people, familyId)
	resp.Errors = append(resp.Errors, errs...)
	resp.report("measurements", counts)
	counts, errs = importRelations(tx, archive.Relations, l.people)
	resp.Errors = append(resp.Errors, errs...)
	resp.report("relations", counts)

	if req.ImportMilestones {
		counts, errs, done.MilestoneIds = importMilestones(tx, filterMilestones(archive.Milestones, l.people), familyId, l)
		resp.Errors = append(resp.Errors, errs...)
		resp.report("milestones", counts)
	} else {
		mapExistingMoments(tx, archive.Milestones, l)
	}

	if archive.media != nil {
		var warnings []string
		counts, done.Photos, warnings = importPhotos(tx, familyId, user.Id, archive.Photos, l, archive.staged)
		resp.Warnings = append(resp.Warnings, warnings...)
		resp.report("photos", counts)
		setImportedProfilePhotos(tx, archive.People, l)
		counts, done.Videos, warnings = importVideos(tx, familyId, user.Id, archive.Videos, l, archive.staged, req.DryRun)
		resp.Warnings = append(resp.Warnings, warnings...)
		resp.report("videos", counts)
		counts, done.ClipIds, warnings = importClips(tx, user.Id, archive.Clips, l)
		resp.Warnings = append(resp.Warnings, warnings...)
		resp.report("clips", counts)
	} else {
		resp.report("photos", ImportSection{Skipped: missingPhotoFiles(archive, l)})
		resp.report("videos", ImportSection{Skipped: missingVideoFiles(archive, l)})
	}
	if photos, videos := missingPhotoFiles(archive, l), missingVideoFiles(archive, l); photos+videos > 0 {
		resp.Warnings = append(resp.Warnings, fmt.Sprintf(
			"%d photo(s) and %d video(s) were not imported because their files aren't in this file.",
			photos, videos))
	}

	importInterviewListSettings(tx, familyId, archive.InterviewCadence, archive.InterviewDismissed)
	if req.ImportMilestones {
		interviews := interviewImport{familyId: familyId, ledger: l}.run(tx, archive.InterviewQuestions, archive.Interviews, archive.Milestones)
		resp.report("interviews", interviews.counts)
		resp.Warnings = append(resp.Warnings, interviews.warnings...)
		done.MilestoneIds = append(done.MilestoneIds, interviews.answerIds...)
		linkMomentPhotos(tx, archive.Milestones, familyId, l)
	} else {
		mapExistingInterviews(tx, archive.Interviews, l)
	}
	importPlaces(tx, archive.Places, familyId)

	if req.ImportActivities && len(archive.Activities) > 0 {
		counts, warnings := importActivities(tx, archive.Activities, familyId, l)
		resp.Warnings = append(resp.Warnings, warnings...)
		resp.Sections = append(resp.Sections, counts.sections()...)
	}
	if archive.media != nil {
		counts, warnings := importHighlights(tx, archive.Highlights, familyId, l)
		resp.Warnings = append(resp.Warnings, warnings...)
		resp.report("highlights", counts)
	}

	books, warnings := importBooks(tx, archive.Books, bookImport{
		familyId: familyId, userId: user.Id, ledger: l,
	})
	resp.Warnings = append(resp.Warnings, warnings...)
	resp.report("books", books)
	return
}

// inScope leaves out media of only people the import filtered out.
func inScope(personIds []int, l *archiveLedger) bool {
	for _, id := range personIds {
		if _, ok := l.people[id]; ok {
			return true
		}
	}
	return len(personIds) == 0
}

func missingVideoFiles(archive familyArchive, l *archiveLedger) (missing int) {
	for _, video := range archive.Videos {
		if inScope(video.PersonIds, l) && archive.media[video.zipPath()] == nil {
			missing++
		}
	}
	return
}

func missingPhotoFiles(archive familyArchive, l *archiveLedger) (missing int) {
	for _, photo := range archive.Photos {
		if inScope(photo.PersonIds, l) && archive.media[photo.ZipPath] == nil {
			missing++
		}
	}
	return
}

func setImportedProfilePhotos(tx *vbolt.Tx, people []ImportPerson, l *archiveLedger) {
	for _, importPerson := range people {
		personId, ok := l.people[importPerson.Id]
		photoId, hasPhoto := l.photos[importPerson.ImageId]
		if !ok || !hasPhoto || importPerson.ImageId == 0 {
			continue
		}
		var person Person
		vbolt.Read(tx, PeopleBkt, personId, &person)
		if person.ProfilePhotoId != 0 {
			continue
		}
		person.ProfilePhotoId = photoId
		person.ProfileCropX, person.ProfileCropY, person.ProfileCropScale = 50, 50, 1.0
		if importPerson.ProfileCropScale > 0 {
			person.ProfileCropX = importPerson.ProfileCropX
			person.ProfileCropY = importPerson.ProfileCropY
			person.ProfileCropScale = importPerson.ProfileCropScale
		}
		vbolt.Write(tx, PeopleBkt, person.Id, &person)
	}
}

// ImportData imports a Records file.
func ImportData(ctx *vbeam.Context, req ImportDataRequest) (resp ImportDataResponse, err error) {
	user, authErr := GetAuthUser(ctx)
	if authErr != nil {
		err = ErrAuthFailure
		return
	}
	familyId, err := ResolveActingFamily(ctx.Tx, user, req.FamilyId, AccessContribute)
	if err != nil {
		return
	}
	archive, err := readArchiveRecords([]byte(req.JsonData))
	if err != nil {
		if err == errUnreadableArchive {
			LogWarn(LogCategoryAPI, "Import rejected unreadable JSON", map[string]interface{}{"userId": user.Id})
		}
		return
	}

	if !req.PreviewOnly {
		vbeam.UseWriteTx(ctx)
	}
	resp, done, err := importFamilyArchive(ctx.Tx, user, familyId, archive, req)
	if err != nil || req.PreviewOnly {
		return
	}
	if req.DryRun {
		vbolt.TxClose(ctx.Tx)
		return
	}
	vbolt.TxCommit(ctx.Tx)
	done.queue()
	return
}

func RegisterImportMethods(app *vbeam.Application) {
	vbeam.RegisterProc(app, ImportData)
	RegisterArchiveImportMethods(app)
}

type ImportDataRequest struct {
	JsonData         string `json:"jsonData"`
	FilterFamilyIds  []int  `json:"filterFamilyIds,omitempty"`
	FilterPersonIds  []int  `json:"filterPersonIds,omitempty"`
	PreviewOnly      bool   `json:"previewOnly,omitempty"`
	ImportMilestones bool   `json:"importMilestones,omitempty"`
	ImportActivities bool   `json:"importActivities,omitempty"`
	DryRun           bool   `json:"dryRun,omitempty"`
	FamilyId         int    `json:"familyId,omitempty"`
}

type ImportDataResponse struct {
	Sections           []ImportSection `json:"sections"`
	Errors             []string        `json:"errors,omitempty"`
	Warnings           []string        `json:"warnings,omitempty"`
	PersonIdMapping    map[int]int     `json:"personIdMapping,omitempty"`
	AvailableFamilyIds []int           `json:"availableFamilyIds,omitempty"`
	AvailablePeople    []ImportPerson  `json:"availablePeople,omitempty"`
	MatchedPeople      []PersonMatch   `json:"matchedPeople,omitempty"`
}

// ImportSection is what an import did with one section of the archive:
// rows it added, rows it matched to ones the family already has, and rows
// it could not use.
type ImportSection struct {
	Section  string `json:"section"`
	Imported int    `json:"imported"`
	Merged   int    `json:"merged"`
	Skipped  int    `json:"skipped"`

	PeopleDropped int `json:"peopleDropped,omitempty"`
	ClipsDropped  int `json:"clipsDropped,omitempty"`
}

func (r *ImportDataResponse) report(section string, counts ImportSection) {
	counts.Section = section
	r.Sections = append(r.Sections, counts)
}

func validateImportData(data archiveRecords) error {
	if len(data.People) == 0 {
		return errors.New("No people found in import data")
	}

	for i, person := range data.People {
		if err := validateImportPerson(person, i); err != nil {
			return err
		}
	}

	personIds := make(map[int]bool)
	for _, person := range data.People {
		personIds[person.Id] = true
	}

	for i, height := range data.Heights {
		if err := validateImportHeight(height, i, personIds); err != nil {
			return err
		}
	}

	for i, weight := range data.Weights {
		if err := validateImportWeight(weight, i, personIds); err != nil {
			return err
		}
	}

	for i, milestone := range data.Milestones {
		if err := validateImportMilestone(milestone, i, personIds); err != nil {
			return err
		}
	}

	for i, relation := range data.Relations {
		if err := validateImportRelation(relation, i, personIds); err != nil {
			return err
		}
	}

	return nil
}

func validateImportMilestone(milestone ExportMilestone, index int, validPersonIds map[int]bool) error {
	if !validPersonIds[milestone.PersonId] {
		return errors.New("Milestone at index " + formatIndex(index) + " references unknown person ID " + formatIndex(milestone.PersonId))
	}

	if strings.TrimSpace(milestone.Description) == "" {
		return errors.New("Milestone at index " + formatIndex(index) + " has empty description")
	}

	if milestone.RecordTime != nil {
		if err := validateRecordTime(*milestone.RecordTime, true); err != nil {
			return errors.New("Milestone at index " + formatIndex(index) + " has an invalid date: " + err.Error())
		}
		if milestone.RecordTime.Basis == BasisAge && !validPersonIds[milestone.RecordTime.AnchorPersonId] {
			return errors.New("Milestone at index " + formatIndex(index) + " is dated by the age of unknown person ID " + formatIndex(milestone.RecordTime.AnchorPersonId))
		}
		return nil
	}
	if milestone.MilestoneDate.Year() < 1900 || milestone.MilestoneDate.After(time.Now()) {
		return errors.New("Milestone at index " + formatIndex(index) + " has invalid date")
	}

	return nil
}

func formatIndex(index int) string {
	return fmt.Sprintf("%d", index)
}

package backend

import (
	"fmt"
	"slices"
	"strings"
	"time"

	"go.hasen.dev/vbolt"
)

type ExportClip struct {
	Id              int       `json:"id,omitempty"`
	SourceShortened bool      `json:"sourceShortened,omitempty"`
	VideoId         int       `json:"videoId"`
	StartMs         int       `json:"startMs"`
	EndMs           int       `json:"endMs"`
	PosterMs        int       `json:"posterMs"`
	Title           string    `json:"title"`
	PersonIds       []int     `json:"personIds,omitempty"`
	PosterFocus     *Focus    `json:"posterFocus,omitempty"`
	CreatedAt       time.Time `json:"createdAt,omitzero"`
	UpdatedAt       time.Time `json:"updatedAt,omitzero"`
}

func buildClipExport(tx *vbolt.Tx, videos []ExportVideo) []ExportClip {
	var result []ExportClip
	for _, video := range videos {
		for _, clip := range storedVideoClips(tx, video.Id) {
			result = append(result, ExportClip{
				Id: clip.Id, SourceShortened: clip.EndMs > video.DurationMs,
				VideoId: video.Id, StartMs: clip.StartMs, EndMs: clip.EndMs, PosterMs: clip.PosterMs,
				Title: clip.Title, PersonIds: clip.PersonIds, PosterFocus: clip.PosterFocus, CreatedAt: clip.CreatedAt, UpdatedAt: clip.UpdatedAt,
			})
		}
	}
	return result
}

// importClips adds the archive's clips to the videos the import brought in
// or matched. Missing videos and invalid bounds are skipped. Explicitly shortened
// sources retain their original saved bounds; reads still clamp playback.
// Matching consumes preexisting records so identical clips retain multiplicity. thumbIds are
// the new clips on videos that are already ready, which nothing else queues.
func importClips(tx *vbolt.Tx, userId int, clips []ExportClip, l *archiveLedger) (counts ImportSection, thumbIds []int, warnings []string) {
	existing := map[int]map[clipArchiveIdentity][]int{}
	for _, source := range clips {
		videoId, ok := l.photos[source.VideoId]
		video := GetImageById(tx, videoId)
		durationMs := video.DurationMs
		if source.SourceShortened {
			durationMs = max(durationMs, source.EndMs)
		}
		if !ok || !video.IsVideo() || clipBoundsError(durationMs, source.StartMs, source.EndMs, source.PosterMs) != nil {
			counts.Skipped++
			continue
		}
		if existing[videoId] == nil {
			existing[videoId] = map[clipArchiveIdentity][]int{}
			for _, saved := range storedVideoClips(tx, videoId) {
				identity := clipIdentity(saved.StartMs, saved.EndMs, saved.PosterMs, saved.Title, saved.CreatedAt, saved.UpdatedAt)
				existing[videoId][identity] = append(existing[videoId][identity], saved.Id)
			}
		}
		identity := clipIdentity(source.StartMs, source.EndMs, source.PosterMs, source.Title, source.CreatedAt, source.UpdatedAt)
		if matches := existing[videoId][identity]; len(matches) > 0 {
			existing[videoId][identity] = matches[1:]
			l.mapClip(source.Id, matches[0])
			counts.Merged++
			continue
		}
		title, err := cleanClipTitle(source.Title)
		if err != nil {
			title = string([]rune(strings.TrimSpace(source.Title))[:maxClipTitle])
		}
		personIds := []int{}
		for _, oldId := range source.PersonIds {
			id, ok := l.people[oldId]
			if !ok {
				counts.PeopleDropped++
			} else if !slices.Contains(personIds, id) {
				personIds = append(personIds, id)
			}
		}
		clip := VideoClip{
			Id: vbolt.NextIntId(tx, VideoClipBkt), FamilyId: video.FamilyId, SourceImageId: videoId,
			StartMs: source.StartMs, EndMs: source.EndMs, PosterMs: source.PosterMs, Title: title, PersonIds: personIds,
			PosterFocus: source.PosterFocus.clamped(), CreatedBy: userId, CreatedAt: orNow(source.CreatedAt), Revision: 1,
		}
		clip.UpdatedAt = clip.CreatedAt
		if !source.UpdatedAt.IsZero() {
			clip.UpdatedAt = source.UpdatedAt
		}
		writeVideoClipTx(tx, clip)
		l.mapClip(source.Id, clip.Id)
		counts.Imported++
		if video.Status == PhotoReady {
			thumbIds = append(thumbIds, clip.Id)
		}
	}
	if counts.Skipped > 0 {
		warnings = append(warnings, fmt.Sprintf("%d clip(s) were not imported because their video isn't in this file or no longer fits them.", counts.Skipped))
	}
	if counts.PeopleDropped > 0 {
		warnings = append(warnings, fmt.Sprintf("%d person tag(s) on clips were left off because the person isn't in this file.", counts.PeopleDropped))
	}
	return
}

// Compare instants as Unix nanoseconds: imported dates may use a different location.
type clipArchiveIdentity struct {
	startMs, endMs, posterMs int
	title                    string
	createdAt, updatedAt     int64
}

func clipIdentity(startMs, endMs, posterMs int, title string, createdAt, updatedAt time.Time) clipArchiveIdentity {
	return clipArchiveIdentity{startMs, endMs, posterMs, strings.TrimSpace(title), createdAt.UnixNano(), updatedAt.UnixNano()}
}

package backend

import (
	"fmt"
	"slices"
	"time"

	"go.hasen.dev/vbolt"
)

type ExportHighlights struct {
	EventId   int       `json:"eventId"`
	PersonId  int       `json:"personId,omitempty"`
	ClipIds   []int     `json:"clipIds"`
	UpdatedAt time.Time `json:"updatedAt,omitzero"`
}

func buildHighlightExport(tx *vbolt.Tx, familyId int) []ExportHighlights {
	var result []ExportHighlights
	for _, set := range readByTerm(tx, HighlightSetByFamilyIndex, HighlightSetBkt, familyId) {
		if len(set.ClipIds) == 0 {
			continue
		}
		result = append(result, ExportHighlights{
			EventId: set.EventId, PersonId: set.PersonId, ClipIds: set.ClipIds, UpdatedAt: set.UpdatedAt,
		})
	}
	return result
}

// importHighlights restores the archive's highlights onto the events,
// people and clips the import brought in or matched, under the same rules as
// SetHighlights. A set the family already has keeps its clips and gains the
// archive's missing ones; an emptied one is refilled under its next revision.
func importHighlights(tx *vbolt.Tx, sets []ExportHighlights, familyId int, l *archiveLedger) (counts ImportSection, warnings []string) {
	stages := map[int]eventStage{}
	for _, source := range sets {
		eventId, eventOk := l.events[source.EventId]
		personId, personOk := l.people[source.PersonId]
		if source.PersonId == 0 {
			personId, personOk = 0, true
		}
		event := GetEventById(tx, eventId)
		if !eventOk || !personOk || event.FamilyId != familyId {
			counts.Skipped++
			continue
		}
		stage, ok := stages[eventId]
		if !ok {
			stage = readEventStage(tx, event)
			stages[eventId] = stage
		}
		if personId != 0 && !stage.inCast(personId) {
			counts.Skipped++
			continue
		}
		var clipIds []int
		for _, archiveId := range source.ClipIds {
			id, ok := l.clips[archiveId]
			if _, onStage := stage.byId[id]; !ok || !onStage {
				counts.ClipsDropped++
			} else if !slices.Contains(clipIds, id) {
				clipIds = append(clipIds, id)
			}
		}
		if len(clipIds) == 0 {
			counts.Skipped++
			continue
		}
		set := getHighlightSet(tx, eventId, personId)
		if set.Id != 0 && len(set.ClipIds) == 0 {
			set.ClipIds = clipIds
			set.Revision++
			set.UpdatedAt = orNow(source.UpdatedAt)
			writeHighlightSetTx(tx, set)
			counts.Imported++
			continue
		}
		if set.Id != 0 {
			merged := set.ClipIds
			for _, id := range clipIds {
				if !slices.Contains(merged, id) {
					merged = append(merged, id)
				}
			}
			if len(merged) > len(set.ClipIds) {
				set.ClipIds = merged
				set.Revision++
				set.UpdatedAt = time.Now()
				writeHighlightSetTx(tx, set)
			}
			counts.Merged++
			continue
		}
		writeHighlightSetTx(tx, HighlightSet{
			Id: vbolt.NextIntId(tx, HighlightSetBkt), FamilyId: familyId, EventId: eventId, PersonId: personId,
			ClipIds: clipIds, Revision: 1, UpdatedAt: orNow(source.UpdatedAt),
		})
		counts.Imported++
	}
	if counts.Skipped > 0 {
		warnings = append(warnings, fmt.Sprintf("%d set(s) of highlights were not imported because their event, person or clips aren't in this file.", counts.Skipped))
	}
	if counts.ClipsDropped > 0 {
		warnings = append(warnings, fmt.Sprintf("%d clip(s) were left out of highlights because the clip isn't in this file.", counts.ClipsDropped))
	}
	return
}

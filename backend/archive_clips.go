package backend

import (
	"fmt"
	"strings"
	"time"

	"go.hasen.dev/vbolt"
)

type ExportClip struct {
	VideoId   int       `json:"videoId"`
	StartMs   int       `json:"startMs"`
	EndMs     int       `json:"endMs"`
	PosterMs  int       `json:"posterMs"`
	Title     string    `json:"title"`
	CreatedAt time.Time `json:"createdAt,omitzero"`
	UpdatedAt time.Time `json:"updatedAt,omitzero"`
}

func buildClipExport(tx *vbolt.Tx, videos []ExportVideo) []ExportClip {
	var result []ExportClip
	for _, video := range videos {
		for _, clip := range GetVideoClips(tx, video.Id) {
			result = append(result, ExportClip{
				VideoId: video.Id, StartMs: clip.StartMs, EndMs: clip.EndMs, PosterMs: clip.PosterMs,
				Title: clip.Title, CreatedAt: clip.CreatedAt, UpdatedAt: clip.UpdatedAt,
			})
		}
	}
	return result
}

// importClips adds the archive's clips to the videos the import brought in
// or matched. A clip whose video didn't come in, or that doesn't fit it, is
// skipped; one the video already has, by its bounds, is merged. thumbIds are
// the new clips on videos that are already ready, which nothing else queues.
func importClips(tx *vbolt.Tx, userId int, clips []ExportClip, l *archiveLedger) (counts ImportSection, thumbIds []int, warnings []string) {
	for _, source := range clips {
		videoId, ok := l.photos[source.VideoId]
		video := GetImageById(tx, videoId)
		if !ok || !video.IsVideo() || clipBoundsError(video.DurationMs, source.StartMs, source.EndMs, source.PosterMs) != nil {
			counts.Skipped++
			continue
		}
		if hasClip(tx, videoId, source.StartMs, source.EndMs) {
			counts.Merged++
			continue
		}
		title, err := cleanClipTitle(source.Title)
		if err != nil {
			title = string([]rune(strings.TrimSpace(source.Title))[:maxClipTitle])
		}
		clip := VideoClip{
			Id: vbolt.NextIntId(tx, VideoClipBkt), FamilyId: video.FamilyId, SourceImageId: videoId,
			StartMs: source.StartMs, EndMs: source.EndMs, PosterMs: source.PosterMs, Title: title,
			CreatedBy: userId, CreatedAt: orNow(source.CreatedAt), Revision: 1,
		}
		clip.UpdatedAt = clip.CreatedAt
		if !source.UpdatedAt.IsZero() {
			clip.UpdatedAt = source.UpdatedAt
		}
		writeVideoClipTx(tx, clip)
		counts.Imported++
		if video.Status == PhotoReady {
			thumbIds = append(thumbIds, clip.Id)
		}
	}
	if counts.Skipped > 0 {
		warnings = append(warnings, fmt.Sprintf("%d clip(s) were not imported because their video isn't in this file or no longer fits them.", counts.Skipped))
	}
	return
}

func hasClip(tx *vbolt.Tx, videoId, startMs, endMs int) bool {
	for _, clip := range GetVideoClips(tx, videoId) {
		if clip.StartMs == startMs && clip.EndMs == endMs {
			return true
		}
	}
	return false
}

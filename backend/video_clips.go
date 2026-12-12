package backend

import (
	"errors"
	"family/cfg"
	"sort"
	"strings"
	"time"

	"go.hasen.dev/vbeam"
	"go.hasen.dev/vbolt"
	"go.hasen.dev/vpack"
)

func RegisterVideoClipMethods(app *vbeam.Application) {
	vbeam.RegisterProc(app, ListVideoClips)
	vbeam.RegisterProc(app, CreateVideoClip)
}

const (
	minClipMs    = 500
	maxClipTitle = 120
)

var ErrClipNotFound = errors.New("Clip not found or access denied")
var ErrClipVideoNotReady = errors.New("Clips can only be made once the video is ready to play")

// VideoClip is a named stretch of one video: StartMs inclusive, EndMs
// exclusive, both from the start of the source video.
type VideoClip struct {
	Id            int       `json:"id"`
	FamilyId      int       `json:"familyId"`
	SourceImageId int       `json:"sourceImageId"`
	StartMs       int       `json:"startMs"`
	EndMs         int       `json:"endMs"`
	PosterMs      int       `json:"posterMs"`
	Title         string    `json:"title"`
	CreatedBy     int       `json:"createdBy"`
	CreatedAt     time.Time `json:"createdAt"`
	UpdatedAt     time.Time `json:"updatedAt"`
	Revision      int       `json:"revision"`
	ThumbKey      string    `json:"-"`
	ThumbMs       int       `json:"-"`
	ThumbUrl      string    `json:"thumbUrl"`
}

func PackVideoClip(self *VideoClip, buf *vpack.Buffer) {
	version := vpack.Version(2, buf)
	vpack.Int(&self.Id, buf)
	vpack.Int(&self.FamilyId, buf)
	vpack.Int(&self.SourceImageId, buf)
	vpack.Int(&self.StartMs, buf)
	vpack.Int(&self.EndMs, buf)
	vpack.Int(&self.PosterMs, buf)
	vpack.String(&self.Title, buf)
	vpack.Int(&self.CreatedBy, buf)
	vpack.Time(&self.CreatedAt, buf)
	vpack.Time(&self.UpdatedAt, buf)
	vpack.Int(&self.Revision, buf)
	if version >= 2 {
		vpack.String(&self.ThumbKey, buf)
		vpack.Int(&self.ThumbMs, buf)
	}
}

var VideoClipBkt = vbolt.Bucket(&cfg.Info, "video_clips", vpack.FInt, PackVideoClip)
var VideoClipBySourceIndex = vbolt.Index(&cfg.Info, "video_clips_by_source", vpack.FInt, vpack.FInt)

func GetVideoClips(tx *vbolt.Tx, videoId int) []VideoClip {
	var ids []int
	vbolt.ReadTermTargets(tx, VideoClipBySourceIndex, videoId, &ids, vbolt.Window{})
	clips := []VideoClip{}
	if len(ids) > 0 {
		vbolt.ReadSlice(tx, VideoClipBkt, ids, &clips)
	}
	for i := range clips {
		clips[i] = withThumbUrl(clips[i])
	}
	sort.Slice(clips, func(i, j int) bool {
		if clips[i].StartMs != clips[j].StartMs {
			return clips[i].StartMs < clips[j].StartMs
		}
		return clips[i].Id < clips[j].Id
	})
	return clips
}

func writeVideoClipTx(tx *vbolt.Tx, clip VideoClip) {
	vbolt.Write(tx, VideoClipBkt, clip.Id, &clip)
	vbolt.SetTargetSingleTerm(tx, VideoClipBySourceIndex, clip.Id, clip.SourceImageId)
}

func clipSourceFor(tx *vbolt.Tx, user User, videoId int, need AccessLevel) (Image, error) {
	video := GetImageById(tx, videoId)
	if video.Id == 0 || !video.IsVideo() || !CanAccessPhoto(tx, user, video, need) {
		return Image{}, ErrClipNotFound
	}
	return video, nil
}

func checkClipBounds(video Image, startMs, endMs, posterMs int) error {
	if video.Status != PhotoReady || video.PlaybackKey == "" {
		return ErrClipVideoNotReady
	}
	return clipBoundsError(video.DurationMs, startMs, endMs, posterMs)
}

func clipBoundsError(durationMs, startMs, endMs, posterMs int) error {
	if startMs < 0 || endMs > durationMs {
		return errors.New("A clip has to fit inside its video")
	}
	if endMs-startMs < minClipMs {
		return errors.New("A clip has to be at least half a second long")
	}
	if posterMs < startMs || posterMs >= endMs {
		return errors.New("The poster frame has to come from inside the clip")
	}
	return nil
}

func cleanClipTitle(title string) (string, error) {
	title = strings.TrimSpace(title)
	if len([]rune(title)) > maxClipTitle {
		return "", errors.New("That clip title is too long")
	}
	return title, nil
}

type ListVideoClipsRequest struct {
	VideoId int `json:"videoId"`
}

type ListVideoClipsResponse struct {
	Clips []VideoClip `json:"clips"`
}

func ListVideoClips(ctx *vbeam.Context, req ListVideoClipsRequest) (resp ListVideoClipsResponse, err error) {
	user, authErr := GetAuthUser(ctx)
	if authErr != nil {
		err = ErrAuthFailure
		return
	}
	video, err := clipSourceFor(ctx.Tx, user, req.VideoId, AccessView)
	if err != nil {
		return
	}
	resp.Clips = GetVideoClips(ctx.Tx, video.Id)
	return
}

type CreateVideoClipRequest struct {
	VideoId  int    `json:"videoId"`
	StartMs  int    `json:"startMs"`
	EndMs    int    `json:"endMs"`
	PosterMs int    `json:"posterMs"`
	Title    string `json:"title"`
}

type VideoClipResponse struct {
	Clip VideoClip `json:"clip"`
}

func CreateVideoClip(ctx *vbeam.Context, req CreateVideoClipRequest) (resp VideoClipResponse, err error) {
	user, authErr := GetAuthUser(ctx)
	if authErr != nil {
		err = ErrAuthFailure
		return
	}
	title, err := cleanClipTitle(req.Title)
	if err != nil {
		return
	}

	vbeam.UseWriteTx(ctx)
	video, err := clipSourceFor(ctx.Tx, user, req.VideoId, AccessContribute)
	if err != nil {
		return
	}
	if err = checkClipBounds(video, req.StartMs, req.EndMs, req.PosterMs); err != nil {
		return
	}
	now := time.Now()
	clip := VideoClip{
		Id:            vbolt.NextIntId(ctx.Tx, VideoClipBkt),
		FamilyId:      video.FamilyId,
		SourceImageId: video.Id,
		StartMs:       req.StartMs,
		EndMs:         req.EndMs,
		PosterMs:      req.PosterMs,
		Title:         title,
		CreatedBy:     user.Id,
		CreatedAt:     now,
		UpdatedAt:     now,
		Revision:      1,
	}
	writeVideoClipTx(ctx.Tx, clip)
	resp.Clip = clip
	vbolt.TxCommit(ctx.Tx)
	queueClipThumb(clip.Id)
	return
}

package backend

import (
	"errors"
	"family/cfg"
	"slices"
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
	vbeam.RegisterProc(app, UpdateVideoClip)
	vbeam.RegisterProc(app, DeleteVideoClip)
}

const (
	minClipMs    = 500
	maxClipTitle = 120
)

var ErrClipNotFound = errors.New("Clip not found or access denied")
var ErrClipChanged = errors.New("Someone else changed this clip after you opened it. Reload to see their changes.")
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
	PersonIds     []int     `json:"personIds"`
	PosterFocus   *Focus    `json:"posterFocus"`

	People        []ClipPerson `json:"people"`
	CreatedByName string       `json:"createdByName"`
	ThumbUrl      string       `json:"thumbUrl"`
	Unplayable    bool         `json:"unplayable"`
}

type ClipPerson struct {
	Id   int    `json:"id"`
	Name string `json:"name"`
}

func PackVideoClip(self *VideoClip, buf *vpack.Buffer) {
	version := vpack.Version(4, buf)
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
	if version >= 3 {
		vpack.Slice(&self.PersonIds, vpack.Int, buf)
	}
	if version >= 4 {
		packOptionalFocus(&self.PosterFocus, buf)
	}
}

var VideoClipBkt = vbolt.Bucket(&cfg.Info, "video_clips", vpack.FInt, PackVideoClip)
var VideoClipBySourceIndex = vbolt.Index(&cfg.Info, "video_clips_by_source", vpack.FInt, vpack.FInt)
var VideoClipByPersonIndex = vbolt.Index(&cfg.Info, "video_clips_by_person", vpack.FInt, vpack.FInt)

func GetVideoClips(tx *vbolt.Tx, videoId int) []VideoClip {
	clips := storedVideoClips(tx, videoId)
	durationMs := GetImageById(tx, videoId).DurationMs
	for i := range clips {
		clips[i] = fitClipToVideo(withClipPeople(tx, withThumbUrl(clips[i])), durationMs)
	}
	sort.Slice(clips, func(i, j int) bool {
		if clips[i].StartMs != clips[j].StartMs {
			return clips[i].StartMs < clips[j].StartMs
		}
		return clips[i].Id < clips[j].Id
	})
	return clips
}

// storedVideoClips returns source-of-truth bounds, before read-time trimming.
func storedVideoClips(tx *vbolt.Tx, videoId int) []VideoClip {
	var ids []int
	vbolt.ReadTermTargets(tx, VideoClipBySourceIndex, videoId, &ids, vbolt.Window{})
	clips := []VideoClip{}
	if len(ids) > 0 {
		vbolt.ReadSlice(tx, VideoClipBkt, ids, &clips)
	}
	return clips
}

func fitClipToVideo(clip VideoClip, durationMs int) VideoClip {
	if clip.EndMs <= durationMs {
		return clip
	}
	clip.EndMs = durationMs
	clip.StartMs = min(clip.StartMs, durationMs)
	clip.Unplayable = clip.EndMs-clip.StartMs < minClipMs
	if clip.PosterMs < clip.StartMs || clip.PosterMs >= clip.EndMs {
		clip.PosterMs = clip.StartMs + (clip.EndMs-clip.StartMs)/2
	}
	return clip
}

func countVideoClips(tx *vbolt.Tx, image Image) (count int) {
	if image.IsVideo() {
		vbolt.ReadTermCount(tx, VideoClipBySourceIndex, &image.Id, &count)
	}
	return
}

func writeVideoClipTx(tx *vbolt.Tx, clip VideoClip) {
	vbolt.Write(tx, VideoClipBkt, clip.Id, &clip)
	vbolt.SetTargetSingleTerm(tx, VideoClipBySourceIndex, clip.Id, clip.SourceImageId)
	vbolt.SetTargetTermsPlain(tx, VideoClipByPersonIndex, clip.Id, clip.PersonIds)
}

func withClipPeople(tx *vbolt.Tx, clip VideoClip) VideoClip {
	if clip.PersonIds == nil {
		clip.PersonIds = []int{}
	}
	clip.People = make([]ClipPerson, 0, len(clip.PersonIds))
	for _, id := range clip.PersonIds {
		clip.People = append(clip.People, ClipPerson{Id: id, Name: GetPersonById(tx, id).Name})
	}
	return clip
}

func clipPersonIds(tx *vbolt.Tx, familyId int, personIds []int) ([]int, error) {
	seen := map[int]bool{}
	ids := []int{}
	for _, id := range personIds {
		if seen[id] {
			continue
		}
		seen[id] = true
		if _, found := FindPersonFamily(tx, id, familyId); !found || GetPersonById(tx, id).Id == 0 {
			return nil, ErrPersonNotFound
		}
		ids = append(ids, id)
	}
	return ids, nil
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

type ClipPersonChoice struct {
	Id       int    `json:"id"`
	Name     string `json:"name"`
	InCast   bool   `json:"inCast"`
	Extended bool   `json:"extended"`
}

type ListVideoClipsResponse struct {
	Clips  []VideoClip        `json:"clips"`
	People []ClipPersonChoice `json:"people"`
}

func performanceCastIds(tx *vbolt.Tx, photoId int) map[int]bool {
	var joinIds []int
	vbolt.ReadTermTargets(tx, AppearancePhotoByPhotoIndex, photoId, &joinIds, vbolt.Window{})
	cast := map[int]bool{}
	for _, joinId := range joinIds {
		var join AppearancePhoto
		var appearance Appearance
		if vbolt.Read(tx, AppearancePhotoBkt, joinId, &join) && vbolt.Read(tx, AppearanceBkt, join.AppearanceId, &appearance) {
			for _, id := range GetEntryPersonIds(tx, appearance.EntryId) {
				cast[id] = true
			}
		}
	}
	return cast
}

func clipPersonChoices(tx *vbolt.Tx, user User, video Image) []ClipPersonChoice {
	cast := performanceCastIds(tx, video.Id)
	immediate := ImmediatePeople(tx, user)
	choices := []ClipPersonChoice{}
	for _, person := range GetFamilyPeople(tx, video.FamilyId) {
		choices = append(choices, ClipPersonChoice{
			Id: person.Id, Name: person.Name, InCast: cast[person.Id], Extended: !immediate[person.Id],
		})
	}
	sort.SliceStable(choices, func(i, j int) bool {
		if choices[i].InCast != choices[j].InCast {
			return choices[i].InCast
		}
		if choices[i].Name != choices[j].Name {
			return choices[i].Name < choices[j].Name
		}
		return choices[i].Id < choices[j].Id
	})
	return choices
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
	resp.People = clipPersonChoices(ctx.Tx, user, video)
	names := map[int]string{}
	for i := range resp.Clips {
		id := resp.Clips[i].CreatedBy
		if _, ok := names[id]; !ok {
			names[id] = GetUser(ctx.Tx, id).Name
		}
		resp.Clips[i].CreatedByName = names[id]
	}
	return
}

type CreateVideoClipRequest struct {
	VideoId     int    `json:"videoId"`
	StartMs     int    `json:"startMs"`
	EndMs       int    `json:"endMs"`
	PosterMs    int    `json:"posterMs"`
	Title       string `json:"title"`
	PersonIds   []int  `json:"personIds"`
	PosterFocus *Focus `json:"posterFocus,omitempty"`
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
	personIds, err := clipPersonIds(ctx.Tx, video.FamilyId, req.PersonIds)
	if err != nil {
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
		PersonIds:     personIds,
		PosterFocus:   req.PosterFocus.clamped(),
		CreatedBy:     user.Id,
		CreatedAt:     now,
		UpdatedAt:     now,
		Revision:      1,
	}
	writeVideoClipTx(ctx.Tx, clip)
	clip.CreatedByName = GetUser(ctx.Tx, clip.CreatedBy).Name
	resp.Clip = withClipPeople(ctx.Tx, clip)
	vbolt.TxCommit(ctx.Tx)
	queueClipThumb(clip.Id)
	return
}

func clipFor(tx *vbolt.Tx, user User, clipId int, need AccessLevel) (clip VideoClip, video Image, err error) {
	vbolt.Read(tx, VideoClipBkt, clipId, &clip)
	if clip.Id == 0 {
		err = ErrClipNotFound
		return
	}
	video, err = clipSourceFor(tx, user, clip.SourceImageId, need)
	return
}

type UpdateVideoClipRequest struct {
	Id          int    `json:"id"`
	Revision    int    `json:"revision"`
	StartMs     int    `json:"startMs"`
	EndMs       int    `json:"endMs"`
	PosterMs    int    `json:"posterMs"`
	Title       string `json:"title"`
	PersonIds   []int  `json:"personIds"`
	PosterFocus *Focus `json:"posterFocus,omitempty"`
}

func UpdateVideoClip(ctx *vbeam.Context, req UpdateVideoClipRequest) (resp VideoClipResponse, err error) {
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
	clip, video, err := clipFor(ctx.Tx, user, req.Id, AccessContribute)
	if err != nil {
		return
	}
	if req.Revision != clip.Revision {
		err = ErrClipChanged
		return
	}
	if err = checkClipBounds(video, req.StartMs, req.EndMs, req.PosterMs); err != nil {
		return
	}
	personIds := clip.PersonIds
	if req.PersonIds != nil {
		if personIds, err = clipPersonIds(ctx.Tx, video.FamilyId, req.PersonIds); err != nil {
			return
		}
	}
	posterMoved := clip.PosterMs != req.PosterMs
	clip.StartMs = req.StartMs
	clip.EndMs = req.EndMs
	clip.PosterMs = req.PosterMs
	clip.Title = title
	clip.PersonIds = personIds
	if req.PosterFocus != nil {
		clip.PosterFocus = req.PosterFocus.clamped()
	}
	clip.Revision++
	clip.UpdatedAt = time.Now()
	writeVideoClipTx(ctx.Tx, clip)
	clip.CreatedByName = GetUser(ctx.Tx, clip.CreatedBy).Name
	resp.Clip = withClipPeople(ctx.Tx, withThumbUrl(clip))
	vbolt.TxCommit(ctx.Tx)
	if posterMoved {
		queueClipThumb(clip.Id)
	}
	return
}

func deleteVideoClipTx(tx *vbolt.Tx, clipId int) {
	removeClipFromHighlightsTx(tx, clipId)
	vbolt.Delete(tx, VideoClipBkt, clipId)
	vbolt.SetTargetSingleTerm(tx, VideoClipBySourceIndex, clipId, -1)
	vbolt.SetTargetTermsPlain(tx, VideoClipByPersonIndex, clipId, nil)
}

func deleteVideoClipsTx(tx *vbolt.Tx, videoId int) {
	for _, clip := range GetVideoClips(tx, videoId) {
		removeClipThumbTx(tx, clip)
		deleteVideoClipTx(tx, clip.Id)
	}
}

type DeleteVideoClipRequest struct {
	Id       int `json:"id"`
	Revision int `json:"revision"`
}

type DeleteVideoClipResponse struct{}

func DeleteVideoClip(ctx *vbeam.Context, req DeleteVideoClipRequest) (resp DeleteVideoClipResponse, err error) {
	user, authErr := GetAuthUser(ctx)
	if authErr != nil {
		err = ErrAuthFailure
		return
	}
	vbeam.UseWriteTx(ctx)
	clip, _, err := clipFor(ctx.Tx, user, req.Id, AccessContribute)
	if err != nil {
		return
	}
	if req.Revision != clip.Revision {
		err = ErrClipChanged
		return
	}
	removeClipThumbTx(ctx.Tx, clip)
	deleteVideoClipTx(ctx.Tx, clip.Id)
	vbolt.TxCommit(ctx.Tx)
	kickMediaJanitor()
	return
}

func repointClipPeopleTx(tx *vbolt.Tx, fromPersonId, toPersonId int) {
	var ids []int
	vbolt.ReadTermTargets(tx, VideoClipByPersonIndex, fromPersonId, &ids, vbolt.Window{})
	var clips []VideoClip
	vbolt.ReadSlice(tx, VideoClipBkt, ids, &clips)
	for _, clip := range clips {
		personIds := []int{}
		for _, id := range clip.PersonIds {
			if id == fromPersonId {
				id = toPersonId
			}
			if id != 0 && !slices.Contains(personIds, id) {
				personIds = append(personIds, id)
			}
		}
		clip.PersonIds = personIds
		clip.Revision++
		clip.UpdatedAt = time.Now()
		writeVideoClipTx(tx, clip)
	}
}

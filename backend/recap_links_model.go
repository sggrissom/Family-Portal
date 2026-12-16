package backend

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"family/cfg"
	"time"

	"go.hasen.dev/vbolt"
	"go.hasen.dev/vpack"
)

// A RecapLink is an account-free, read-only copy of a competition recap. Its
// text and results are the snapshot the sender approved, so later edits to the
// event leave them as they were; its media picks are served live (ADR 0003).
// Revoking deletes it outright.
type RecapLink struct {
	Id        int
	FamilyId  int
	EventId   int
	CreatedBy int
	TokenHash string
	CreatedAt time.Time
	ExpiresAt time.Time
	Recap     PublishedRecap
	Media     []RecapMediaPick
	Clips     []RecapClipPick
	// PreviewImageId is the picked photo or video shown in social preview
	// cards, or 0 for none.
	PreviewImageId int
	// PreviewClipId is instead a picked clip whose frozen poster is the
	// preview, or 0.
	PreviewClipId int
	// SnapshotLabel is the text an older iOS app sent with a snapshot and
	// still shows in its list of links; empty for everything else.
	SnapshotLabel string
	// CoverFocus frames the preview picture when it is the page's cover; nil
	// leaves the framing to the page.
	CoverFocus *Focus
	Portraits  []RecapPortraitPick
	// HighlightSets are the highlights the link copied, the show's first,
	// each listing positions in Clips in the set's order.
	HighlightSets   []RecapHighlightSetPick
	AllowsDownloads bool
}

// A RecapHighlightSetPick is one set of highlights as the link copied it:
// the show's when PersonId is 0, otherwise the named person's.
type RecapHighlightSetPick struct {
	PersonId int
	Name     string
	Clips    []int
}

// A RecapPortraitPick is a cast member's profile photo the sender chose to
// show, with its crop as it was when the link was made. Its position in
// RecapLink.Portraits is its public address.
type RecapPortraitPick struct {
	Name      string
	ImageId   int
	CropX     float64
	CropY     float64
	CropScale float64
}

// A RecapMediaPick is one photo or video the sender chose, kept server-side
// only. Its position in RecapLink.Media is its public address, and it is
// served only while still attached where it was picked (ADR 0003). An event
// pick has Routine recapEventMedia and no AppearanceId.
type RecapMediaPick struct {
	Routine      int
	Performance  int
	AppearanceId int
	ImageId      int
}

// A RecapClipPick is one clip of the link's highlights, kept server-side only,
// with its bounds, poster and title frozen as they were when the link was made
// (ADR 0005). Like a media pick, its position in RecapLink.Clips is its public
// address. Names are the cast tagged on the clip, empty when names were hidden.
type RecapClipPick struct {
	AppearanceId int
	ClipId       int
	StartMs      int
	EndMs        int
	PosterMs     int
	Title        string
	Names        []string
	PosterFocus  *Focus
	Width        int
	Height       int

	personIds []int
}

func (p RecapClipPick) bounds() ClipBounds {
	return ClipBounds{ClipId: p.ClipId, StartMs: p.StartMs, EndMs: p.EndMs}
}

func (p RecapClipPick) poster() ClipBounds {
	return clipStill(p.ClipId, p.PosterMs)
}

// PublishedRecap is the structure of the event as the server read it from
// the records when the link was created; the page writes all display text
// (ADR 0004). Days are UTC midnight; a zero day is no date.
type PublishedRecap struct {
	Introduction    string             `json:"introduction,omitempty"`
	Kind            string             `json:"kind,omitempty"`
	Noncompetitive  bool               `json:"noncompetitive,omitempty"`
	EventName       string             `json:"eventName"`
	SeasonName      string             `json:"seasonName"`
	StartDay        time.Time          `json:"startDay"`
	EndDay          time.Time          `json:"endDay"`
	Location        string             `json:"location"`
	Host            string             `json:"host"`
	IsSnapshot      bool               `json:"isSnapshot"`
	Routines        []PublishedRoutine `json:"routines"`
	GroupBy         string             `json:"groupBy"`
	SortByPlacement bool               `json:"sortByPlacement"`
	// Cover is the selected preview media, resolved alongside the live picks and never stored.
	Cover *RecapMedia `json:"cover"`
	// Media is the event's own picks, filled on each read and never stored.
	Media []RecapMedia `json:"media"`
	// Highlights are the show's highlights as the link copied them, live
	// clips only, filled on each read and never stored.
	Highlights []RecapHighlight `json:"highlights"`
	// PeopleHighlights are each included person's highlights, filled like
	// Highlights.
	PeopleHighlights []RecapPersonHighlights `json:"peopleHighlights"`
	// People are the cast with the portraits the sender chose to show, filled
	// on each read and never stored.
	People []RecapPerson `json:"people"`

	legacySnapshotLabel string `json:"-"`
}

type PublishedCastMember struct {
	Name string `json:"name"`
	Role string `json:"role"`
}

func packPublishedCastMember(self *PublishedCastMember, buf *vpack.Buffer) {
	vpack.String(&self.Name, buf)
	vpack.String(&self.Role, buf)
}

type PublishedRoutine struct {
	Cast     []PublishedCastMember `json:"cast,omitempty"`
	Name     string                `json:"name"`
	Format   string                `json:"format"`
	Style    string                `json:"style"`
	Division string                `json:"division"`
	Level    string                `json:"level"`
	// Dancers is empty when the sender hid names.
	Dancers      []string               `json:"dancers"`
	Performances []PublishedPerformance `json:"performances"`
}

type PublishedPerformance struct {
	Day          time.Time         `json:"day"`
	Round        string            `json:"round"`
	Opponent     string            `json:"opponent"`
	Outcome      string            `json:"outcome"`
	ScoreFor     *int              `json:"scoreFor,omitempty"`
	ScoreAgainst *int              `json:"scoreAgainst,omitempty"`
	Results      []PublishedResult `json:"results"`
	// Media is filled from the link's picks on each read and never stored.
	Media []RecapMedia `json:"media"`
}

const (
	RecapMediaPhoto = "photo"
	RecapMediaVideo = "video"

	RecapVideoReady           = "ready"
	RecapVideoProcessing      = "processing"
	RecapHighlightUnavailable = "unavailable"
)

// RecapMedia is what a recipient sees of a picked photo or video: never its id.
// A video's URL is its poster; Status is set only for videos. Index is the
// item's place in the link, which GetRecapVideoPlayback takes.
type RecapMedia struct {
	DownloadURL string `json:"downloadUrl,omitempty"`
	Kind        string `json:"kind"`
	URL         string `json:"url"`
	Index       int    `json:"index"`
	Status      string `json:"status,omitempty"`
	Width       int    `json:"width,omitempty"`
	Height      int    `json:"height,omitempty"`
	Focus       *Focus `json:"focus,omitempty"`
}

// RecapHighlight is what a recipient sees of a picked clip: never its id or
// its video's. URL is its poster; Index is what GetRecapHighlightPlayback
// takes.
type RecapHighlight struct {
	DownloadURL string   `json:"downloadUrl,omitempty"`
	Index       int      `json:"index"`
	URL         string   `json:"url"`
	Title       string   `json:"title"`
	Status      string   `json:"status"`
	Names       []string `json:"names"`
	DurationMs  int      `json:"durationMs"`
	Width       int      `json:"width,omitempty"`
	Height      int      `json:"height,omitempty"`
	Focus       *Focus   `json:"focus,omitempty"`
}

type RecapPersonHighlights struct {
	Name       string           `json:"name"`
	Highlights []RecapHighlight `json:"highlights"`
}

// RecapPerson is a cast member as recipients see them. Portrait is empty
// unless the sender showed portraits and the photo is still available.
type RecapPerson struct {
	Name      string  `json:"name"`
	Portrait  string  `json:"portrait"`
	CropX     float64 `json:"cropX"`
	CropY     float64 `json:"cropY"`
	CropScale float64 `json:"cropScale"`
}

// A PublishedResult with Individual set belonged to one dancer; DancerName
// is set only when the sender showed names.
type PublishedResult struct {
	Kind       string   `json:"kind"`
	Label      string   `json:"label"`
	Rank       *int     `json:"rank,omitempty"`
	OutOf      *int     `json:"outOf,omitempty"`
	Category   string   `json:"category"`
	Score      *float64 `json:"score,omitempty"`
	DancerName string   `json:"dancerName"`
	Individual bool     `json:"individual"`
}

// Version 1 of each snapshot type held composed text. It still decodes, as
// the event name, routine names, matchup lines (as rounds), result labels and
// result details (as categories) (ADR 0004).
func PackPublishedResult(self *PublishedResult, buf *vpack.Buffer) {
	if vpack.Version(2, buf) < 2 {
		vpack.String(&self.Kind, buf)
		vpack.String(&self.Label, buf)
		vpack.String(&self.Category, buf)
		return
	}
	vpack.String(&self.Kind, buf)
	vpack.String(&self.Label, buf)
	packOptionalInt(&self.Rank, buf)
	packOptionalInt(&self.OutOf, buf)
	vpack.String(&self.Category, buf)
	packOptionalFloat64(&self.Score, buf)
	vpack.String(&self.DancerName, buf)
	vpack.Bool(&self.Individual, buf)
}

func PackPublishedPerformance(self *PublishedPerformance, buf *vpack.Buffer) {
	if vpack.Version(2, buf) < 2 {
		var when string
		vpack.String(&when, buf)
		vpack.String(&self.Round, buf)
		vpack.Slice(&self.Results, PackPublishedResult, buf)
		return
	}
	vpack.Time(&self.Day, buf)
	vpack.String(&self.Round, buf)
	vpack.String(&self.Opponent, buf)
	vpack.String(&self.Outcome, buf)
	packOptionalInt(&self.ScoreFor, buf)
	packOptionalInt(&self.ScoreAgainst, buf)
	vpack.Slice(&self.Results, PackPublishedResult, buf)
}

func PackPublishedRoutine(self *PublishedRoutine, buf *vpack.Buffer) {
	version := vpack.Version(3, buf)
	if version < 2 {
		var descriptors, roster, summary string
		vpack.String(&self.Name, buf)
		vpack.String(&descriptors, buf)
		vpack.String(&roster, buf)
		vpack.String(&summary, buf)
		vpack.Slice(&self.Performances, PackPublishedPerformance, buf)
		return
	}
	vpack.String(&self.Name, buf)
	vpack.String(&self.Format, buf)
	vpack.String(&self.Style, buf)
	vpack.String(&self.Division, buf)
	vpack.String(&self.Level, buf)
	vpack.Slice(&self.Dancers, vpack.String, buf)
	vpack.Slice(&self.Performances, PackPublishedPerformance, buf)
	if version >= 3 {
		vpack.Slice(&self.Cast, packPublishedCastMember, buf)
	}
}

func PackPublishedRecap(self *PublishedRecap, buf *vpack.Buffer) {
	version := vpack.Version(6, buf)
	if version < 2 {
		var subtitle, place, snapshotLabel string
		vpack.String(&self.EventName, buf)
		vpack.String(&subtitle, buf)
		vpack.String(&place, buf)
		vpack.String(&snapshotLabel, buf)
		vpack.Slice(&self.Routines, PackPublishedRoutine, buf)
		self.IsSnapshot = snapshotLabel != ""
		self.legacySnapshotLabel = snapshotLabel
		return
	}
	vpack.String(&self.EventName, buf)
	vpack.String(&self.SeasonName, buf)
	vpack.Time(&self.StartDay, buf)
	vpack.Time(&self.EndDay, buf)
	vpack.String(&self.Location, buf)
	vpack.String(&self.Host, buf)
	vpack.Bool(&self.IsSnapshot, buf)
	vpack.Slice(&self.Routines, PackPublishedRoutine, buf)
	if version >= 3 {
		vpack.String(&self.GroupBy, buf)
		vpack.Bool(&self.SortByPlacement, buf)
	}
	if version >= 4 {
		vpack.Bool(&self.Noncompetitive, buf)
	}
	if version >= 5 {
		vpack.String(&self.Introduction, buf)
	}
	if version >= 6 {
		vpack.String(&self.Kind, buf)
	}
}

func PackRecapMediaPick(self *RecapMediaPick, buf *vpack.Buffer) {
	vpack.Version(1, buf)
	vpack.Int(&self.Routine, buf)
	vpack.Int(&self.Performance, buf)
	vpack.Int(&self.AppearanceId, buf)
	vpack.Int(&self.ImageId, buf)
}

func PackRecapClipPick(self *RecapClipPick, buf *vpack.Buffer) {
	version := vpack.Version(4, buf)
	if version < 4 {
		var routine, performance int
		vpack.Int(&routine, buf)
		vpack.Int(&performance, buf)
	}
	vpack.Int(&self.AppearanceId, buf)
	vpack.Int(&self.ClipId, buf)
	vpack.Int(&self.StartMs, buf)
	vpack.Int(&self.EndMs, buf)
	vpack.Int(&self.PosterMs, buf)
	vpack.String(&self.Title, buf)
	if version >= 2 {
		vpack.Slice(&self.Names, vpack.String, buf)
	}
	if version >= 3 {
		packOptionalFocus(&self.PosterFocus, buf)
		vpack.Int(&self.Width, buf)
		vpack.Int(&self.Height, buf)
	}
	if version == 3 {
		var videoOrder int
		vpack.Int(&videoOrder, buf)
	}
}

func packRecapHighlightSetPick(self *RecapHighlightSetPick, buf *vpack.Buffer) {
	vpack.Int(&self.PersonId, buf)
	vpack.String(&self.Name, buf)
	vpack.Slice(&self.Clips, vpack.Int, buf)
}

func PackRecapPortraitPick(self *RecapPortraitPick, buf *vpack.Buffer) {
	vpack.Version(1, buf)
	vpack.String(&self.Name, buf)
	vpack.Int(&self.ImageId, buf)
	vpack.Float64(&self.CropX, buf)
	vpack.Float64(&self.CropY, buf)
	vpack.Float64(&self.CropScale, buf)
}

func PackRecapLink(self *RecapLink, buf *vpack.Buffer) {
	version := vpack.Version(10, buf)
	vpack.Int(&self.Id, buf)
	vpack.Int(&self.FamilyId, buf)
	vpack.Int(&self.EventId, buf)
	vpack.Int(&self.CreatedBy, buf)
	vpack.String(&self.TokenHash, buf)
	vpack.Time(&self.CreatedAt, buf)
	vpack.Time(&self.ExpiresAt, buf)
	PackPublishedRecap(&self.Recap, buf)
	if version >= 2 {
		vpack.Slice(&self.Media, PackRecapMediaPick, buf)
	}
	if version >= 3 {
		vpack.Int(&self.PreviewImageId, buf)
	}
	if version >= 4 {
		vpack.String(&self.SnapshotLabel, buf)
	} else {
		self.SnapshotLabel = self.Recap.legacySnapshotLabel
	}
	if version >= 5 {
		vpack.Slice(&self.Clips, PackRecapClipPick, buf)
	}
	if version >= 6 {
		vpack.Int(&self.PreviewClipId, buf)
	}
	if version >= 7 {
		packOptionalFocus(&self.CoverFocus, buf)
		if version < 9 {
			var featuredClipId int
			vpack.Int(&featuredClipId, buf)
		}
		if version < 8 {
			var ordered bool
			vpack.Bool(&ordered, buf)
		}
		vpack.Slice(&self.Portraits, PackRecapPortraitPick, buf)
	}
	if version >= 8 {
		vpack.Slice(&self.HighlightSets, packRecapHighlightSetPick, buf)
	}
	if version >= 10 {
		vpack.Bool(&self.AllowsDownloads, buf)
	}
}

var RecapLinkBkt = vbolt.Bucket(&cfg.Info, "recap_links", vpack.FInt, PackRecapLink)

var RecapLinkByHashBkt = vbolt.Bucket(&cfg.Info, "recap_links_by_hash", vpack.StringZ, vpack.Int)

var RecapLinkByEventIndex = vbolt.Index(&cfg.Info, "recap_link_by_event", vpack.FInt, vpack.FInt)

var RecapLinkByFamilyIndex = vbolt.Index(&cfg.Info, "recap_link_by_family", vpack.FInt, vpack.FInt)

const (
	RecapPathPrefix       = "/recap/"
	recapTokenBytes       = 16
	maxRecapLinksPerEvent = 20
	maxRecapExpiryDays    = 365
	maxRecapRoutines      = 200
)

var (
	ErrRecapEmpty          = errors.New("Choose at least one routine to include")
	ErrRecapTooLarge       = errors.New("That recap is larger than a link can hold")
	ErrRecapNotThisEvent   = errors.New("That recap includes results from another event")
	ErrRecapOutOfDate      = errors.New("These results changed since you opened them. Reload the page and try again.")
	ErrRecapExpiry         = errors.New("A recap link can last at most a year")
	ErrRecapLinkLimit      = errors.New("This event already has as many recap links as it can hold. Turn one off first.")
	ErrRecapMediaNotHere   = errors.New("That recap includes a photo or video that isn't in this event")
	ErrRecapPreviewNotHere = errors.New("Choose a preview picture from the photos and videos in the link")
	ErrRecapLinkNotFound   = errors.New("Recap link not found")
	ErrRecapLinkNotAllowed = errors.New("Only the person who created this link or a family admin can turn it off")
	// One answer for unknown, expired and revoked tokens, so the reply says nothing about which.
	ErrRecapUnavailable = errors.New("This link isn't available")
)

func hashRecapToken(token string) string {
	sum := sha256.Sum256([]byte(token))
	return hex.EncodeToString(sum[:])
}

func recapURL(token string) string {
	return siteRoot() + RecapPathPrefix + token
}

func GetRecapLinkById(tx *vbolt.Tx, id int) (link RecapLink) {
	vbolt.Read(tx, RecapLinkBkt, id, &link)
	return
}

func getEventRecapLinks(tx *vbolt.Tx, eventId int) []RecapLink {
	return readByTerm(tx, RecapLinkByEventIndex, RecapLinkBkt, eventId)
}

func findRecapLinkByToken(tx *vbolt.Tx, token string) (RecapLink, bool) {
	var id int
	vbolt.Read(tx, RecapLinkByHashBkt, hashRecapToken(token), &id)
	if id == 0 {
		return RecapLink{}, false
	}
	link := GetRecapLinkById(tx, id)
	return link, link.Id != 0
}

func (link RecapLink) liveAt(now time.Time) bool {
	return link.Id != 0 && (link.ExpiresAt.IsZero() || now.Before(link.ExpiresAt))
}

func writeRecapLinkTx(tx *vbolt.Tx, link *RecapLink) {
	vbolt.Write(tx, RecapLinkBkt, link.Id, link)
	vbolt.Write(tx, RecapLinkByHashBkt, link.TokenHash, &link.Id)
	vbolt.SetTargetSingleTerm(tx, RecapLinkByEventIndex, link.Id, link.EventId)
	vbolt.SetTargetSingleTerm(tx, RecapLinkByFamilyIndex, link.Id, link.FamilyId)
}

func deleteRecapLinkTx(tx *vbolt.Tx, link RecapLink) {
	vbolt.Delete(tx, RecapLinkBkt, link.Id)
	vbolt.Delete(tx, RecapLinkByHashBkt, link.TokenHash)
	vbolt.SetTargetSingleTerm(tx, RecapLinkByEventIndex, link.Id, -1)
	vbolt.SetTargetSingleTerm(tx, RecapLinkByFamilyIndex, link.Id, -1)
}

func deleteEventRecapLinksTx(tx *vbolt.Tx, eventId int) {
	for _, link := range getEventRecapLinks(tx, eventId) {
		deleteRecapLinkTx(tx, link)
	}
}

// RecapInput is the sender's choices; the server reads everything else from
// the records. Each performance's revision is the one the sender saw, so a
// result changed since then is refused rather than published unseen.
type RecapInput struct {
	Introduction string              `json:"introduction,omitempty"`
	ShowsNames   bool                `json:"showsNames"`
	IsSnapshot   bool                `json:"isSnapshot"`
	Routines     []RecapRoutineInput `json:"routines"`
	MediaIds     []int               `json:"mediaIds"`
	// PreviewMediaId is one of the picked photos or ready videos, or 0 for no
	// preview picture.
	PreviewMediaId int `json:"previewMediaId"`
	// PreviewClipId is instead a clip in the included highlights, whose
	// poster becomes the preview picture; 0 when the preview is media or none.
	PreviewClipId   int    `json:"previewClipId,omitempty"`
	GroupBy         string `json:"groupBy,omitempty"`
	SortByPlacement bool   `json:"sortByPlacement,omitempty"`
	// CoverFocus frames the preview picture on the page; omit to let the page choose.
	CoverFocus *Focus `json:"coverFocus,omitempty"`
	// IncludesShowHighlights copies the show's highlights into the link.
	IncludesShowHighlights bool `json:"includesShowHighlights,omitempty"`
	// HighlightPersonIds are the people whose highlights the link copies;
	// ignored when names are hidden.
	HighlightPersonIds []int `json:"highlightPersonIds,omitempty"`
	// ShowsPortraits shows cast profile photos; it needs ShowsNames.
	ShowsPortraits  bool `json:"showsPortraits,omitempty"`
	AllowsDownloads bool `json:"allowsDownloads,omitempty"`

	legacySnapshotLabel string `json:"-"`
}

// UnmarshalJSON also takes the request older iOS apps send: composed text with
// no showsNames or isSnapshot. A routine roster there means names were shown,
// and a snapshot label means a snapshot.
func (in *RecapInput) UnmarshalJSON(data []byte) error {
	type plain RecapInput
	if err := json.Unmarshal(data, (*plain)(in)); err != nil {
		return err
	}
	var legacy struct {
		SnapshotLabel string `json:"snapshotLabel"`
		Routines      []struct {
			Roster string `json:"roster"`
		} `json:"routines"`
	}
	if err := json.Unmarshal(data, &legacy); err != nil {
		return err
	}
	if legacy.SnapshotLabel != "" {
		in.IsSnapshot = true
		in.legacySnapshotLabel = legacy.SnapshotLabel
	}
	for _, routine := range legacy.Routines {
		if routine.Roster != "" {
			in.ShowsNames = true
		}
	}
	return nil
}

type RecapRoutineInput struct {
	EntryId      int                     `json:"entryId"`
	Performances []RecapPerformanceInput `json:"performances"`
}

type RecapPerformanceInput struct {
	AppearanceId int   `json:"appearanceId"`
	Revision     int   `json:"revision"`
	MediaIds     []int `json:"mediaIds"`
}

type CreateRecapLinkRequest struct {
	EventId       int        `json:"eventId"`
	ExpiresInDays int        `json:"expiresInDays"`
	Recap         RecapInput `json:"recap"`
}

type RecapLinkView struct {
	Id              int        `json:"id"`
	CreatedAt       time.Time  `json:"createdAt"`
	ExpiresAt       *time.Time `json:"expiresAt,omitempty"`
	Expired         bool       `json:"expired"`
	CreatedByName   string     `json:"createdByName"`
	CanRevoke       bool       `json:"canRevoke"`
	RoutineCount    int        `json:"routineCount"`
	IsSnapshot      bool       `json:"isSnapshot"`
	AllowsDownloads bool       `json:"allowsDownloads,omitempty"`
	// SnapshotLabel is for older iOS apps, which show it in the list.
	SnapshotLabel string `json:"snapshotLabel"`
}

type CreateRecapLinkResponse struct {
	Link RecapLinkView `json:"link"`
	URL  string        `json:"url"`
}

type ListRecapLinksRequest struct {
	EventId int `json:"eventId"`
}

type ListRecapLinksResponse struct {
	Links []RecapLinkView `json:"links"`
}

type RevokeRecapLinkRequest struct {
	Id int `json:"id"`
}

// GetRecapRequest is the public read behind /recap/<token>. The token travels
// in the body, never in the request path, so it stays out of URL logs.
type GetRecapRequest struct {
	Token string `json:"token"`
}

type PreviewRecapLinkRequest struct {
	EventId int        `json:"eventId"`
	Recap   RecapInput `json:"recap"`
}

// PreviewRecapLinkResponse is the page a link would show, with media
// addressed through the family's own signed-in URLs and nothing stored.
type PreviewRecapLinkResponse struct {
	Recap PublishedRecap `json:"recap"`
}

type GetRecapResponse struct {
	Recap     PublishedRecap `json:"recap"`
	CreatedAt time.Time      `json:"createdAt"`
}

// Index is the video's place in the recap, as in its /media/<index> address.
type GetRecapVideoPlaybackRequest struct {
	Token string `json:"token"`
	Index int    `json:"index"`
}

// Index is the highlight's place in the recap, as in its
// /media/highlights/<index> address.
type GetRecapHighlightPlaybackRequest struct {
	Token string `json:"token"`
	Index int    `json:"index"`
}

// GetRecapVideoPlaybackResponse is the playback copy only: never a download
// or the original. PlaybackUrl is empty while the video is processing; ask
// again once ExpiresAt passes.
type GetRecapVideoPlaybackResponse struct {
	Status      string    `json:"status"`
	PlaybackUrl string    `json:"playbackUrl"`
	MimeType    string    `json:"mimeType"`
	ExpiresAt   time.Time `json:"expiresAt"`
}

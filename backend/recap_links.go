package backend

import (
	"io/fs"
	"net/http"
	"slices"
	"sort"
	"strings"
	"time"

	"go.hasen.dev/vbeam"
	"go.hasen.dev/vbolt"
)

func RegisterRecapLinkMethods(app *vbeam.Application) {
	vbeam.RegisterProc(app, CreateRecapLink)
	vbeam.RegisterProc(app, ListRecapLinks)
	vbeam.RegisterProc(app, RevokeRecapLink)
	vbeam.RegisterProc(app, GetRecap)
	vbeam.RegisterProc(app, GetRecapVideoPlayback)
	vbeam.RegisterProc(app, GetRecapHighlightPlayback)
	vbeam.RegisterProc(app, PreviewRecapLink)
	app.HandleFunc(recapMediaPattern, serveRecapMedia)
	app.HandleFunc(recapHighlightPattern, serveRecapHighlightPoster)
	app.HandleFunc(recapPortraitPattern, serveRecapPortrait)
	app.HandleFunc(recapPreviewPattern, serveRecapPreview)
	app.HandleFunc(recapPagePattern, serveRecapPage(func() fs.FS { return app.Frontend }))
}

// recapResultKindOrder matches the order the app lists results in; a
// snapshot's results follow it, then their stored order.
var recapResultKindOrder = []string{
	ResultKindPlacement,
	ResultKindAdjudication,
	ResultKindAward,
	ResultKindScore,
}

func recapResultKindRank(kind string) int {
	if rank := slices.Index(recapResultKindOrder, kind); rank >= 0 {
		return rank
	}
	return len(recapResultKindOrder)
}

func buildPublishedRecap(tx *vbolt.Tx, event Event, in RecapInput) (PublishedRecap, []RecapMediaPick, []RecapClipPick, error) {
	if len(in.Routines) == 0 {
		return PublishedRecap{}, nil, nil, ErrRecapEmpty
	}
	if len(in.Routines) > maxRecapRoutines {
		return PublishedRecap{}, nil, nil, ErrRecapTooLarge
	}
	picks, err := pickRecapMedia(tx, event.FamilyId, GetEventPhotoIds(tx, event.Id), RecapMediaPick{Routine: recapEventMedia}, in.MediaIds)
	if err != nil {
		return PublishedRecap{}, nil, nil, err
	}

	season := GetSeasonById(tx, event.SeasonId)
	kind := GetActivityById(tx, season.ActivityId).Kind
	theater := kind == ActivityKindTheater
	recap := PublishedRecap{
		Introduction:    trimField(in.Introduction, 500),
		Kind:            kind,
		EventName:       event.Name,
		SeasonName:      season.Name,
		StartDay:        event.StartDate,
		EndDay:          event.EndDate,
		Location:        event.Location,
		Host:            event.Host,
		Noncompetitive:  event.Noncompetitive,
		IsSnapshot:      in.IsSnapshot && !event.Noncompetitive,
		SortByPlacement: in.SortByPlacement,
	}
	switch in.GroupBy {
	case "day", "none":
		recap.GroupBy = in.GroupBy
	case "dancer":
		if in.ShowsNames {
			recap.GroupBy = "dancer"
		} else {
			recap.GroupBy = "day"
		}
	}
	if event.Noncompetitive {
		recap.GroupBy = "none"
		recap.SortByPlacement = false
	}
	names := familyNames(tx, event.FamilyId)
	var clips []RecapClipPick
	cast := make(map[int]bool)

	seenEntries := make(map[int]bool)
	seenAppearances := make(map[int]bool)
	for _, routineIn := range in.Routines {
		entry := GetEntryById(tx, routineIn.EntryId)
		if entry.Id == 0 || entry.FamilyId != event.FamilyId || entry.SeasonId != event.SeasonId || seenEntries[entry.Id] {
			return PublishedRecap{}, nil, nil, ErrRecapNotThisEvent
		}
		seenEntries[entry.Id] = true
		if len(routineIn.Performances) == 0 {
			return PublishedRecap{}, nil, nil, ErrRecapEmpty
		}
		if len(routineIn.Performances) > maxResultsPerAppearance {
			return PublishedRecap{}, nil, nil, ErrRecapTooLarge
		}

		routine := PublishedRoutine{
			Name:     entry.Name,
			Format:   entry.Format,
			Style:    entry.Style,
			Division: entry.Division,
			Level:    entry.Level,
		}
		if in.ShowsNames {
			members := GetEntryMembers(tx, entry.Id)
			for _, member := range members {
				cast[member.PersonId] = true
			}
			showCast := theater || slices.ContainsFunc(members, func(member EntryMember) bool { return member.Role != "" })
			for _, member := range members {
				if name, ok := names[member.PersonId]; ok {
					routine.Dancers = append(routine.Dancers, name)
					if showCast {
						routine.Cast = append(routine.Cast, PublishedCastMember{Name: name, Role: member.Role})
					}
				}
			}
		}
		for _, perfIn := range routineIn.Performances {
			appearance := GetAppearanceById(tx, perfIn.AppearanceId)
			if appearance.Id == 0 || appearance.EventId != event.Id || appearance.EntryId != entry.Id || seenAppearances[appearance.Id] {
				return PublishedRecap{}, nil, nil, ErrRecapNotThisEvent
			}
			seenAppearances[appearance.Id] = true
			if appearance.Revision != perfIn.Revision {
				return PublishedRecap{}, nil, nil, ErrRecapOutOfDate
			}

			at := RecapMediaPick{Routine: len(recap.Routines), Performance: len(routine.Performances), AppearanceId: appearance.Id}
			performancePicks, err := pickRecapMedia(tx, appearance.FamilyId, GetAppearancePhotoIds(tx, appearance.Id), at, perfIn.MediaIds)
			if err != nil {
				return PublishedRecap{}, nil, nil, err
			}
			picks = append(picks, performancePicks...)
			performanceClips, err := pickRecapClips(tx, appearance.FamilyId, GetAppearancePhotoIds(tx, appearance.Id), at, perfIn.ClipIds)
			if err != nil {
				return PublishedRecap{}, nil, nil, err
			}
			clips = append(clips, performanceClips...)
			routine.Performances = append(routine.Performances, publishedPerformance(tx, appearance, names, in.ShowsNames))
		}
		recap.Routines = append(recap.Routines, routine)
	}
	nameRecapClipCast(clips, cast, names)
	return recap, picks, clips, nil
}

func familyNames(tx *vbolt.Tx, familyId int) map[int]string {
	names := make(map[int]string)
	for _, person := range GetFamilyPeople(tx, familyId) {
		names[person.Id] = person.Name
	}
	return names
}

func publishedPerformance(tx *vbolt.Tx, appearance Appearance, names map[int]string, showsNames bool) PublishedPerformance {
	performance := PublishedPerformance{
		Day:          appearance.OccurredAt,
		Round:        appearance.Round,
		Opponent:     appearance.Opponent,
		Outcome:      appearance.Outcome,
		ScoreFor:     appearance.ScoreFor,
		ScoreAgainst: appearance.ScoreAgainst,
	}
	results := sortResults(GetAppearanceResults(tx, appearance.Id))
	sort.SliceStable(results, func(i, j int) bool {
		return recapResultKindRank(results[i].Kind) < recapResultKindRank(results[j].Kind)
	})
	for _, result := range results {
		published := PublishedResult{
			Kind:     result.Kind,
			Label:    result.Label,
			Rank:     result.Rank,
			OutOf:    result.OutOf,
			Category: result.Category,
			Score:    result.Score,
		}
		if result.PersonId != nil {
			if name, ok := names[*result.PersonId]; ok {
				published.Individual = true
				if showsNames {
					published.DancerName = name
				}
			}
		}
		performance.Results = append(performance.Results, published)
	}
	return performance
}

func canRevokeRecapLink(tx *vbolt.Tx, user User, link RecapLink) bool {
	if CanAccessFamily(tx, user, link.FamilyId, AccessAdmin) {
		return true
	}
	return link.CreatedBy == user.Id && CanAccessFamily(tx, user, link.FamilyId, AccessContribute)
}

func recapLinkView(tx *vbolt.Tx, user User, link RecapLink, now time.Time) RecapLinkView {
	view := RecapLinkView{
		Id:           link.Id,
		CreatedAt:    link.CreatedAt,
		Expired:      !link.liveAt(now),
		CanRevoke:    canRevokeRecapLink(tx, user, link),
		RoutineCount: len(link.Recap.Routines),
		IsSnapshot:   link.Recap.IsSnapshot,

		SnapshotLabel: link.SnapshotLabel,
	}
	if !link.ExpiresAt.IsZero() {
		expires := link.ExpiresAt
		view.ExpiresAt = &expires
	}
	if creator := GetUser(tx, link.CreatedBy); creator.Id != 0 {
		view.CreatedByName = creator.Name
	}
	return view
}

func CreateRecapLink(ctx *vbeam.Context, req CreateRecapLinkRequest) (resp CreateRecapLinkResponse, err error) {
	user, authErr := GetAuthUser(ctx)
	if authErr != nil {
		err = ErrAuthFailure
		return
	}

	event, err := getEventForUser(ctx.Tx, req.EventId, user, AccessContribute)
	if err != nil {
		return
	}
	if req.ExpiresInDays < 0 || req.ExpiresInDays > maxRecapExpiryDays {
		err = ErrRecapExpiry
		return
	}
	if len(getEventRecapLinks(ctx.Tx, event.Id)) >= maxRecapLinksPerEvent {
		err = ErrRecapLinkLimit
		return
	}
	link, err := newRecapLink(ctx.Tx, event, req.Recap)
	if err != nil {
		return
	}

	token, err := generateToken(recapTokenBytes)
	if err != nil {
		return
	}

	now := time.Now()
	link.CreatedBy = user.Id
	link.TokenHash = hashRecapToken(token)
	link.CreatedAt = now
	clips := link.Clips
	if req.ExpiresInDays > 0 {
		link.ExpiresAt = now.AddDate(0, 0, req.ExpiresInDays)
	}

	vbeam.UseWriteTx(ctx)
	link.Id = vbolt.NextIntId(ctx.Tx, RecapLinkBkt)
	writeRecapLinkTx(ctx.Tx, &link)
	renders := make([]int, 0, 2*len(clips))
	for _, clip := range clips {
		renders = append(renders, requestClipRenderTx(ctx.Tx, clip.bounds()), requestClipRenderTx(ctx.Tx, clip.poster()))
	}
	resp.Link = recapLinkView(ctx.Tx, user, link, now)
	resp.URL = recapURL(token)
	vbolt.TxCommit(ctx.Tx)
	queueClipRenders(renders...)
	return
}

// newRecapLink builds everything a link stores from the sender's choices,
// short of who made it, when, and its token.
func newRecapLink(tx *vbolt.Tx, event Event, in RecapInput) (RecapLink, error) {
	recap, picks, clips, err := buildPublishedRecap(tx, event, in)
	if err != nil {
		return RecapLink{}, err
	}
	previewId, previewClipId, err := recapPreview(tx, in, picks, clips)
	if err != nil {
		return RecapLink{}, err
	}
	ordered := orderRecapClips(&recap, clips, in.ClipOrder)
	link := RecapLink{
		FamilyId: event.FamilyId,
		EventId:  event.Id,
		Recap:    recap,
		Media:    picks,
		Clips:    clips,

		PreviewImageId: previewId,
		PreviewClipId:  previewClipId,
		SnapshotLabel:  in.legacySnapshotLabel,
		ClipsOrdered:   ordered,
		FeaturedClipId: featuredRecapClip(clips, in.FeaturedClipId),
	}
	if previewId != 0 || previewClipId != 0 {
		link.CoverFocus = in.CoverFocus.clamped()
	}
	if in.ShowsNames && in.ShowsPortraits {
		link.Portraits = pickRecapPortraits(tx, event.FamilyId, in)
	}
	return link, nil
}

// PreviewRecapLink shows the sender the page a link would make, without
// making one.
func PreviewRecapLink(ctx *vbeam.Context, req PreviewRecapLinkRequest) (resp PreviewRecapLinkResponse, err error) {
	user, authErr := GetAuthUser(ctx)
	if authErr != nil {
		err = ErrAuthFailure
		return
	}
	event, err := getEventForUser(ctx.Tx, req.EventId, user, AccessContribute)
	if err != nil {
		return
	}
	link, err := newRecapLink(ctx.Tx, event, req.Recap)
	if err != nil {
		return
	}
	resp.Recap = withEmptyLists(link.Recap)
	fillRecapLink(ctx.Tx, link, familyRecapAddress{}, &resp.Recap)
	return
}

func ListRecapLinks(ctx *vbeam.Context, req ListRecapLinksRequest) (resp ListRecapLinksResponse, err error) {
	user, authErr := GetAuthUser(ctx)
	if authErr != nil {
		err = ErrAuthFailure
		return
	}

	event, err := getEventForUser(ctx.Tx, req.EventId, user, AccessContribute)
	if err != nil {
		return
	}

	now := time.Now()
	links := getEventRecapLinks(ctx.Tx, event.Id)
	sort.Slice(links, func(i, j int) bool { return links[i].Id > links[j].Id })
	resp.Links = make([]RecapLinkView, 0, len(links))
	for _, link := range links {
		resp.Links = append(resp.Links, recapLinkView(ctx.Tx, user, link, now))
	}
	return
}

func RevokeRecapLink(ctx *vbeam.Context, req RevokeRecapLinkRequest) (resp DeleteResponse, err error) {
	user, authErr := GetAuthUser(ctx)
	if authErr != nil {
		err = ErrAuthFailure
		return
	}

	link := GetRecapLinkById(ctx.Tx, req.Id)
	if link.Id == 0 || !CanAccessFamily(ctx.Tx, user, link.FamilyId, AccessContribute) {
		err = ErrRecapLinkNotFound
		return
	}
	if !canRevokeRecapLink(ctx.Tx, user, link) {
		err = ErrRecapLinkNotAllowed
		return
	}

	vbeam.UseWriteTx(ctx)
	deleteRecapLinkTx(ctx.Tx, link)
	vbolt.TxCommit(ctx.Tx)
	resp.Success = true
	return
}

// GetRecap is the public read behind /recap/<token>: no sign-in, and the
// same refusal for unknown, expired and revoked tokens.
func GetRecap(ctx *vbeam.Context, req GetRecapRequest) (resp GetRecapResponse, err error) {
	token := strings.TrimSpace(req.Token)
	if token == "" {
		err = ErrRecapUnavailable
		return
	}
	link, found := findRecapLinkByToken(ctx.Tx, token)
	if !found || !link.liveAt(time.Now()) {
		err = ErrRecapUnavailable
		return
	}
	resp.Recap = withEmptyLists(link.Recap)
	if link.Recap.IsSnapshot {
		resp.CreatedAt = link.CreatedAt
	}
	fillRecapLink(ctx.Tx, link, publicRecapAddress{token: token}, &resp.Recap)
	return
}

func fillRecapLink(tx *vbolt.Tx, link RecapLink, at recapAddress, recap *PublishedRecap) {
	addLiveRecapMedia(tx, link, at, recap)
	addLiveRecapHighlights(tx, link, at, recap)
	addRecapClipCover(tx, link, at, recap)
	addRecapPortraits(tx, link, at, recap)
}

// withEmptyLists sends [] rather than null for lists the snapshot stored empty.
func withEmptyLists(recap PublishedRecap) PublishedRecap {
	routines := make([]PublishedRoutine, len(recap.Routines))
	for i, routine := range recap.Routines {
		if routine.Dancers == nil {
			routine.Dancers = []string{}
		}
		performances := make([]PublishedPerformance, len(routine.Performances))
		for j, performance := range routine.Performances {
			if performance.Results == nil {
				performance.Results = []PublishedResult{}
			}
			performance.Media = []RecapMedia{}
			performances[j] = performance
		}
		routine.Performances = performances
		routines[i] = routine
	}
	recap.Routines = routines
	recap.Media = []RecapMedia{}
	recap.Highlights = []RecapHighlight{}
	recap.People = []RecapPerson{}
	return recap
}

// redactRecapPath keeps share tokens out of log lines.
func redactRecapPath(path string) string {
	if !strings.HasPrefix(path, RecapPathPrefix) {
		return path
	}
	_, rest, _ := strings.Cut(strings.TrimPrefix(path, RecapPathPrefix), "/")
	if rest == "" {
		return RecapPathPrefix + "[redacted]"
	}
	return RecapPathPrefix + "[redacted]/" + rest
}

// isRecapMediaPath matches /recap/<token>/media/... and /recap/<token>/preview.
func isRecapMediaPath(path string) bool {
	if !strings.HasPrefix(path, RecapPathPrefix) {
		return false
	}
	_, rest, found := strings.Cut(strings.TrimPrefix(path, RecapPathPrefix), "/")
	return found && (strings.HasPrefix(rest, "media/") || rest == "preview")
}

// addRecapPageHeaders covers everything under /recap/, the app shell included.
func addRecapPageHeaders(w http.ResponseWriter, r *http.Request) {
	if strings.HasPrefix(r.URL.Path, RecapPathPrefix) {
		setRecapHeaders(w)
	}
}

func setRecapHeaders(w http.ResponseWriter) {
	h := w.Header()
	h.Set("Cache-Control", "no-store")
	h.Set("Referrer-Policy", "no-referrer")
	h.Set("X-Robots-Tag", "noindex, nofollow, noarchive")
}

# Simplifying Family Portal

Start with a concrete question. How many records should the server read to show
four quotes? Today Explore asks for four quotes and the server builds a family
timeline with photos, growth and activities before filtering it. A quote query
should work just as well with ten photos as with a hundred thousand.

Keep the Go application, BoltDB indexes, generated RPC client and existing UI.
Remove work and the code that coordinates it. Prefer a direct loop over a new
framework. A useful change can be a single early return. Moving the same logic
to more files or shortening names earns no credit.

## How to use this plan

Each checkbox is an independently reviewable change. Start with 1 and 2.
The other sections can proceed independently unless a dependency is called out.
The observations below come from reading revision `f15bad5`. Measure before
claiming a speedup. Keep the existing product behavior unless a separate
product decision explicitly changes it.

For each implementation PR, show what disappeared, how the result was checked
and any new cost. Count handwritten code separately from generated bindings,
tests and styles. Preserve useful tests. Run `make check` and the relevant
browser scenarios for UI changes. Regenerate bindings when RPC shapes change.
Stop a refactor if it adds more state or coordination than it removes without
a demonstrated benefit.

## 1. Skip unnecessary work on the dashboard

- [ ] **Skip approximate spill records for exact dates.** In
  [photo_index.go](../../backend/photo_index.go), return early from
  `photoListing.overlapping` when `l.exactOnly` is true. The approximate
  indexes contain only non-exact records. Keep the existing exact-day check
  in `passes` for records reached through the ordinary date index.
- [ ] **Return just the images for On This Day.** In
  [dashboard.go](../../backend/dashboard.go), use the existing bounded,
  access-checked photo listing before `photosWithPeople` adds people, ages,
  tags and clip counts. Keep the enriched recent-photo response where it is
  consumed. Preserve any image fields the dashboard and mobile clients use,
  including tags if required.

The dashboard makes 30 historical date queries and one recent query inside
the server. Keep the bounded index seeks unless a benchmark favors another
approach. Replacing them with one full archive scan could cost more.

**Verify** with exact and approximate photos crossing the same window,
multiple families, equal timestamps, a leap day and empty years. Compare
visible IDs, order, the eight-image historical limit and the recent list.
Count approximate-index visits in an exact-only listing. Expect zero. Ordinary
date searches must still find overlapping approximate photos.

## 2. Read what Explore and Memories need

- [ ] **Handle filtered requests before building the timeline.** In
  [memories.go](../../backend/memories.go), derive which sources can contribute
  from `req.Kinds`. For the four-quote request in
  [Explore](../../frontend/pages/explore/explore.tsx), start by passing
  `SkipPhotos: true` and `IncludeActivities: false` to the existing timeline
  reader. This small first change removes the largest unrelated reads.
- [ ] **Remove the timeline dependency from memory selection.** Read visible
  milestones directly for milestone-only requests, sharing the existing
  classification and candidate construction. Apply the same person and
  milestone permissions as the timeline. Only load attached IDs for eligible
  records. Keep interview precedence over quote classification. Collect photo
  and event candidates only when needed. An empty kinds list means all kinds.
  Keep the existing picker, weights, seed, seen keys, date cutoff and recently
  added behavior. Delete the old conversion path once equivalent.
- [ ] **Narrow person-specific work safely.** Explore also requests up to 24
  memories for one person. Preserve other visible people on shared photos and
  events. A photo already used by a visible milestone must stay suppressed
  even for photo-only queries. Keep any required cross-person membership
  checks. Compare results before pushing that filter earlier.

**Verify** with a fixture containing two households, a restricted person,
an interview answer categorized as a quote, an undated record, a shared
photo, a milestone using that photo and a multi-person event. Compare ordered
keys and payloads for identical seeds, filters and seen lists. Check both
dashboard and Explore. A quote-only request should read no photo objects,
growth records or event appearances by the end of this section.

Benchmark the same four-quote query with a fixed set of milestones and
increasing unrelated photo counts. Report allocations and time with
`go test ./backend -run '^$' -bench Memories -benchmem` after adding the
benchmark. Keep test instrumentation out of production request handling.

## 3. Load a competition without loading every performance in the season

- [ ] **Remove the season-wide read.** [Competition](../../frontend/pages/activities/competition.tsx)
  currently requests event detail, highlights, season overview, people and
  vocabulary. It discards the overview's appearances. In
  [activity_views.go](../../backend/activity_views.go), share the ordered
  season entries and event navigation data with the event page. Choose the
  smaller compatible change between extending event detail and a dedicated
  page read. Keep the full overview for the season screen. Retrieve each
  event's performances once where possible. Avoid routing one RPC through
  several other complete RPC responses.
- [ ] **Move suggestions off the initial load.** Request vocabulary on first
  editor use and reuse it for that activity. Allow typing while it loads and
  after a failure. Compare the family-wide scans in `ListActivityVocabulary`
  with traversing the existing season, entry, appearance and result indexes.
  Keep the simpler implementation if many small reads cost more.
- [ ] **Give performance order one owner.** Share the timestamp, event-date
  fallback and ID tie-breaker between event detail and `readEventStage` in
  [highlights.go](../../backend/highlights.go). After a save, use the
  canonical order from the server if that removes the browser's day-only
  sort at reasonable cost. Preserve editor errors and unsaved work.

**Verify** on a season with ten events and twenty performances each. Opening
one event must avoid assembling the other 180 performances. Record request
count, sequential waits and transferred bytes before and after. Check previous
and next navigation, empty events, same-day times, missing dates, saves,
deletes, media, highlights, theater roles and a view-only user. Reloading
after a save must leave the order unchanged.

## 4. Delete unused analytics work and count records directly

- [x] **Remove unused output.** Check consumers of `storageUsage.growthTrend`
  before dropping the field and `calculateStorageGrowthTrend` from
  [analytics.go](../../backend/analytics.go). It walks all images 30 times.
  Remove the unused `SimpleBarChart` and its exclusive styles from the
  [analytics page](../../frontend/pages/admin/analytics.tsx).
- [x] **Aggregate during iteration.** Increment totals while visiting records.
  Accumulate per-family counts by family ID once, then emit rows in the
  existing order. Eliminate slices built only for counting and the repeated
  scan of all images and milestones for each family. Retain lazy tab loading
  and admin checks. Keep only the failure details needed for the display.

**Verify** totals, trends still displayed, empty families, processing and
failed media, the latest 20 failures and multi-family attribution. Compare
allocations on a large fixture. Keep charts that users see unless their
removal is separately approved.

## 5. Remove fake page data and repeated presentation code

- [ ] **Handle redirects at the route boundary.** Extend the existing
  [route registration](../../frontend/main.tsx) with an authenticated variant.
  Let it restore the session and suppress rendering after redirect. Start
  with season and competition. Remove dummy records used only during
  redirects. Keep real empty states, explicit errors, public links, sign-in
  routes, admin checks and server-side permissions intact.
- [ ] **Share repeated styles in small batches.** Start with admin and
  settings forms. Compare actual selectors and extract repeated spacing,
  form rows, panels and actions into existing global styles. Remove the
  replaced rules in the same PR. Keep specialized print, gallery and recap
  layouts local. Avoid a new component library.

**Verify** direct navigation, expired sessions, successful refresh, back
navigation and public links in a signed-out browser. Check mobile and desktop
screenshots, keyboard focus, long labels and validation messages. Extend
the pattern only where it deletes more code than it introduces.

## 6. Retire superseded RPCs only after checking clients

- [ ] Audit `CreateAppearance`, `UpdateAppearance`, `SetAppearanceResults`,
  `SetAppearancePhotos`, `ListSeasons` and `GetPersonMilestones`. Search web,
  iOS, scripts and supported releases. Check available usage by method
  and supported app versions. A declaration alone does not prove use.
  Absence from the latest source alone does not establish safe removal.
- [ ] For confirmed unused calls, remove registrations, handlers, unused
  types and client declarations. Refresh generated bindings and the
  [mobile contract](../mobile-api.md). Retain shared transaction helpers and
  move meaningful coverage to the surviving operations. If compatibility is
  uncertain, document the remaining caller or evidence needed and defer.

**Verify** whole-performance saves, omitted fields, rejected writes,
offline retries, revision conflicts and older supported clients. Preserve
`SaveAppearance` and `SyncSaveAppearance`. A partial update cannot safely
be forwarded as an empty whole-set replacement.

## 7. Simplify sharing and playback separately

- [ ] **Keep one published content model.** Preview and publication already
  share the server builder. Compare [local sharing](../../frontend/lib/share/competitionShare.ts)
  with [published recaps](../../backend/recap_links.go). Remove duplicated
  decisions on inclusion, names and ordering where outputs agree. Keep
  selection state local and preserve immediate text and image exports.
  Avoid a server request on every toggle.
- [ ] **Reduce player state.** Inventory the state in
  [highlights.tsx](../../frontend/pages/recap/highlights.tsx). Derive values
  from the current queue and video element where reliable. Reuse dialog
  focus and cleanup code only where it preserves mobile scroll restoration.
  Keep user-gesture playback, first-frame handling and URL renewal.

**Verify** preview against publication for anonymous and named links,
omitted routines, per-person highlights, downloads, processing clips and
legacy snapshots. Revocation and media detachment must still take effect.
A shared clip must expose only its approved render. Exercise first play,
next, retry, swipe, keyboard, close and reopen on desktop and iOS Safari.
Use the [recap behavior](recap-showcase.md) as the reference.

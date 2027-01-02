# Mobile API contract

What the iOS companion app may rely on, and what it must not. Written for the
1.1 beta: an app in TestFlight is a client I cannot redeploy, so this document
is the list of promises that outlive any one build of it.

Everything here is cited to a file. Where the server's behavior is surprising —
and several things below are — the citation is the point, because the surprise
is what a native client trips over.

> **Scope.** iOS only. Android push registration is refused outright
> (`backend/push_notifications.go`), and nothing here should be read as
> committing to it.

---

## 1. Two transports, one credential

| | `/api/*` | `/rpc/<ProcName>` |
| --- | --- | --- |
| Method | varies, mostly `POST` | always `POST` |
| Body | JSON, or multipart for upload | JSON, `{}` when the proc takes none |
| Success | handler's own shape | the proc's response struct, as JSON |
| Failure | JSON error envelope (§4) | **HTTP 400, plain text** (§4) |
| Auth | `Authorization: Bearer`, or the `authToken` cookie | same |

Procedures are the application. There are 107 of them and they cover people,
growth, milestones, photos, tags, chat, activities, membership, and settings.
The handful of plain HTTP endpoints exist because they do something JSON-RPC
cannot: set a cookie, stream a file, take a multipart body.

**The bearer header works on both.** That is recent and deliberate. vbeam's
`MakeContext` reads the `authToken` cookie or an `x-auth-token` header and
nothing else; `backend/bearer_auth.go` translates `Authorization: Bearer` into
the latter for every request. Before that wrapper, a bearer-only client was
authenticated on login and upload and anonymous on all 107 procedures — the app
worked solely because `URLSession` replayed a cookie out of a jar the app does
not own.

**Do not depend on the cookie jar.** It is cleared by the system, it is
per-process, and both cookies are `Secure`, so a build that ever reaches the
server over plaintext loses its session silently rather than loudly. Send the
bearer header on every request and treat cookies as something the server may
also set.

### Public endpoints

Two things answer before authentication, and only two:

- `GET /api/mobile-version?platform=ios&appVersion=1.2.3` — the version gate
  (§7). Cached 300s. Returns 400 for anything that is not strict
  `major.minor.patch`.
- `GET /.well-known/apple-app-site-association` — universal links
  (`backend/universal_links.go`).

`/healthz` and `/readyz` are for the deploy, not for the app. Do not poll them.
`/recap/<token>` and `/f/<slug>` pages are for people without an account (§12,
Recap links and Family page); they are not universal links and the app never
fetches them.

---

## 2. Sessions

### The two tokens

| | Access token | Refresh token |
| --- | --- | --- |
| What | HS256 JWT, subject is the email address | 32-byte random, stored hashed |
| Lifetime | 24 hours (`setAuthJwtCookie`) | 30 days from **login**, not from last use |
| Sent as | `Authorization: Bearer <token>` | request body (§2.3), or cookie |
| Rotates | on every refresh | on every refresh |

The refresh lifetime is a hard ceiling. `refreshTokenLifetime` is inherited by
each successor rather than extended, so a session ends thirty days after the
login that started it however often it is refreshed. A user who opens the app
daily still signs in monthly. That is intended; do not report it as a bug.

### 2.1 Signing in

```http
POST /api/login
Content-Type: application/json

{"email": "a@example.com", "password": "…"}
```

```json
{
  "success": true,
  "token": "<access token>",
  "auth": {
    "id": 4,
    "name": "…",
    "email": "…",
    "isAdmin": false,
    "familyId": 2,
    "families": [{"id": 2, "name": "…", "role": 3, "isPrimary": true}]
  }
}
```

`auth.id` is the user id — not `userId`; the field has the short name and the
app has to match it. `auth.families` lists every family the caller belongs to
and what they may do in each, which is the only place multi-family membership
becomes visible to a client that has not asked for it. `role` is an **integer**,
not a string — `AccessLevel` is a Go `int` and marshals as one: 0 none, 1 view,
2 contribute, 3 admin.

The refresh token is **not** in that body. It arrives as `Set-Cookie:
refreshToken=…`, and a native client has to read it off that header and put it
in the Keychain. This is the one place the cookie is load-bearing for the app.

A failed login is `{"success": false, "error": "Invalid credentials"}` — the
same string for a wrong password, an unknown address, and an account that only
signs in with Google or Apple,
at the same cost in time. Do not try to distinguish them in the UI, and do not
say "no account with that address."

### 2.2 Signing in with Apple

`ASAuthorizationAppleIDProvider` hands the app an identity token. Post it and
get the same envelope §2.1 returns.

```http
POST /api/login/apple/token
Content-Type: application/json

{"idToken": "<credential.identityToken as UTF-8>",
 "name": "Ada Lovelace",
 "authorizationCode": "<credential.authorizationCode as UTF-8>"}
```

The server verifies the signature against Apple's published keys, requires the
issuer to be `https://appleid.apple.com`, and requires the audience to equal
`APPLE_IOS_CLIENT_ID` — the app's bundle ID. A token minted for any other
relying party is refused.

`authorizationCode` is what makes account deletion revoke the user's Apple
tokens, which App Store Review Guideline 5.1.1(v) requires. Send it on every
sign-in — unlike `name`, Apple issues one each time. The server spends it for a
refresh token and files that against the account; `/api/delete-account` later
posts it to Apple's `/auth/revoke`. Sign-in has already succeeded by then, so a
code that is missing, expired, or refused costs nothing but a log line, and the
field is optional for an older build that does not send one. Such an account
simply has no token to revoke until the user next signs in.

Two things about `name`:

- Apple releases `credential.fullName` **only in the response to the very first
  authorization**, and never again. Send it when you have it. The server uses it
  only when it is creating the account, so a later sign-in that omits it does
  not blank out the stored name.
- If the account is new and no name arrives, the server falls back to the local
  part of the address, or to a placeholder when the user chose "Hide My Email".
  The user can change it in settings.

The account is matched on the email in the token, the same key the password and
Google paths use. A user who picks "Hide My Email" gets a
`@privaterelay.appleid.com` address that is stable for this app — but it is a
*different* address than the one their Google or password account uses, so
signing in the two ways lands them in two separate accounts. There is nothing
the app can do about that; do not present them as one.

A failed verification is `{"success": false, "error": "Invalid Apple token"}`.

### 2.3 Refreshing

```http
POST /api/refresh
Content-Type: application/json

{"refreshToken": "<the one from the Keychain>"}
```

```json
{ "success": true, "token": "<new access token>", "refreshToken": "<successor>", "auth": {…} }
```

**`refreshToken` comes back in the body only because you sent it in the body.**
A browser refreshing by cookie does not get it, and must not: the cookie is
`HttpOnly` so that script cannot reach the value. If a request carries both, the
cookie wins — a stale value in a body must never displace the live session.

Store the successor before using the new access token. The old refresh token is
dead the moment this returns.

**Reuse ends the session.** Presenting a refresh token whose successor has
already been issued revokes the entire token family, and the response is a 401
that no retry recovers. There is a one-minute grace window for the genuine
concurrent case (two tabs, a resumed app), so a client that serializes its
refreshes never sees this. A client that fires two refreshes a minute apart with
the same token signs the user out.

### 2.4 Signing out

```http
POST /api/logout
{"refreshToken": "<the one you hold>", "deviceToken": "<APNs token>"}
```

Both fields are optional and both matter. Without `refreshToken` the server has
nothing to revoke and a working session outlives the sign-out for up to thirty
days. Without `deviceToken` the device keeps receiving push notifications for an
account that is no longer signed in on it.

Call this **while the session is still valid.** Clearing local state first
leaves nothing to authenticate with.

### 2.5 What invalidates a session out from under you

- A password change revokes every refresh token for the account.
- Account deletion removes sessions, refresh tokens, and device tokens.
- Refresh-token reuse revokes the family (§2.3).
- The 30-day ceiling.

All of these surface the same way: a 401 on refresh. The only correct response
is to clear local credentials and present the sign-in screen. Retrying is never
right.

---

## 3. Family scoping

Every procedure that touches family data resolves the acting family the same
way, through `ResolveActingFamily` (`backend/access.go`):

- **`familyId: 0` or absent means the caller's primary family.** This is the
  convention throughout, not a special case for one proc.
- A non-zero `familyId` is checked against the caller's memberships and links at
  the required access level. A caller reaching for a family they cannot see gets
  the same answer as one reaching for a family that does not exist.
- Requests naming an **existing record** carry no `familyId` at all. The record
  names its family; a second copy on the request could only disagree with it.

Access comes in four levels — none, view, contribute, admin — and crosses the
wire as the integers 0 through 3. Membership in a family grants admin. A
**family link** grants view and never more, so a linked household can read a
shared child's records and write nothing. If the app shows a write control for
linked content, the server refuses it and the user meets an error they cannot
act on; gate the control on the `role` in `auth.families` instead.

---

## 4. Errors

There are two envelopes, and the difference is not cosmetic.

### `/api/*` — JSON

```json
{
  "success": false,
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "That upload could not be read. Please try again.",
    "requestId": "a1b2c3d4e5f6",
    "timestamp": "2026-08-21T14:02:11Z",
    "request_path": "/api/upload-photo"
  }
}
```

| `code` | HTTP | What the app should do |
| --- | --- | --- |
| `AUTH_ERROR` | 401 | Refresh once; if that fails, sign out |
| `FORBIDDEN` | 403 | Show the message. Do not retry |
| `NOT_FOUND` | 404 | The record is gone, or was never visible. Drop it locally |
| `VALIDATION_ERROR` | 400 | Show the message against the field the user touched |
| `BAD_REQUEST` | 400 | A client bug. Log it |
| `CONFLICT` | 409 | State moved. Re-read, then let the user decide |
| `FILE_TOO_LARGE` | 400 | Message names the limit |
| `INVALID_FILE_TYPE` | 400 | Message names the allowed types |
| `RATE_LIMITED` | 429 | Honor `Retry-After`. Never retry sooner |
| `SERVICE_UNAVAILABLE` | 503 | A dependency is down. Retrying later may work |
| `INTERNAL_ERROR` | 500 | Show the reference code, offer support |

`message` is written for a user and is safe to display verbatim. There is no
second, more detailed field: `AppError.Details` is `json:"-"` and never crosses
the wire.

### `/rpc/*` — plain text, always 400

vbeam's `RespondError` writes `WriteHeader(400)` and then the error string. No
JSON, no `success: false`, no code, and **no 401 even for an auth failure**.

Consequences a client has to handle:

- **Status alone tells you nothing.** A 400 from a proc can be a validation
  failure, an authorization failure, or a missing record.
- **Match `"AuthFailure"` in the body** to detect an expired token on a proc
  call. It is one of four exact strings the server promises not to change
  (`publicErrors` in `backend/errors.go`):

  | Body | Means |
  | --- | --- |
  | `AuthFailure` | no valid token — refresh, then sign out |
  | `Access denied: record belongs to another family` | the record is not yours |
  | `User is not part of a family` | the account has no family yet |
  | `Face analysis is not available on this server` | an optional subsystem is off |
- **Some 400 bodies are finished sentences meant for the user.** The activities
  procedures in particular return things like *"That entry is not in the same
  season as this competition"*. Present a short, non-empty 400 body as-is rather
  than wrapping it in `Server error (400): …`.
- **Anything unexpected is already redacted.** `ProcError` replaces an
  unrecognized error with a fixed message plus `Reference: <12 hex chars>`. That
  code is in the server log. Surface it; it is the only thing support can act
  on.

Every response, both transports, carries `X-Request-Id`. Log it.

---

## 5. Dates and time zones

**The wire format for a timestamp is RFC 3339 with nanoseconds**, because Go's
`time.Time` marshals that way: `"2026-08-21T14:02:11.123456789Z"`. A strict
ISO-8601 decoder rejects fractional seconds. The app's decoder must accept
fractional, plain, and date-only forms.

**An absent date is year 1, not null.** Fields typed `time.Time` rather than
`*time.Time` — `Season.StartDate`, `Event.EndDate`, `Appearance.OccurredAt` —
marshal "not known yet" as `"0001-01-01T00:00:00Z"`. Check for it before
formatting or the UI prints *Jan 1, 1*.

**Date-only fields are `YYYY-MM-DD` strings**, parsed with `time.Parse`, which
yields UTC midnight.

**Record dates are calendar days, not instants.** `birthday`,
`measurementDate`, `milestoneDate`, and the activity `startDate`, `endDate` and
`occurredAt` always arrive as UTC midnight of the day they name. Read their UTC
year, month and day and never convert them to the device's zone.

**`photoDate` is the local wall-clock time of capture, labelled UTC.** An EXIF
`2024-07-04 21:30` arrives as `2024-07-04T21:30:00Z`. Its UTC components are the
day and time the photo was taken where it was taken. Do not convert it to the
device's zone either.

### The one that actually bites

Milestones (`AddMilestone`, `UpdateMilestone`), photo edits (`UpdatePhoto`),
`SuggestMilestonePhotos`, growth records (`AddGrowthData`, `AddCheckup`,
`UpdateGrowthData`) and historical interviews (`SaveHistoricalInterview`,
`ImportInterviews`) take a `recordTime`; `UpdatePhoto` without one leaves the
date alone. A growth record or historical interview accepts only an exact day
or an age in years or years and months, anchored on that same person, who needs
a full birthday, and is stored on the one day it names. `StartInterview` and
`UpdateInterview` take a `date` (`"YYYY-MM-DD"`), which is required.

**Send the device's local calendar day.** The server is not in the user's time
zone; it accepts a day up to tomorrow in UTC so a device east of UTC can send
its own today.

A photo upload takes an optional `recordTime` form field (JSON). Without one,
the photo is dated by its EXIF capture time, else by `photoDate`
(`"YYYY-MM-DD"`), else by the server's current UTC time; send the device's
local day as `photoDate` so a photo without EXIF still lands on the uploader's
day.

---

## 6. Pagination

`GetChatMessages` pages by offset. `ListFamilyPhotos` pages by cursor, and
`GetFamilyTimeline` windows by date.

### Chat: `GetChatMessages`

```json
{"familyId": 0, "limit": 50, "offset": 0}
```

- `limit` defaults to 100 and is clamped to 1–200. A value outside that range is
  silently replaced by the default rather than refused.
- **`offset` counts backwards from the newest message.** Offset 0 is the live
  end of the conversation; each further page is older.
- Because the pages are cut from the moving end, **a caller paging through
  history must keep its limit fixed**, and new messages arriving mid-scroll will
  shift page boundaries. Reconcile by message id, not by position.

### Photos: `ListFamilyPhotos`

```json
{"limit": 60, "cursor": "", "personIds": [3], "tagIds": [], "dateFrom": "2024-01-01", "dateTo": ""}
```

- Photos come **newest first by `photoDate`**, ties broken by id, in every mode.
- `limit` 0 (or absent) returns every match in one response, as older builds
  expect. Above 200 it is clamped to 200.
- `cursor` is opaque. Send back the `nextCursor` of the previous page, keeping
  the same filters. An empty `nextCursor` means the last page. The cursor is a
  position rather than an offset, so uploads mid-scroll don't shift or repeat
  pages. A malformed cursor is refused.
- `personIds` and `tagIds` each match a photo carrying **any** of the listed
  ids. Across the two fields, both must match. `personId` (singular) is the
  older one-person filter and still works.
- `dateFrom` / `dateTo` are inclusive `YYYY-MM-DD` dates, compared against the
  UTC day of `photoDate`. A reversed range is swapped, not refused.
- There is no total count.
- `placeKey` (from `ListPhotoPlaces`) keeps photos taken at that place. Only
  members of the owning family can match by place.
- `collapseSimilar: true` returns each group of near-duplicate photos once, as
  its best photo, with the other ids in that photo's `similar`.
- `query` switches to search: photos are ranked by fit to the text instead of
  by date, and `cursor`/`nextCursor` become offsets (`s60`, …), still opaque.
  First names of visible people in the query narrow to photos with all of them;
  they come back in `matchedPersonIds`. `searchMode` is `semantic`, or `text`
  when image search is down and only words were matched: each word of the
  query must start a word of the title, description, a tag or the place name.
  `collapseSimilar` is ignored while searching.

`GetPhoto` also returns `place` (null unless the caller belongs to the photo's
family, or the photo has no location) and `suggestions`, the pending suggested
tags a contributor can accept or reject with `AcceptTagSuggestions` /
`RejectTagSuggestions` (`{"ids": [...]}`). `GetTagSuggestions` groups every
pending suggestion by tag for a review screen. A rejected suggestion is never
made again.

Clients call a milestone a "moment": the API, routes and stored data keep the
`milestone` name, but every label a person reads says Moment.

A milestone's `category` is one of `development`, `behavior`, `health`,
`achievement`, `first`, `quote`, `artwork`, `other`. Artwork is something the
person made (a drawing, a painting, a craft), recorded as a milestone with the
photos of it attached; clients gather it on an Artwork tab. A quote's `description` is the exact
words, without quotation marks: the server drops marks typed around the whole
quote, and clients add them when displaying. `context` (where or why it was
said) is kept only for quotes; `AddMilestone` and `UpdateMilestone` clear it
for any other category, and an update without it clears it too.

Milestone entry can use three suggestion procs, all of which return an empty
answer rather than an error when the analysis daemon is down, except that text
opening with a double quotation mark is suggested as `quote` without it:
`SuggestMilestoneCategory` (`{description, personId}` → `{category}`),
`SuggestMilestonePhotos` (`{personId, description, recordTime, excludeIds}` →
`{photoIds, ranked}`; empty unless `recordTime` is an exact day), and `GetMilestoneMatches` (`{milestoneId}` → the same
milestone in other people's records, with their ages in months).

`GetPersonPhotoInsights` (`{personId}`) returns `growingUp` (one photo per
month under two, per year after, each with the person's face `box` when
known), `oftenWith` (people and photo counts), and `header` (a recent,
face-centred photo for people without a profile photo, or null).

### Timeline: `GetFamilyTimeline`

```json
{"from": "2024-01-01", "to": "2024-12-31", "skipMilestones": false, "skipPhotos": false}
```

- `from` / `to` (inclusive `YYYY-MM-DD`, UTC day) window the growth data,
  milestones and photos. Both empty returns the whole record, which is still
  what a full sync should send.
- The response's `years` lists every year that has an entry, newest first,
  **whatever the window**. That lets a client page year by year and draw a
  year index without loading the years first.
- `people` and `relations` are always complete. Only the per-person arrays are
  windowed, so merge windows per person by entry id.
- `skipMilestones` / `skipPhotos` send those arrays as `null`, the same as for
  a person whose scope the caller can't see.
- `includeActivities: true` fills `appearances`: each activity appearance in
  the window once, as `{detail, personIds}`, where `detail` is the same
  `AppearanceDetail` that `GetPersonSeason` returns and `personIds` are the
  visible people in the entry. An appearance with no `occurredAt` is dated by
  its event's start. Without the flag, `appearances` is an empty array.
- `includeUntaggedPhotos: true` fills `untaggedPhotos` with the photos in the
  window that have nobody tagged, from every household the caller is a member
  of (not linked households), and counts their years in `years`. Without the
  flag, or with `skipPhotos`, `untaggedPhotos` is an empty array.

Every other list proc returns the whole set: `ListPeople`,
`GetPersonMilestones`, `ListTags`. There is no cursor and no total count.

---

## 7. Version gate

```http
GET /api/mobile-version?platform=ios&appVersion=1.2.3
```

```json
{
  "status": "ok" | "update_available" | "update_required",
  "minimumVersion": "1.1.0",
  "latestVersion": "1.4.0",
  "updateUrl": "https://apps.apple.com/…",
  "updateMessage": "A newer version is required."
}
```

Deliberately pre-authentication, so a build too old to talk to the server finds
out before it shows a login form. Check it at launch, before auth.

- `appVersion` must be **exactly three decimal parts, with no prerelease or
  build metadata and no leading zeros** (`parseAppVersion`). `1.0`, `1.2.3-beta.1`
  and `1.01.0` are all 400s. `CFBundleShortVersionString` is what to send, so
  keep `MARKETING_VERSION` in that shape — a build number belongs in
  `CFBundleVersion`, which this endpoint never sees.
- `update_required` is a blocking screen. `updateUrl` is validated server-side
  to be https at `apps.apple.com`, `itunes.apple.com`, or
  `testflight.apple.com`, and a policy with no URL is refused outright, so the
  button always has somewhere to go. TestFlight is on that list precisely so a
  beta build can be forced forward before there is a store listing.
- An unconfigured platform, or a stored row that fails today's validation, comes
  back as `ok`. **Treat any failure of this call as `ok`.** A version gate that
  fails closed on a network error is an app that cannot start on a bad
  connection.

---

## 8. Photos

### Upload

```http
POST /api/upload-photo
Content-Type: multipart/form-data
```

| Field | Notes |
| --- | --- |
| `photo` | the file |
| `title`, `description` | trimmed |
| `recordTime`, `photoDate` | §5; both optional |
| `personIds` | a **JSON array in a form field**: `"[3,7]"` |
| `familyId` | omit or blank for the primary family |

Hard limits: 50 MiB per file, 52 MiB for the whole body
(`maxPhotoRequestBytes`), 10-minute read deadline. Downscale on the device
before sending; a phone camera original is close enough to the ceiling to fail
on a slow connection.

The response returns the created `Image` immediately. **Processing has not
happened yet** — derived sizes are generated by a background worker.

### Download

```
GET /api/photo/<id>[/<variant>]
```

Variants: `thumb`, `small`, `medium`, `large` (the default), `xlarge`,
`xxlarge`, `original`. Grids should ask for `thumb` or `small`. Format is
negotiated from `Accept`, so send one.

**Status is expressed in the response, not only in the DTO:**

| `Image.status` | What `/api/photo/<id>` returns |
| --- | --- |
| 0 — ready | the image |
| 1 — processing | a **200 with an SVG placeholder**, `Cache-Control: no-store` |
| 2 — failed | 404 |

A freshly uploaded photo therefore answers 200 with an SVG that is not the
photo. A client that caches that result never shows the real image. The `ETag`
includes the processing status — `"<id>-<variant>-<created>-<status>"` — so a
conditional request after processing completes returns fresh bytes rather than a
304. Revalidate rather than caching by URL alone, or poll `GetPhotoStatus`.

Photo responses are `Cache-Control: private, max-age=300, must-revalidate` plus
that ETag. Five
minutes of free reuse, then revalidate. Nothing else authenticated is cacheable:
`/api`, `/rpc` and `/internal` default to `no-store`.

### Video upload

A video is an `Image` with `mediaKind: 1` (`MediaVideo`). It is not sent to
`/api/upload-photo`; the bytes go to a URL the server hands out, which is on
the app or on a storage bucket depending on the server (production uses a
bucket, staging the app). The client contract is the same for both, so follow
it literally:

1. **`GetVideoSupport`** `{familyId?}` → `{enabled, reason, maxBytes,
   maxDurationSeconds, contentTypes}`. Video is off per family until an admin
   turns it on. When `enabled` is false, show `reason` and don't offer video.
   Check `maxBytes` before starting; `maxDurationSeconds` can only be checked on
   the device or by the server after upload.
2. **`BeginVideoUpload`** `{familyId?, personIds, filename, contentType, size,
   title, description, fallbackDate}` → `{uploadId, upload}`. `size` is the exact
   byte count you will send. `contentType` is `video/mp4`, `video/quicktime`, or
   `video/x-m4v`. `fallbackDate` is the local day (`YYYY-MM-DD`) used when the
   file carries no creation date. The server reserves the bytes against the
   family's quota here, so a full family is refused before anything is sent.
3. **Send the file** using `upload` exactly:
   `{url, method, headers, expiresAt}`. Use that method, set every header in
   `headers` and no others, and send exactly `size` bytes as the raw body (not
   multipart). **Do not attach the bearer token or cookies** — the URL carries
   its own authorization, and a bucket will reject unexpected credentials. A
   `url` that starts with `/` is relative to the API origin; anything else is
   absolute. Any 2xx means the bytes arrived. The URL works until `expiresAt`
   (six hours) and may be retried from the start until then.
4. **`CompleteVideoUpload`** `{uploadId}` → `{image}`. Returns the new row with
   `status: 1` (processing). Completion is idempotent: calling it again returns
   the same image rather than another row, so retry it freely after a timeout.
   `ErrVideoUploadMissing` means the bytes have not arrived — finish or retry
   step 3. `ErrVideoUploadExpired` means start again from step 2.
5. Optionally **`CancelVideoUpload`** `{uploadId}` when the user abandons it, which
   releases the reservation at once instead of when the session expires.

Unfinished sessions expire two hours after `BeginVideoUpload` (plus a short
grace for completion) and their bytes are deleted.

After completion the server checks the file (duration, container, codecs) and
prepares it for playback. Poll `GetPhotoStatus` as for photos. A video that is
rejected moves to `status: 2` with `processingError` set to a sentence that
can be shown as is.

### Video playback

Everywhere a photo appears, a video appears as its **poster**: `/api/photo/<id>/<variant>`
returns a still frame like any photo (`original` is 404 for a video). Show a
play badge from `mediaKind` and `durationMs`.

To play, call **`GetVideoPlayback`** `{id}` →
`{status, playbackUrl, mimeType, downloadUrl, originalFilename, expiresAt, processingError}`.

- `playbackUrl` is set only when `status` is 0. It is a progressive MP4 with
  its index at the front, so it streams and seeks with range requests. Hand it
  to the player as is, **without** the bearer token or cookies; a relative URL
  is relative to the API origin.
- `mimeType` carries the codecs (`video/mp4; codecs="hvc1.1.6.L93.B0, mp4a.40.2"`).
  iOS plays H.264 and HEVC; on other platforms treat a negative capability
  answer as "offer the download", not as an error.
- Links last six hours, long enough for a viewing session. When playback fails
  with a 403 (or after `expiresAt`), call `GetVideoPlayback` again and resume
  at the same position. Never store a link.
- `downloadUrl` is the untouched original, as uploaded. It is present when the
  original is still kept — including for a video whose processing failed —
  and absent for one that was rejected.

### Video clips

A clip is a named stretch of one video. It has no file of its own: play it
from the video's `playbackUrl`, holding the player to the clip's bounds. The
bounds are a convenience, not access control. Clips are never gallery items;
a client that ignores them still sees each video as one item.

A clip is `{id, familyId, sourceImageId, startMs, endMs, posterMs,
posterFocus, title, personIds, people, createdBy, createdByName, createdAt,
updatedAt, revision, thumbUrl, unplayable}`;
`createdByName` is who added it, for display. Times are whole milliseconds from
the start of the video; `endMs` is exclusive and `posterMs` lies in
`[startMs, endMs)`. An empty `title` means "show the time range". A clip has
no record time of its own; show its video's. `posterFocus` is `{x, y}` (each 0
to 1, from the poster's top left) or null: the point a cropped thumbnail of
the poster keeps in view. With null, show tall posters anchored at `y` 0.3 and
wide ones at 0.45.

`personIds` are the people in the clip, in the order they were tagged, and
`people` is the same list as `{id, name}` for display. Both are empty for an
untagged clip; tagging is optional. Deleting a person removes them from every
clip (advancing its `revision`), and merging people moves the clip to the
person merged into.

If the video is processed again and comes out shorter, clips are returned
trimmed to its new `durationMs` (with `posterMs` moved to the middle if the
trim left it outside). One left under 500 ms comes back with `unplayable`
true: list it, but don't play it. Nothing is deleted; editing it to bounds
that fit, or deleting it, works as usual.

**`ListVideoClips`** `{videoId}` → `{clips, people}`

- Needs view access to the video. Clips come in start order, ties by `id`.
- `people` are the choices for tagging: `{id, name, inCast, extended}` for
  everyone in the video's family. When the video is attached to a performance,
  that performance's cast comes first with `inCast` true, then the rest of the
  family, each part by name.
- A missing video, a photo, or one in another family is `ErrClipNotFound`.

**`CreateVideoClip`** `{videoId, startMs, endMs, posterMs, posterFocus, title,
personIds}` → `{clip}`

- Needs edit access to the video; view-only members get `ErrClipNotFound`.
- The video must be ready (`status` 0 with a playback file), else
  `ErrClipVideoNotReady`.
- `0 <= startMs`, `endMs - startMs >= 500`, `endMs <= durationMs`, and
  `posterMs` inside the clip. The title is trimmed, at most 120 characters.
  `posterFocus` may be left out; values outside 0 to 1 are clamped.
- Every person in `personIds` must belong to the video's family, else
  `ErrPersonNotFound`. Duplicates are dropped; the order is kept.
- Clips do not count toward the upload allowance.

**`UpdateVideoClip`** `{id, revision, startMs, endMs, posterMs, posterFocus,
title, personIds}` → `{clip}`

- Anyone with edit access to the video can edit any of its clips, whoever
  added them. The clip keeps its `id`, its video and `createdBy`; `revision`
  goes up by one.
- `revision` must be the one the client last read, else `ErrClipChanged`:
  offer to reload. Bounds, title and people are checked as on create.
- `personIds` replaces the clip's people; send `[]` to clear them. Leaving
  it out (or `null`) keeps them, so a build that doesn't know about people
  can still edit a clip without dropping its tags. `posterFocus` works the
  same way: leaving it out keeps the clip's focus.
- A missing clip, or one the caller cannot edit, is `ErrClipNotFound`.

**`DeleteVideoClip`** `{id, revision}` → `{}`

- Same access and `revision` rules as `UpdateVideoClip`. The video and its
  other clips are untouched.

Deleting a video (`DeletePhoto`) deletes its clips and their thumbnails with
it. Say how many go with it in the delete confirmation.

Gallery items (`PhotoWithPeople` from `ListFamilyPhotos`, `GetDashboard` and
`Search`) carry `clipCount` on videos that have clips; it is left out when
zero. Show it as an "N clips" badge.

A clip link is the video's page with the clip id:
`https://<host>/view-photo/<videoId>?clip=<clipId>`. It is a family link for
signed-in members, covered by the `/view-photo/*` universal link; open the
video with that clip selected, ready to play. If `ListVideoClips` for the
video has no clip with that id, show the usual not-found. There is no
public access to clips.

**Clip thumbnails.** The server grabs a JPEG at `posterMs` in the background
after a clip is saved or its `posterMs` changes. Until then `thumbUrl` is
empty: show a placeholder and pick it up on the next list. `thumbUrl`
(`/api/photo/<videoId>/clip/<clipId>/<posterMs>`) changes with the poster, so
it can be cached. Fetching it needs view access to the video; anything else is
404. Thumbnails do not count toward the upload allowance.

### Highlights

Highlights are the clips the family chose as the best of one person at one
event, or of the event itself, in the order they play. They are separate from
who a clip names: a clip can name three people and be in one person's
highlights, or only in the event's. Call the event's own set "the show's
highlights" (with the activity's word for the event) and a person's
"<name>'s highlights". One clip is never "a highlight".

A set is `{personId, name, revision, clips}`: `personId` 0 and an empty `name`
for the event's own set. `clips` are full clips as `ListVideoClips` returns
them (`createdByName` empty), in the set's order. A set that has never had
clips reads empty with `revision` 0; one emptied later keeps its `revision`,
so a revision is never reused for the same event and person.

**`GetEventHighlights`** `{eventId}` → `{eventId, show, people, clips}`

- Needs view access to the event; otherwise `ErrEventNotFound`.
- `show` is the event's own set. `people` has one set for each person on the
  roster of a routine performed at the event, by name, empty sets included.
- `clips` are the clips a set can hold: those on the family's videos attached
  to the event's performances, in show order (performance time, then the
  video's place on the performance, then start). Clips of videos attached to
  the event itself, failed videos and `unplayable` clips are not offered.
- A set only returns clips still in `clips`: a clip whose video was detached
  from the performance drops out of the read, and comes back if it's
  attached again.
- When the show's set is empty, offer the cast's sets combined, in `clips`
  order, as a starting point; saving it is an ordinary `SetHighlights`.

**`SetHighlights`** `{eventId, personId, revision, clipIds}` → `{highlights}`

- Replaces one set; `personId` 0 is the show's. `clipIds` is the whole set in
  play order; duplicates are dropped. Send `[]` to clear it.
- Needs edit access to the event; view-only members get `ErrEventNotFound`.
- `revision` must be the set's as last read (0 for none), else
  `ErrHighlightsChanged`: offer to reload. Each save advances it by one.
- Every clip must be in `GetEventHighlights`' `clips`, else
  `ErrHighlightClipNotHere`. A person must be in the event's cast, else
  `ErrHighlightPersonNotInCast`.

Deleting a clip, or its video, removes it from every set, advancing the set's
`revision` (a set it leaves empty reads empty, keeping that revision). Deleting a person or an event
deletes their sets. Merging people moves the source's sets to the person
merged into, adding its clips to the end of any set they already have.

### Saving every original

The Everything archive (`/api/archive?kind=everything`) carries every
video original under `videos/<file_name>`, next to the photos and
`data.json`. For a single video, use `downloadUrl` from `GetVideoPlayback`.
Exporting and importing archives is described in `docs/family-archive.md`.

---

## 9. Chat and the WebSocket

`wss://<host>/ws/chat`, authenticated like any other request — the bearer
header works, since the upgrade goes through `AuthenticateRequest`.

Frames are JSON: `{"type": "...", "payload": {...}, "timestamp": "..."}`.

| Type | Direction | Payload |
| --- | --- | --- |
| `new_message` | server → client | `{"message": ChatMessage}` |
| `delete_message` | server → client | `{"messageId": 12, "userId": 4}` |
| `user_typing` | both | `{"userId": 4, "userName": "…", "isTyping": true}` |
| `user_online` / `user_offline` | server → client | `{"userId": 4, "userName": "…", "isOnline": true}` |
| `heartbeat` | both | echoed back |
| `error` | server → client | `{"message": "…"}` |

Field names are camelCase, like every other JSON body the server emits. Frames
are capped at 64 KiB and the read deadline is 60 seconds, so **send a
`heartbeat` well inside that.** A WebSocket ping frame is not a substitute: the
server's liveness check is the JSON heartbeat.

Connections are closed with a Going Away frame during shutdown. That is a
redeploy, not an error — reconnect with backoff.

The socket is a delivery channel, not a source of truth. `GetChatMessages` is
authoritative; the socket saves a poll.

### Push

`backend/chat.go` queues a push for every new message, to every recipient. The
payload is versioned:

```json
{
  "aps": {"alert": {"title": "New message", "body": "…"}, "category": "chat_message", "badge": 1},
  "data": {
    "v": 1,
    "type": "chat_message",
    "record_id": 812,
    "destination": "/chat",
    "family_id": 2,
    "sender_id": 4,
    "sender_name": "…",
    "message_id": 812
  }
}
```

- `destination` is a site-relative path that matches the web route for the same
  content, and is claimed by the app-site association. Route on it; it is the
  field that will keep working as new event types are added.
- `message_id` repeats `record_id` for chat only, kept so an older build keeps
  routing. New code should read `record_id`.
- **The alert text obeys the recipient's preference.** With previews off, the
  title and body name nothing about the family — no sender, no content. Do not
  reconstruct the preview from `data`; the user turned it off.
- `badge` is always `1` and the server never sends a corrected count. Only the
  app can take the badge down.

---

## 10. Nullable fields

Optional values are `*T` with `omitempty`, which means **absent, not null**.
`rank`, `outOf`, `score`, `personId`. Decode with `decodeIfPresent`, encode with `encodeIfPresent`, and
do not substitute zero — the server distinguishes "no placement" from "first
place" precisely by presence.

Two update procs treat absence as an instruction rather than as silence:
`UpdateSeason` and `UpdateEvent` assign whatever their date parser returns, so
**omitting a date sets it to unknown.** Editors must always send the current
value, including the values the user did not touch.

Over-length text is **truncated, not refused**: 200 characters for a name, 100
for a label, 4000 for notes. A field that lets the user type 300 characters
quietly loses 100 of them. Enforce the caps in the UI.

Whole-set writes replace their whole set — `SetEntryRoster`,
`SetAppearanceResults`, `SetAppearancePhotos`, `SetEventPhotos`,
`UpdatePhotoTags`, `UpdateMilestoneTags`. Send the complete list every time; a
partial list is a deletion. `AddMilestone` and `UpdateMilestone` take the same
whole-set `tagIds` in the same transaction as the milestone; on update an absent
`tagIds` leaves the tags alone and `[]` clears them.

`CreateAppearance` and `UpdateAppearance` take an optional `matchup`
(`{round, opponent, outcome, scoreFor, scoreAgainst}`) for a head-to-head
round: a battle bracket or a tournament game. It is all-or-nothing like a
whole-set write. On update an absent `matchup` leaves the stored one alone,
and `{}` clears it, so a build that predates it never wipes one. `outcome` is
`""`, `"win"`, `"loss"` or `"draw"`; anything else fails. A score is 0–9999,
and `null` means no score was kept — a dance battle has an outcome and no
score. The fields come back flat on `Appearance`, `scoreFor` and
`scoreAgainst` omitted when absent.

`SaveAppearance` writes a whole performance in one transaction: the appearance
(created when `id` is 0, from `eventId` and `entryId`), its whole-set `results`
and its whole-set `photoIds`. On update `eventId` and `entryId` are ignored. If
any part is rejected nothing is written, so a results screen can save with one
call instead of chaining `CreateAppearance`, `SetAppearanceResults` and
`SetAppearancePhotos`.

Every performance view (`AppearanceView`, `AppearanceDetail`) carries `media`
next to `photoIds`: the same ids in the same order, each as
`{id, mediaKind, status}` (`mediaKind` 0 photo, 1 video; `status` 0 ready,
1 processing, 2 failed), so a share sheet can tell photos from videos without
loading each one. `GetEventDetail` and `SetEventPhotos` carry the same `media`
for the event's own photos.

`GetEventDetail` also returns the season around the event: `activity`,
`events` (by start date, then id) and `entries` (as `EntryView`, by name,
then id), the same lists `GetSeasonOverview` returns, so an event screen
does not need the overview's performances from every other event.
`appearances` are ordered by `occurredAt`, falling back to the event's start
date, then by id.

**Queued, offline-safe performance writes.** `SyncSaveAppearance` and
`SyncDeleteAppearance` are for writes a phone saves locally and sends later,
possibly more than once. Check `GetActivitySyncSupport` first: send queued
writes only when it reports the `mutationVersion` the app was built for (1).
An older server has no such proc; keep the queue and never fall back to
`SaveAppearance`.

- Every request carries a `mutationId` (letters, digits and dashes, at most
  64). It is scoped to the signed-in account and bound to the request: a retry
  must resend exactly the same payload under the same id, and a changed payload
  under an old id is refused with an error. A retry after a lost response
  answers `replayed` with the original `appearanceId` and `revision` instead of
  writing again, so a create never happens twice. Receipts are not expired.
- `Appearance.revision` advances on every change to a performance: its fields,
  results, photo associations, website edits, and people being removed or
  merged. Records from before revisions read as 0. An edit
  (`appearance.id` set) or a delete must send `expectedRevision`, the revision
  it was made against. The check is atomic with the write.
- The response is always a 200 with a `status`. `applied` and `replayed` return
  the resulting `revision`. `conflict` (the performance changed since
  `expectedRevision`) and `forbidden` (visible but view-only) return the server's
  current copy in `appearance`. `deleted` means it is gone, and so does any
  performance deleted along with its competition or routine. `notFound` means
  it isn't visible to this account. `invalid` returns a `code` (`date`,
  `parentMissing`, `entryNotInSeason`, `result`, `personNotOnEntry`, `matchup`,
  `photo`) and a `message`. Nothing is written for any status other than
  `applied`, and a refused request leaves no receipt, so a corrected retry can
  reuse its id.
- Errors (plain-text 400s) mean either a malformed request (`mutationId`,
  missing `expectedRevision`, a reused id) or `AuthFailure`. Anything else is
  transient: keep the write and retry later.
- A replay's `appearance` is the current copy, which may be newer than the
  replayed `revision` if something changed it since.

`AddCheckup` saves an optional `height` and `weight` (`{value, unit}`) against one
date in one transaction: both are stored or neither is. `AddGrowthData` still
saves a single measurement.

`Milestone` and `GrowthData` carry `createdBy`, the user id of the account that
added the record, taken from the session and never from the request. It is 0
for records from before it was kept, for imports whose recorder isn't a member
of the importing family, and for seeded data; show nothing for those rather
than guessing. Editing a record doesn't change it. `GetMilestone` and
`GetGrowthData` also return `recordedBy`, the account's name, but only to
members of the record's own family, and omit it when the account is gone. List
responses carry `createdBy` alone; resolve it against `ListFamilyMembers`.

---

## 11. Relationships

Only four edge kinds are ever stored — `RelationParent` (0), `RelationSibling`
(1), `RelationPartner` (2), `RelationFormerPartner` (3), as
`Relation{id, fromId, toId, kind}` (`backend/relation.go`). Drop an edge whose
kind you don't know rather than guessing or failing the sync. A parent edge is
directed, `fromId` being the parent; the other kinds are undirected and may
arrive either way round. Every other word the app shows — grandmother, cousin,
stepson, sister-in-law — is the server walking those edges, never something a
client derives.

Names reach as far as great-grandparents and great-grandchildren, great-aunts
and great-uncles, and grandnieces and grandnephews; anyone further out has no
label. When two names fit, the closer one is sent.

**Direction rides on the wire.** `AddPerson` and `AddRelation` take `stated`
(`StatedRelation`: none 0, child 1, parent 2, sibling 3, partner 4, former
partner 5), which names what the *new or subject* person is to `anchorId`. The
server picks the edge and its direction from that, so the client never has to
decide which way round it was said.

**Two people are partners or former partners, never both.** To change one to the
other, call `AddRelation` for the same pair with the other `stated`; there is no
need to remove first. The edge keeps its `id` and changes `kind`, so update a
cached edge even when its `id` is already known.

A former partner is labelled "former husband", "former wife" or "former partner"
and gets the `extended` group from `GetRelationLabels`. No step or in-law label
passes through them. Parent edges are untouched, so shared children keep both
parents.

### Reading a person's relationships

`GetPersonRelations` answers with `RelationView{id, personId, personName, label,
stored}`.

- **`stored: false` means the row is implied**, worked out from the edges rather
  than typed by anyone: the siblings that follow from a shared parent, a
  grandmother two parent edges up. Implied rows carry **`id: 0`** — they have no
  stored row to point at.
- A client must therefore **split the list on `stored` before rendering**, show
  implied rows without a remove control, and **never key a list by `id`**, since
  every implied row shares 0. Key implied rows by `personId`.
- `RemoveRelation` only ever takes the `id` of a stored row. Sending 0 answers
  `success: false` with "That relationship no longer exists" — an HTTP 200, not
  an error status.

### Stating one relation against several people

`AddPerson` and `AddRelation` both take `additionalAnchorIds: []int` — the same
stated relation against more people in one write, so "child of Steven and Ruth"
is a single call rather than one save per parent. Ids that are 0, the subject
itself, repeated within the call, or already stored are skipped, so a client may
send its whole candidate list. An id naming somebody the caller cannot see
fails the **whole** call with `ErrPersonNotFound` and commits nothing, not even
the primary anchor — so send only ids that came from the same response as the
people themselves.

Nothing is inferred from a partner. Treating a partner's child as your own would
be silent and unrefusable, and the step-family case is exactly where it is
wrong; every edge stays stated and removable. The suggestions worth offering are
therefore the client's to compose: a child's other parent (the anchor's
partners, worth preselecting when there is exactly one, then their former
partners, never preselected), and the anchor's
siblings for a stated parent or sibling. `frontend/lib/relations.ts` is the
reference implementation.

Sibling edges are **not transitive** — A–B and B–C does not make A–C, because
half-siblings break it. That is why the co-anchor list exists.

### Getting the whole graph

`ListPeople` and `GetFamilyTimeline` both return `relations`: the stored edges
**among the people that response carries**, deduplicated by id. Edges to anyone
the caller cannot see are omitted, so a client can treat every `fromId` and
`toId` as resolvable against the people in the same response. A client syncing
through `GetFamilyTimeline` alone gets the graph without a second call.

### Who a family tree can't reach

`GetRelationLabels` can name someone no visible edge leads to, such as a cousin
shared without the aunt between you. A tree centered on one person lists them
from `ListPeople` and that person's labels, skipping the centered person and
anyone a chain of visible edges connects to them:

- **Also related:** has a label for the centered person. Show the label and
  nothing about why no line is drawn: that would reveal a hidden relative.
- **Not connected yet:** no visible edge to anyone, no label for the centered
  person, and no `relationship` of their own. A contributor in that person's
  household can link them with `AddRelation`.

`offTree` in `frontend/lib/familyTree.ts` is the reference.

### Immediate and extended family

Each household chooses which people appear by default: **immediate** people do,
**extended** people don't. The choice never limits access and never follows
from relationships.

Every `Person` in `ListPeople`, `GetDashboard`, `GetFamilyTimeline`,
`GetPerson`, `AddPerson`, `UpdatePerson`, `MergePeople`, `GetFamilyInterviews`,
`GetFaceReview` and `GetPhotoFaces`, and every choice in `ListVideoClips`,
carries `extended`, already resolved for the signed-in user. The primary
household's choice wins for anyone on its roster; anyone else is immediate if
any other household the user belongs to has them as immediate. These responses
still return everyone. A server that predates the field omits it: treat absent
as `false`. Elsewhere, such as the people on a photo, `extended` isn't filled
in; look the person up in the roster by id.

**`ListHouseholdPeople`** `{}` → `{households: [{familyId, name, personIds,
extendedIds}]}` gives each household's own choice, for every household the user
belongs to, primary first. `personIds` is the whole roster, people shared in by
linked households included, and `extendedIds` is a subset of it.

**`AddPerson`** takes an optional `extended`: the new person's group in the
household they are added to. Absent means `false`, immediate, so older clients
keep working. Anyone who can add a person (**contribute**) can set it, but
moving them afterwards needs `SetPeopleExtended`. Preselect extended when the
form is opened from the extended list and immediate everywhere else, and never
change it because of the relation being stated. `UpdatePerson` doesn't take it.

**`SetPeopleExtended`** `{familyId, personIds, extended}` → `{household}`

- Moves one person or many into extended (`true`) or immediate (`false`) family
  in one household, and returns that household as `ListHouseholdPeople` would.
  `familyId` 0 means the primary household.
- Needs **admin** in that household. That covers people a linked household has
  shared into it, and changes nothing in the household that shared them.
- All or nothing: an id that isn't on the household's roster fails the call
  with "That person is not on this family's roster". People already in the
  requested group are fine to send.
- The roster's `extended` can stay as it was after a successful call, when the
  user's primary household says otherwise. Reload the roster, and cached
  dashboards, rather than deriving it.

**`AcceptFamilyLink`** `{id, showOnHome}` → `{success, error, link}`

- `showOnHome` answers "Show people they share on your Home?"; preselect yes.
  People shared through the link later arrive immediate (`true`) or extended
  (`false`) in the receiving household. Nobody already on its roster moves.
- Optional. Without it a newly accepted link counts as yes, and accepting a link
  again keeps the earlier answer.
- Needs **admin** in the receiving household, so the sharing household can't
  answer. No response returns the answer; each person's group is in
  `ListHouseholdPeople`.

### Pregnancy

`isPregnancy` is on `AddPersonRequest` and `UpdatePersonRequest`, and
`UpdatePerson` **assigns it unconditionally** (`backend/person.go`), the way
`UpdateSeason` assigns dates. An editor that omits the field decodes as `false`
and silently clears the flag off an unborn baby. Always send the current value.

An unborn record keeps its age in weeks even past the due date — 41 weeks, not a
day old — so the flag is not something to derive from the date. The web offers
the checkbox only when the record is already flagged or the date is in the
future, which is the rule a client should mirror rather than showing it against
every adult.

### Birth dates

`Person.statedBirth` is the birth date as exactly as the family knows it:
`{kind, value}` (`backend/stated_date.go`).

| `kind` | `value` |
| --- | --- |
| `"day"` | `"1950-05-03"` |
| `"month"` | `"1950-05"` |
| `"year"`, `"around"` | `"1950"` |
| `"unknown"` | `""` |

`birthday` is set only when `kind` is `"day"`. Otherwise it is year 0001, as any
missing date is, and no screen should read a day from it. `age` counts from the
first of the month for a month (`"about "` in front below two years), and is
`""` for a year, around a year or unknown. Show "Born 1950" for a year or around
a year, and nothing for unknown.

`AddPersonRequest` and `UpdatePersonRequest` take an optional `statedBirth`,
which replaces `birthdate`. It can't be in the future, and someone flagged
`isPregnancy` needs a `"day"`, their due date.

**A client that omits `statedBirth` can't damage an incomplete birth date.**
`UpdatePerson` then keeps a stored birth date that isn't a full date and ignores
`birthdate`, whatever it is, even blank. For everyone else `birthdate` works as
it always has. Send `statedBirth` as soon as a build can edit it.

Making a full birthday less exact leaves measurements taken that day where they
are, as ordinary measurements.

**An age on a photo or moment** is exact only when the birth date allows it.
For a record on one exact day, count from the earliest day `statedBirth` allows:

| `kind`               | Shown                                                                      |
| -------------------- | -------------------------------------------------------------------------- |
| `"day"`              | `5 yr 2 mo`                                                                |
| `"month"`            | the same from two years up, `about 15 mo` below, `under 1 mo` in the first |
| `"year"`, `"around"` | `about 7`, `under 1` in the first year                                     |
| `"unknown"`          | nothing                                                                    |

Show nothing for a record before the earliest day, or for someone flagged
`isPregnancy`. An approximate record keeps its own wording and has no age.
`frontend/lib/recordAge.ts` is the reference.

**A photo or moment dated by age** (`basis: "age"`) resolves from any birth date
but unknown. `start` is the age counted from the earliest day of birth and `end`
from the latest, so age 7 for someone born in 1950 is `1957-01-01` to
`1958-12-31`, `end` excluded. Around a year resolves like that year with
`recordTime.rangeEstimated` true: the range is an estimate, though the family
stated the age plainly (`estimated` is still theirs). Correcting the birth date
re-resolves these records; refetch them after `UpdatePerson`. The shared cases are
in `frontend/lib/recordTimeFixtures.json`, where `birth` is a `statedBirth` and
`birthday` is shorthand for a full one.

Growth records and historical interviews by age still need a full birthday and
are refused with "Add a full birthday to date this by age".

`MergePeople` keeps the target's birth date unless it is `"unknown"` and the
source's isn't. The target then takes the source's `statedBirth`, `birthday` and
`isPregnancy`, and records dated by the target's age are placed again.

### Deaths

`Person.died` marks someone who has died, and `Person.statedDeath` is the date,
in the same `{kind, value}` forms as `statedBirth`. It is `"unknown"` with
`died: true` when the family doesn't know when, and always `"unknown"` with
`died: false`. Everyone who can see the person gets both, linked households
included.

`AddPersonRequest` and `UpdatePersonRequest` take optional `died` and
`statedDeath`. **Absence leaves the stored value alone**, so a build that
predates them never clears a mark. `died: false` clears the date too, and a
`statedDeath` for someone not marked as died is ignored. The date can't be in
the future or wholly before the birth date, and someone flagged `isPregnancy`
can't be marked.

- `age` is the age at death: `"73 years"`, `"about 73 years"` when the dates
  leave a year's doubt, or `""` if either date is unknown or a small child's age
  can't be told. Don't show it as a current age. Show the years known instead,
  `1931–2004`; the web says "Born 1931, has died", "Died 2004" or "Has died"
  when one or both are missing.
- A record dated after the last day `statedDeath` allows has no age. Server
  ages there are `-1`, as without a birthday. With an unknown death date, ages
  on records stay.
- `GetDashboard` has no birthday, measuring or interview nudges for them, and
  `GetFamilyInterviews` never marks them `due`. They can't be claimed by invite.
  The public family page gives no age, without publishing again.
- `MergePeople` keeps the target's death. If it has none, or has no date for it,
  the target takes the source's. A date that would put the death before the birth
  is left out.
- Everything else is unchanged: `extended`, permissions, records, tagging,
  memories and On This Day. Birthdays shown in a history stop at the death.

### Birth details

`AddPersonRequest` and `UpdatePersonRequest` take optional `birthTime`
(`"HH:MM"`, 24-hour, wall clock where the baby was born), `birthPlace` (free
text, at most 200 characters), `birthWeight` and `birthLength` (`{value,
unit}`, the same units as `AddCheckup`). Unlike `isPregnancy`, **absence leaves
the stored value alone**, so a build that predates them never clears one. `""`
clears a time or place, and `{value: 0}` removes a measurement.

`Person` returns `birthTime` and `birthPlace`. The weight and length are not on
`Person`: they are ordinary growth records dated on the birthday, so they come
back in `growthData` and appear on every growth chart at day zero. Editing or
deleting one of those records from a growth screen edits the birth measurement.
Correcting one full birthday to another moves every growth record on the old birthday to the
new one. Someone still flagged `isPregnancy` gets no birth details; the fields
are ignored. Without a full birthday only `birthPlace` is used.

---

## 12. Overviews: Home, Same age, open events

Three read-only aggregates the redesigned clients render. The server decides
what is in them — which nudges exist, which events are open, which records
count as "at this age" — and a client renders the answer rather than deriving
it. None of them writes, so none belongs in an offline queue; cache the last
good response and show it, marked stale, when offline.

All three take the **device's** calendar day as `today` (`YYYY-MM-DD`). The
server's own date is a UTC day and can be a day off from the family's (§5). An
unparseable or empty `today` falls back to the server's UTC day.

### `GetDashboard`

```json
{"today": "2026-09-27"}
```

```json
{
  "today": "2026-09-27",
  "people": [Person], "relations": [Relation], "canChoosePeople": true,
  "nudges": [{"kind": "birthday", "key": "birthday:4:2026", "text": "Mia turns 10 tomorrow", "personId": 4, "count": 0}],
  "seasons": [{"season": SeasonSummary, "activityName": "Dance", "event": EventSummary | null, "eventTiming": "now", "canAddResults": true}],
  "onThisDay": [{"yearsAgo": 1, "photos": [Image], "milestones": [Milestone]}],
  "recent": {"from": "2026-09-14", "photos": [PhotoWithPeople], "milestones": [Milestone], "growth": [GrowthData]}
}
```

- `today` echoes the day answered for. A cached dashboard whose `today` is not
  the device's today is stale in the ways that matter: birthdays and open events.
- `people` is the full roster, each marked with `extended`, so names on group
  photos resolve. Show only immediate people in Home's strip and in anything a
  client derives from the roster for Home, such as birthdays, and end the strip
  with a "More family" link to the People screen.
- If nobody is immediate, show a "Choose who appears here" card in place of the
  strip when `canChoosePeople` is true (the caller is an admin of a household
  with people in it), and the plain "More family" link otherwise. A server that
  predates the field omits it: treat absent as `false`.
- **What belongs on Home.** The server has already applied the household's
  choice, before counting or limiting. `recent` and `onThisDay` hold records
  with at least one immediate person on them, so a group photo can include
  extended people. A photo or video with nobody tagged is judged by the people
  of the moments, performances and events it is attached to, and is shown when
  there are none. Every nudge
  about a person is about an immediate one, and `faces` counts only photos that
  belong on Home, so it can be lower than the count on the review screen.
  `seasons` leaves out a season whose routines have dancers but no immediate
  one; it is still under Activities. Nothing is hidden from the photo library,
  History or Search. Refetch after `SetPeopleExtended`.
- `nudges` are ordered by priority. `kind` is `"measure"`, `"birthday"` or
  `"faces"` today; render `text` for any kind, including ones added later.
  `key` is stable per occurrence (`measure:<personId>:<lastDay>`,
  `birthday:<personId>:<year>`, `birthday:<personId>:<year>:today`,
  `faces:<count>`), which is what a client remembers when a nudge is dismissed.
  The birthday-day banner has its own key so dismissing an advance reminder
  does not hide the celebration. Dismissals are per device.
- `seasons` are the seasons in progress today that belong on Home, oldest start first. `event` is
  the one running today, else the next, else the last, with `eventTiming`
  `"now"`, `"next"` or `"last"`; it is `null` for a season with no events.
  `canAddResults` is true when the caller can contribute and the event is in
  its results window (running, or ended within three days).
- `onThisDay` has one entry per year back (up to 30) with anything within two
  days of today's date that year; years with nothing are left out.
- `recent` covers the last 14 days including today; `from` is its first day.
  Photos are capped at 120.

### `GetMemories`

```json
{"today": "2026-09-27", "seed": 7, "seen": ["m12"], "limit": 12, "kinds": [], "personId": 0, "recentlyAdded": true, "home": true}
```

→ `{"memories": [Memory], "recentlyAdded": [Memory]}`

- Home's featured memory comes from `memories`, and "recently added" from
  `recentlyAdded`, which is empty unless asked for.
- `home: true` applies the household's choice to both lists, by the same rule
  as `GetDashboard`'s `recent`, before picking and limiting. Photos with nobody
  tagged are never memories of their own, with or without `home`.
- Leave `home` out, or send `false`, everywhere else, such as Explore: the
  results then include extended people, as they did before the field existed.
  A server that predates the field ignores it and returns everyone.
- Refetch Home's memories after `SetPeopleExtended`.

### `ListOpenEvents`

```json
{"today": "2026-09-27"}
```

```json
{"events": [{"event": EventSummary, "activityName": "Dance"}]}
```

Events whose results can be entered now — running today, or ended within the
last three days — in families the caller can contribute to, newest first. The
add sheet offers the first two as Result shortcuts.

### `GetSameAge`

```json
{"ageMonths": 40, "fromPersonId": 7, "today": "2026-09-27", "immediateOnly": true}
```

```json
{
  "ageMonths": 40, "fromPersonId": 7, "maxAgeMonths": 120, "peopleCount": 4, "moreFamilyCount": 2,
  "rows": [{"person": Person, "date": "2019-12-04T00:00:00Z", "height": GrowthData | null, "weight": GrowthData | null, "milestones": [Milestone], "photoIds": [1, 2]}]
}
```

- `ageMonths` **null** starts from `fromPersonId`'s current age, or — with no
  person — the youngest own child's. `0` is birth, not "unset". Outside
  0–1200 the call fails.
- The response names the age and anchor it settled on. `maxAgeMonths` is the
  oldest age anyone has reached, which is as far as stepping older goes.
- One row per person who has reached the age, anchor first, linked households
  included. Pregnancies and people without a birthday are never rows.
- `immediateOnly: true` compares immediate people, plus `fromPersonId` even
  when they are extended. It applies to the rows, `peopleCount`,
  `maxAgeMonths`, the default person and age, and the `availableAges` and
  `portraitAges` that `includeAvailableAges` asks for. If nobody immediate can
  be compared, everyone is. Leave it out, or send `false`, to compare everyone,
  as before the field existed.
- `moreFamilyCount` is how many people `immediateOnly` leaves out, the same
  whether or not it was sent. Offer **More family** when it is above zero. When
  switching, ask for the ages again and send the `fromPersonId` the screen was
  opened with, not the one the response settled on, which may be an extended
  person nobody chose.
- Photos and milestones count within half an age step either side of the day
  the person reached the age; height and weight are the nearest within a
  whole step. The step is a month under two, three months to six, six after.

### `Search`

One search across the family, for the search screen. It is safe to call on
every keystroke: an empty query returns empty groups, not an error.

```json
{"query": "ada at 2 park", "ignore": ["tag"], "limit": 20}
```

```json
{
  "query": "ada at 2 park",
  "understood": {"personIds": [3], "ageFromMonth": 24, "ageToMonth": 36, "ageLabel": "age 2", "year": 0, "month": 0, "category": "", "tagIds": [], "text": "park"},
  "people": [Person], "moments": [Milestone], "momentCount": 41, "interviews": [Interview],
  "photos": [PhotoWithPeople], "morePhotos": true,
  "tags": [Tag], "places": [PhotoPlace],
  "activities": [{"kind": "event", "id": 9, "name": "Nuvo Nashville", "detail": "Music City Center", "date": "2026-02-07T00:00:00Z"}],
  "books": [BookSummary],
  "searchMode": "semantic"
}
```

- `understood` is what the server read out of the query: people (first or full
  name, possessive, or a relationship label such as "grandma" that fits one
  person), an age (`at 2`, `2yo`, `18 months`, `newborn`, `baby`), a year or
  month, a moment category (`quotes`, `artwork`), and exact tag names. A bare
  number is an age only when a person is named and it is under 25. What is
  left over is `text`. Show each piece as a removable chip. Removing one sends
  the same query again with its kind in `ignore` (`person`, `age`, `date`,
  `category`, `tag`), and the words go back into `text`.
- A tag name is recognised (its tag leads `tags`) but its words stay in
  `text`, so it matches things tagged with it or mentioning it. The other
  understood pieces are hard filters on moments and photos. A moment
  matches a named person if it belongs to any of them. A photo must show
  someone from each name mentioned (a first name two people share counts as
  either). An age is measured from the moment's person, or for a photo from a
  named person in it (anyone tagged when no one is named).
- Text matches word prefixes, every word required, ignoring case and accents
  (`walk` finds "Walked", `cafe` finds "café"). Moments also match by meaning,
  and photos by content, when the analysis daemon is up. `searchMode` is
  `text` when it was down and only words were matched.
- Moments: word matches in the description first, then other word matches
  (context, category, tags), each newest first, then moments close in meaning.
  With no text left, every moment passing the filters, newest first.
  `momentCount` is the total; `limit` (default 20, at most 100) pages only
  this group. `interviews` carries the interviews of any answers, for folding.
- Photos: at most 12, `morePhotos` when there are more. "See all" is
  `ListFamilyPhotos` with the same query.
- People (at most 8) are the understood people first, then anyone whose name
  or relationship label starts with the text. Tags, places, activities and
  books (at most 6 each) match `text` by name only. Places include the
  family's named places and the cities its photos were taken in, for members
  of the owning family only. `activities` mixes `kind` `activity`, `season`
  and `event`: activities by name, then seasons and events newest first.
- Groups are always present; empty ones are `[]`. Clients render them in a
  fixed order (People, Moments, Photos, Tags, Places, Activities, Books) and
  hide empty ones.

### Recap links

A recap link is an account-free page at `/recap/<token>` showing one
competition recap. It serves a snapshot, so later edits to the event never
reach it.

- `CreateRecapLink { eventId, expiresInDays, recap }` needs contribute access to
  the event's family. `recap` is the share preview as built for the attachment
  and copy text, with nulls sent as `""`. Each routine carries its `entryId` and
  each performance its `appearanceId` and current `revision`. The server
  refuses an id from another event or season and a repeated routine or
  performance. It also refuses a revision that has moved on ("These results
  changed since you opened them…"), so publish only from synced results.
  `expiresInDays` is 0 (until turned off) to 365; 20 links per event.
- Each performance may also send `mediaIds`, the photos and videos the sender
  left ticked (all of the performance's media by default; leave out failed
  ones). An id that is no longer attached to that performance, failed, deleted
  or repeated is skipped, since the sender's screen may be out of date; another
  family's media is refused with "That recap includes a photo or video that
  isn't in this event". A video still processing is accepted. An empty or
  missing list sends the performance text-only.
- The recap chooses which highlights (see Highlights) to include:
  `includesShowHighlights` for the show's, and `highlightPersonIds` for the
  cast members whose highlights to include. Offer every non-empty set, ticked.
  When names are hidden, `highlightPersonIds` is ignored and only the show's
  highlights are carried. When the link is made, the server copies each
  included set's clips in the set's order, limited to clips of the included
  performances' videos and to the cast of the included routines, freezing each clip's bounds,
  poster, title and framing, so later curating and clip edits don't reach the
  link, and renders each stretch into its own file. A clip no longer allowed
  in the event's highlights is skipped, and a set left empty isn't carried. A
  person not in the included routines' cast is ignored. Older apps that send neither
  field create links without highlights.
- The recap itself may send `mediaIds` for the event's own photos and videos
  (team photo, venue), ticked by default like a performance's. Each must be
  attached to this event; it is skipped or refused the same way.
- The recap may send `previewMediaId`, the picture shown when the link is
  posted on social media, or 0 for "No image". Default it to the first ticked
  photo (event media first, then performances in order; a photo still
  processing counts), else the first ticked video that is ready; with neither,
  0. It must be one of the ticked items, and a video must be ready (it has no
  poster before then); anything else is refused with "Choose a preview picture
  from the photos and videos in the link". A preview whose item was skipped
  becomes 0.
- Instead of `previewMediaId`, the recap may send `previewClipId`: a clip in
  one of the included highlights, whose poster as frozen into the link becomes
  the preview. Offer those clips of ready videos that have a poster, after the
  photos and videos. Sending both, a clip that isn't the family's, or an
  included clip whose video isn't ready, is refused with the same error. A
  family clip outside the included highlights becomes 0, as older apps still
  send a picked clip and a set may change while the dialog is open. Older
  apps that send neither keep working.
- The recap may also send how the page is presented. All of it is optional,
  and older apps that send none of it get the defaults:
  - `coverFocus` `{x, y}`: the point of the preview picture that the page's
    cropped cover keeps in view. It is ignored when there is no preview.
  - `showsPortraits`: when names are shown, also show each named cast
    member's profile photo, if it is one the family page would show (a ready
    photo of the person, in the family). It is false by default and ignored
    without names.
- `PreviewRecapLink { eventId, recap }` takes the same `recap` and the same
  access as `CreateRecapLink`. It returns `{recap}`, the page as a recipient
  would see it, with media at signed-in `/api/photo/…` addresses. It stores
  nothing and makes no link. Clips show their posters but don't play.
- The `/recap/<token>` page is served
  with the event name and, unless there is no preview, an `og:image` at
  `/recap/<token>/preview`: a resized copy of the photo, the video's poster or
  the clip's frozen poster, served only while the link is live and the item is
  ready. If that item later drops out (for a clip: the clip or its video is
  deleted, or its video is taken off the performance), the link shows no
  picture rather than another one.
- The response's `url` holds the only copy of the token. The server stores a
  hash, so neither `ListRecapLinks` nor anything else can return the URL again.
- `GetRecap { token }` answers without signing in. It is what the `/recap/`
  web page calls, and the app has no use for it. Unknown, expired and revoked
  tokens all get the same "This link isn't available". Each performance comes
  back with `kind` (the activity's kind, such as "dance" or "theater", for
  styling) and `people`. Each performance comes
  back with `media`, a list of `{kind, url, index, status, width, height,
  focus}` for picked media still on
  their performance: ready photos (`kind: "photo"`, no `status`) and videos
  (`kind: "video"`, `status` "ready" or "processing"). Anything deleted or taken
  off its performance drops out. `url` is `/recap/<token>/media/<n>`: a
  resized copy of the photo or of the video's poster (404 while processing),
  served only while the link is live, and never carrying a family media id.
  It is the xlarge copy; add `?size=medium` for a thumbnail. `index` is the
  item's `<n>`, which `GetRecapVideoPlayback` takes.
  The recap's own `media` holds the event's picked photos and videos, shown
  above the routines; they drop out the same way when deleted or taken off the
  event. `width` and `height` are the item's pixel size (0 if unknown), so a
  page can lay out tall pictures before they load. `focus` is the sender's
  `coverFocus`, and is set only on the `cover`.
  `people` lists the cast members whose profile photo the link shows, as
  `{name, portrait, cropX, cropY, cropScale}`, always a list. It is empty
  unless the sender chose `showsPortraits`. `portrait` is
  `/recap/<token>/media/people/<n>?size=medium`. That address serves only the
  medium copy, only while the link is live, and only while the photo is still
  that person's profile photo and one the family page would show. Every other
  case gets the same 404. The crop fields frame it as the profile does.
  The recap's `highlights` holds the show's highlights as `{index, url, title,
  status, names, durationMs, width, height, focus}`, in the order
  they play; the page's Watch button fronts the first one ready to play. `peopleHighlights` holds each included person's highlights as
  `{name, highlights}`, by name, with items of the same shape; a person whose
  clips have all dropped out is left off. Both are always lists. A clip in
  more than one set has the same `index` in each. `title` is the clip's title when the link was made (may be
  empty), `names` the people tagged on the clip then, limited to the cast of
  the routines the recap includes (always a list; empty when the sender hid
  names, and for links made before names were kept), `status` is "ready" or "processing" (the clip's own file is still
  being made), and `url` is `/recap/<token>/media/highlights/<index>`, the
  clip's poster as it was when the link was made: a still rendered with the
  clip's file, and until that is ready the clip's current poster if it hasn't
  moved since (404 otherwise). A highlight
  drops out when its clip or video is deleted, its video is taken off the
  performance, or its file couldn't be made. Links made before highlights
  were copied from the event's sets have empty lists. `durationMs` is the clip's length. `width` and `height` are its
  video's size when the link was made (0 for older links). `focus` is its
  poster focus then.
- `GetRecapVideoPlayback { token, index }` answers without signing in, for the
  video at `/recap/<token>/media/<index>`. It returns `{status, playbackUrl,
  mimeType, expiresAt}`: a signed address to the playback copy only (no
  download, no original) that lasts 15 minutes (never past the link's own
  expiry), or an empty `playbackUrl` while
  processing. Ask again once `expiresAt` passes. The family's video setting
  doesn't apply. A dead link, or an index that isn't a live video, gets "This
  link isn't available".
- `GetRecapHighlightPlayback { token, index }` is the same for the highlight at
  `/recap/<token>/media/highlights/<index>`. It signs only the clip's own
  rendered file, never its video's, and returns an empty `playbackUrl` while
  that file is being made.
- `ListRecapLinks { eventId }` returns the event's links, newest first, expired
  ones included with `expired: true`. `RevokeRecapLink { id }` deletes one. It
  is allowed for the link's creator or a family admin, as `canRevoke` says.
  Deleting the event deletes its links.

### Family page

A family can publish one public page at `/f/<slug>`: a title, an intro, chosen
people and up to 6 photos. Like a recap it is a snapshot; editing a person
changes nothing until the page is published again. Taking someone off the
roster or deleting a photo drops them from it right away.

- `GetFamilyPageSettings { familyId }` needs contribute access (0 means the
  primary family). It returns what is published, or defaults if nothing is,
  plus `people`: the roster with each person's `ageYears` (null for
  pregnancies, anyone without a full birthday and anyone who has died) and usable profile photo. `canEdit` is
  true for admins.
- `PublishFamilyPage { familyId, settings }` and `UnpublishFamilyPage
  { familyId }` need admin access, and both return the same view. The slug is 3
  to 40 lowercase letters, digits and single hyphens, is unique across the
  install, and can't be a reserved word. Members are roster people at most
  once (20 at most). A blank shown name becomes the person's first name.
  `showAge` publishes a whole-years age and never the birth date. The
  age disappears, without publishing again, once the person no longer has a full
  birthday or is marked as having died. Photos must be
  finished, non-video images owned by this family. Publishing again replaces
  the snapshot, and a new slug frees the old one at once. Unpublishing deletes
  the page.
- `GetPublicFamilyPage { slug }` answers without signing in, and unknown slugs
  get "This page isn't available". Images come from
  `/api/family-page/<slug>/{photo,person}/<n>` as resized variants only, checked
  against the live publication on every request and sent `no-store`. Pages are
  `noindex` unless `indexable` is set.

---

## 13. Retries and idempotency

**There is almost none.** No endpoint accepts an idempotency key, and no create
deduplicates. The exception is `CompleteVideoUpload`, which is keyed by its
upload session and returns the same image however often it is called.

`SendMessage` takes a `clientMessageId`, and the server stores and echoes it —
but it does **not** check it. A retried send creates a second message. The field
exists so the client can match the server's echo to its own optimistic row, not
to make the call safe to repeat.

What follows for the app:

- **A create that times out may have succeeded.** Do not retry it blindly. Two
  measurements is worse than none, because only one of them is wrong and nobody
  can tell which.
- **Retry reads freely.** Every `Get*` / `List*` is safe.
- **Retry deletes freely.** They are idempotent by nature.
- **A queued offline write must be reconciled against a pull**, not replayed and
  assumed. This is why activities writes are deliberately not queued: their
  refusals — an entry from the wrong season, a result naming someone off the
  roster, a rank beyond its field — are ones the device cannot predict, and a
  queued write replayed hours later reports a success that never happened.

If idempotency is ever added it will be an `Idempotency-Key` header honored on
creates, and it will be additive. Do not anticipate it.

---

## 14. Limits

Exceed one and the response is 429 with `Retry-After` in seconds. Honor the
header; there is no faster path.

| Bucket | Burst | Refills over | Covers |
| --- | --- | --- | --- |
| login | 10 | 5 min | login, Google login, Apple login, password change, delete account |
| signup | 5 | 1 hour | `CreateAccount` |
| password-reset | 5 | 15 min | request, validate, reset |
| invite-code | 10 | 15 min | `JoinFamily`, `AcceptFamilyLink` |
| refresh | 30 | 5 min | `/api/refresh` |
| import | 5 | 1 hour | `ImportData`, `BeginArchiveImport` |
| upload | 120 | 10 min | `/api/upload-photo`, `/api/media/upload/*` |
| websocket | 30 | 5 min | `/ws/chat` connects |
| photo-read | 600 | 5 min | `/api/photo/*`, `/api/media/object/*` |
| recap-read | 60 | 5 min | `/recap/*` pages, `GetRecap` and `GetRecapVideoPlayback` |
| recap-playback | 300 | 5 min | `GetRecapHighlightPlayback` |
| recap-media | 600 | 5 min | `/recap/*/media/*` and `/recap/*/preview` |
| **default** | **300** | **1 min** | everything else under `/api/` and `/rpc/` |

Buckets are per client and in-process; a restart resets them.

Body sizes: 1 MiB for any JSON request, which includes a Records file sent to
`ImportData`; 52 MiB for a photo upload; 1 GiB for a video and 40 GiB for an
Everything archive, both checked when the upload begins and PUT to the signed
media URL. Uploaded Records JSON and a ZIP's uncompressed `data.json` each
have a 64 MiB limit. Deadlines: 30s read for an ordinary request (a Records import too),
10 min for a photo upload, 12 hours to read a PUT to a signed media URL (a
video's upload session still expires after 2 hours, an archive's after 12),
2 min write for a response, 30 min for a download (the Everything archive
included), 2 hours for video playback. An archive import then runs in the
background, with no request deadline; poll `GetArchiveImportStatus`.

A photo grid firing 600 requests in five minutes is not a hypothetical — it is
one reason the app needs an image cache rather than a fresh request per
appearance.

---

## 15. What is not promised

- **No API versioning.** There is no `/v1/`, no deprecation window, and no
  contract test suite. The mitigation is the version gate in §7: when a change
  breaks an old build, raise `minimumVersion` and that build is told to update
  before it can do damage. Which means **the gate has to work in every shipped
  build**, and is the single most important thing on this list.
- **Procedure names are not stable by policy.** They are Go function names,
  auto-registered. Renaming one is a silent break for a native client, because
  the TypeScript frontend regenerates and the app does not. Treat a rename as a
  breaking change and raise the minimum version.
- **No Android.** Push registration refuses it and nothing should claim
  otherwise.
- **No offline write protocol.** No delta sync, no server-side conflict
  resolution, no tombstones. `GetFamilyTimeline` with no window is a full read. Client-side
  queueing is the app's own arrangement and the server knows nothing about it.
- **Response shapes may gain fields.** Decode leniently; ignore what you do not
  recognize.

---

## 16. Before each backend release

The 1.0 plan calls for testing older supported builds against the server. In
practice that is:

1. Note the oldest `MARKETING_VERSION` still in the field — the TestFlight build
   list during beta, App Store Connect after.
2. Run that build against the release candidate: launch, sign in, refresh, one
   read of each entity, one write of each entity, a photo upload, a chat send,
   and a push tap.
3. Anything broken is either reverted or answered by raising `minimumVersion` at
   `/admin/app-versions` **in the same deploy**. Raising it afterwards means a
   window where old builds are talking to a server that cannot serve them.

Never raise `minimumVersion` past a build that exists. The admin page reads the
live policy back for exactly this reason.

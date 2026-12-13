# Production topology

What runs where, as which user, and which knob lives in which repo. Companion
to [restore.md](restore.md), which covers getting the data back; this covers the
box the data sits on.

The VPS is managed by [`tiny-server-helper`](https://github.com/sggrissom/tiny-server-helper).
Systemd units, the Caddy site config, the `deploy` script, and `backupctl` all
come from there, not from this repo. When something below looks like it should
be configurable and isn't, that repo is usually why.

## The request path

```
internet → Caddy (:443, TLS) → 127.0.0.1:$PORT → family_site → BoltDB
                                                    └─ unix /run/family-face/face.sock → family-face
```

Caddy terminates TLS, provisions and renews the certificate from Let's Encrypt
on its own, and reverse-proxies to the app on loopback. The site config that
`appctl domain family <domain>` generates is three lines of `reverse_proxy` plus
a rolling JSON access log at `/var/log/caddy/access-family.log` — **no body-size
limit, no proxy timeouts, no added headers.** Everything protective is in the
application, which matters in both directions: the app's limits are the only
ones, and nothing upstream will truncate a large photo upload before the app
decides about it.

Because Caddy connects over loopback, every production request arrives from a
trusted peer, which is what lets the rate limiter read `X-Forwarded-For` at all
(`backend/rate_limit.go:338`). It takes the *rightmost* entry — the one Caddy
appended — so a client-supplied header cannot mint fresh limit budgets. If the
proxy ever moves off-box, that trust check is the thing to revisit.

## What was actually measured

Checked against production on 20 August 2026. Caddy is 2.6.2 and the effective
config was read back from its admin API (`localhost:2019/config/apps/http/servers`),
not from the file, so what follows is what is running rather than what was
written.

| question | answer |
| --- | --- |
| Does the proxy cap request bodies? | No. A 2.7 MB `POST /rpc/GetAuthContext` came back `413` carrying `X-Request-Id` — the **app's** header, so the body reached the app and the app rejected it. The limits in `backend/security.go` are the only ones. |
| Does the proxy impose timeouts shorter than the app's? | No. The server object has no `read_timeout`, `write_timeout`, or `idle_timeout` key at all, so nothing upstream can cut short the 12-hour read of a signed media upload (a video or an Everything archive) or the 30-minute download write in `backend/request_timeouts.go`. An archive import itself runs in the background, outside any request. Caddy's default idle timeout applies between requests on a keep-alive connection, not during a streaming body. |
| Does WebSocket proxying work? | Yes, and it is checked every deploy rather than once: `cmd/smokecheck` dials `/ws/chat` with a real session, sends a heartbeat, and waits for the reply. Caddy 2 passes upgrades through `reverse_proxy` without configuration. |
| Is TLS renewing? | Yes. Let's Encrypt, issued 28 July 2026, expiring 26 October 2026, HTTP/2 negotiated. There is no `tls` automation block, so Caddy's defaults apply and it renews at roughly two-thirds of the lifetime — about 27 September. |

### `www.familyrecord.app` was failing TLS — fixed 20 August 2026

`www` has an A record pointing at this server, but Caddy had no site block for
it, and Caddy will not obtain a certificate for a name no site block claims. So
HTTP got Caddy's automatic 308 to `https://www.familyrecord.app/` and the HTTPS
handshake then died:

```
$ curl https://www.familyrecord.app/
TLS connect error: error:0A000438:SSL routines::tlsv1 alert internal error
```

Anyone who typed the `www.` form reached a browser security warning. The apex
was unaffected, and nothing in the app references `www` — links, the canonical
URL, the OG tags, and the manifest are all apex — so this was invisible from
inside the application and only findable from outside it.

`/etc/caddy/sites/family.caddy` now carries a second block, added by hand:

```
www.familyrecord.app {
    redir https://familyrecord.app{uri} permanent
}
```

Caddy issued a certificate for the name within seconds of the reload, and
`http://www.familyrecord.app/anything` now lands on
`https://familyrecord.app/anything` with the path intact.

**This edit is not reproducible from `tiny-server-helper`.** `appctl domain`
generates the apex block only, so the next run of it over this app would drop
the `www` block again. The durable fix is to teach that generator about `www`;
until then, treat `family.caddy` as hand-edited (there is a
`family.caddy.bak.20260820` next to it holding the pre-edit version).

## Services

| unit | binary | what it is |
| --- | --- | --- |
| `app@family` | `/srv/apps/family/current/family` | the web app |
| `internal@family-face` | `/srv/apps/family-face/current/family-face` | dlib face embeddings, loopback-only |

Both are template units from `tiny-server-helper/systemd/`. Both run as
`apps:apps`, with `WorkingDirectory` at the release symlink and
`EnvironmentFile` at `shared/.env`. `internal@` additionally gets
`RuntimeDirectory=%i`, which is what creates `/run/family-face` for the socket.

## Paths and ownership

Everything under `shared/` is `apps:apps`; the service cannot open a database it
cannot write.

| path | what |
| --- | --- |
| `/srv/apps/family/releases/<ts>_<sha>/` | one directory per deploy, last 5 kept |
| `/srv/apps/family/current` | symlink to the active release |
| `/srv/apps/family/shared/.env` | secrets, mode 600, **not backed up** |
| `/srv/apps/family/shared/data/db.bolt` | the database (`cfg.DBPath`) |
| `/srv/apps/family/shared/static/` | uploads and derived variants (`cfg.StaticDir`) |
| `/srv/apps/family/shared/media/` | video originals and playback files on local storage (`cfg.MediaDir`), created at startup; `.scratch/` inside it is the video worker's and is wiped on start |
| `/srv/apps/family/shared/import-staging/` | media unpacked by a running archive import, beside `static/` so photos move into place with a rename; created on first use, emptied as each import ends, not backed up |
| `/srv/apps/family/shared/logs/` | the rotating application log (`cfg.LogDir`) |
| `/srv/apps/family-face/shared/` | the face daemon's own env and models |
| `/run/family-face/face.sock` | app → daemon socket (`cfg.FaceAnalysisSocket`) |

Storage paths are compile-time constants in `cfg/release.go`, not environment
variables. Startup probes all three for writability and a release build refuses
to serve if any fails (`backend/config_check.go`).

Logs live under `shared/` deliberately. The unit sets
`WorkingDirectory=/srv/apps/%i/current`, so a relative log path put the file
*inside the release directory*: every deploy started an empty log and the sixth
deploy after an incident pruned the evidence, which is the wrong window — the
moment you most want logs is right after a deploy that broke something.

## Deploys

CI deploys after the full check gate passes (`.github/workflows/test.yml`):
`main` goes to staging (`staging.familyrecord.app`) and `release` goes to
production (`familyrecord.app`). Staging deploys as soon as the build/lint/type
job passes; production waits for that job, the full test suite, and the security
scan. To ship, open a PR from `main` to `release`
after that commit has passed full validation and run on staging.

### Merge checks and post-merge validation

| Event | Checks | Deployment |
| --- | --- | --- |
| PR into `main` | Release build (including CSS validation), lint/formatting, TypeScript, tracked-file cleanliness | None |
| PR into `release` | All of the above, backend and frontend tests, coverage, race detector, end-to-end and browser flows, dependency and secret scans | None |
| Push to `main` | Full suite | Staging, once the build/lint/type checks pass; the rest runs alongside the deploy |
| Push to `release` | Full suite | Production, only after the full suite passes |

The `Build, Typecheck, and Test` check keeps its existing name so current branch
protection continues working. On PRs into `main`, `Dependency and secret scan`
is skipped; GitHub treats a skipped job as successful even if it is required.
The backend/frontend tests, coverage, race detector, and end-to-end and browser
flows run in a separate `Full test suite` job, so staging never waits on them.
Full validation runs on every merged commit. Failures mark the Actions run red
and add a run summary with a link to the failure. On `release` they block the
deploy; on `main` staging may already be running the failing commit. They do
not hold up the next PR into `main`.

Configure branch protection in GitHub **Settings → Branches**:

- `main`: require `Build, Typecheck, and Test`. The existing security requirement
  can be removed (or left in place, since that job skips on main PRs).
- `release`: require both `Build, Typecheck, and Test` and
  `Dependency and secret scan`, require PRs, and require branches to be up to
  date before merging. Do not allow bypasses if release validation must be
  mandatory. Direct pushes validate before deployment, but cannot validate
  before the commit enters the branch.

Workflow YAML cannot set branch protection. The `release` branch was unprotected
when this change was prepared, so configure that rule to enforce the release
merge gate.

For failure alerts, enable GitHub Actions notifications in your personal
notification settings and select failed workflows only. Delivery follows your
GitHub email/web preferences; this workflow does not send separate emails.

Each target is a GitHub environment (`staging`, `production`) with its own
secrets: `DEPLOY_HOST`, `DEPLOY_USER`, `DEPLOY_SSH_PRIVATE_KEY`, `SMOKE_EMAIL`,
`SMOKE_PASSWORD`. Keep none of these at repository level: GitHub falls back to a
repository secret when an environment lacks one, which would send a release
build to the wrong box.

`make deploy` builds the frontend and a CGO Linux binary, then hands it to the
`deploy` script, which uploads to a new timestamped release directory, repoints
`current`, restarts the unit, and **rolls back to the previous release if
`/healthz` does not answer**. The face daemon is deployed separately and rarely:
`make deploy-face-remote` builds it on the VPS, because it needs dlib present at
build time.

## Manual production deploy

In GitHub Actions, open **Deploy to production now**, select **Run workflow**,
choose the **release** branch, and check the box to deploy without waiting for CI.
The workflow builds the selected release commit and deploys it using the production
environment. It skips the CI validation jobs and runs the usual deployment health
check and configured smoke test. Manual and automatic production deploys share
the same concurrency group.

GitHub requires the manual workflow on the default branch to show **Run workflow**.
The workflow also needs to be on **release** before it can run there.

## End-to-end check before deploy

`make e2e` runs `cmd/e2e`, which starts the compiled release binary on a
scratch deployment and drives the flows a release cannot ship broken: readiness,
the landing page and its bundle, signup, login, adding a person, recording a
growth measurement, uploading a photo and serving it back, chat over the
WebSocket, and logout. Then it sends `SIGTERM` and insists the process drains
and exits zero.

The unit tests cannot answer any of this. They call handlers in-process against
a local build; what ships is a release-tagged binary with the frontend embedded
in it, compile-time storage paths, a config check that refuses to serve, rate
limiting that cannot be switched off, a face analysis worker that really does
look for its daemon, and `Secure` cookies no plaintext client can hold. So the
run puts a TLS reverse proxy in front, the way Caddy sits in front of
production, and talks to the binary as a browser would.

Because a release build resolves its storage paths at compile time
(`cfg/release.go`), the scratch deployment has to live where production's does:

```
sudo mkdir -p /srv/apps/family/shared/data /srv/apps/family/shared/static \
  /srv/apps/family/shared/logs
sudo chown -R "$(id -un)" /srv/apps/family/shared
```

On a machine where that tree would be unwelcome, `bwrap` can supply a throwaway
one without `sudo` and without leaving anything behind:

```
bwrap --dev-bind / / --tmpfs /srv \
  --dir /srv/apps/family/shared/data --dir /srv/apps/family/shared/static \
  --dir /srv/apps/family/shared/logs \
  --chdir "$PWD" -- make e2e
```

Sharing production's paths is also why the run refuses to start when the tree
already holds a database, a `shared/.env`, or anything at all under `static/` —
on a real box those mean a real deployment, and the run would be pointed at
somebody's photos. A refusal deletes nothing; a run that did start removes what
it created. **Do not run it on the VPS.** CI runs it on a throwaway runner,
after the race detector.

## Post-deploy smoke check

`make smoke` runs `cmd/smokecheck` against a deployment and exits nonzero if
anything a visitor would notice is broken. The deploy script's own gate only
asks whether the process answers `/healthz`, which a release that serves last
build's frontend, cannot read its database, or refuses every login still
passes. This asks the six questions that come after that:

| check | what a failure means |
| --- | --- |
| `/readyz` | the database is unreadable or `shared/static/` is not writable |
| landing page | `index.html` is missing, or names a bundle the release does not contain |
| login | auth is broken, or `JWT_SECRET_KEY` changed under a running session |
| photo | the RPC layer, the database, or `shared/static/` is not serving files |
| websocket | `/ws/chat` upgrade, hub registration, or `SITE_ROOT`'s origin list is wrong |
| logout | the session was not revoked |

Every check is read-only. The one piece of state it creates is a login
session, which the last check disposes of.

It needs a real account, given as `SMOKE_EMAIL` and `SMOKE_PASSWORD`
(`-email` and `-password` also work), in a family holding **at least one
processed photo** — without one, "a photo loads" has nothing to answer. Make it
a dedicated account rather than a person's, so a failure here is never
confused with somebody's own session, and so rotating its password costs
nobody anything.

CI runs it as the last step of the deploy job, from the same two secrets on
the target's environment, against that environment's URL. When they are unset the step logs a warning and passes, so an
un-armed check is visible on every deploy rather than silent.

## Media processing

`backend/media_pipeline.go` is the only code that moves a photo or video
between Processing, Ready and Failed, and the one table of what runs after
each step (analysis, features, embeddings, video analysis). Uploads, archive
imports and the seeder admit media in the transaction that creates it and
enqueue it after the commit; enqueueing can't fail. The photo and video workers
each re-queue everything still marked Processing when they start, so a restart
or a crash loses no work. A photo or video is **stuck** when it is marked
Processing but neither worker holds it, which after that sweep means a bug, not
a slow queue. "Requeue stuck" on `/admin/photos` recovers both kinds. Failed
media stays failed until an admin retries it.

## Face analysis

The daemon serves `/recognize` and `/embed` over the Unix socket, plus `/healthz`
over TCP when `PORT` is set (the deploy script's health check needs the latter).
It takes no flags from the unit file, so both paths come from its `.env`:

- `FACE_MODELS` — dlib model directory, required, no default. Must contain
  `shape_predictor_5_face_landmarks.dat` and
  `dlib_face_recognition_resnet_model_v1.dat`. Models are **not** in the repo,
  not in a deploy, and not in a backup; a rebuilt box needs them fetched again.
- `FACE_SOCKET` — must be set to `/run/family-face/face.sock`. The compiled-in
  default is `/run/family/face.sock`, which is a directory systemd never creates
  and the app never dials.

The app sends `/recognize` the original photo, upright and capped at 2048px,
as `image_data`, alongside the `image_path` of the xlarge JPEG. A daemon that
predates `image_data` falls back to the path and still works, but finds fewer
faces in group shots, and the app then stores no face positions. Deploy
`make deploy-face-remote` before or with the app.

On startup the worker re-queues every photo whose analysis is pending, was
interrupted, previously failed, or predates stored face positions
(`Image.AnalysisVersion`). The first start after an upgrade therefore re-analyzes the whole library in the
background, one photo at a time. Existing tags are kept.

Face analysis is optional, and degrades quietly: if the socket is missing,
photos still upload, process, and serve. When enabled, the worker starts even
without the daemon and uses the same deduplicated backlog as vision. Photo
analysis and profile-face updates retry connection failures, timeouts, HTTP 429,
and HTTP 5xx with exponential backoff up to five minutes. Requests are bounded
at 60 seconds. The units can start in either order; no app restart is needed
when the daemon returns. Invalid-image responses are marked failed and skipped
for the rest of that run, with the admin reanalysis action or startup sweep
allowing another attempt. Video analysis does not wait for the daemon: it skips
a video's faces and still transcribes it, and the next startup sweep picks the
faces up.

## Photo features

A pure-Go worker, always on, records a perceptual hash, a quality score, and
the EXIF location for every processed photo (`backend/photo_features.go`).
Nothing to deploy or configure: the city lookup is the GeoNames extract
embedded in the binary. Each analyzer stores its own version; on startup the
worker queues every photo whose record is missing or older, so the first start
after an upgrade works through the whole library in the background. `/admin/photos`
shows progress under "Photo Features". Analyzer version 2 reruns the feature
backfill once to repair records previously marked complete after file-read
failures. Unreadable sources now remain outdated; restoring files and requeueing
the photo (or restarting the app) retries them. A readable image without GPS
is a completed location result; a missing original is not.

## Vision analysis

`family-vision` (`cmd/visionanalysis`, build tag `visionanalysis`) embeds
photos with CLIP and text with CLIP or MiniLM, for search and suggestions. It
is an `internal@family-vision` unit like the face daemon, but nothing about it
is built on the server: ONNX Runtime is loaded at run time from the models
directory, so `make deploy-vision` builds locally and ships the binary.

First-time setup on a box:

```bash
make vision-models DEPLOY_HOST=vps      # ~700 MB into /srv/apps/family/shared/models/vision
ssh vps 'sudo mkdir -p /srv/apps/family-vision/shared && sudo chown -R apps:apps /srv/apps/family-vision'
ssh vps 'sudo tee /srv/apps/family-vision/shared/.env' <<'ENV'
VISION_SOCKET=/run/family-vision/vision.sock
VISION_MODELS=/srv/apps/family/shared/models/vision
VISION_THREADS=2
PORT=9877
ENV
ssh vps 'sudo systemctl enable internal@family-vision'
make deploy-vision DEPLOY_HOST=vps
```

`make vision-models` is idempotent and verifies checksums, so rerunning it is
also how to check the files. The models are not in a deploy or a backup.
`PORT` serves only `/healthz`, on loopback. The daemon takes about 3 seconds
to load and holds about 800 MB; `VISION_THREADS` caps its CPU at two cores.

The app always has the vision worker when built with `-tags release`
(`cfg.VisionAnalysisSocket`). Like face analysis there is no startup reachability
check:
if the socket is missing the worker puts the photo back and retries with a
backoff that grows to five minutes, so the two units can start in either
order. HTTP 429 and 5xx responses also retry; invalid-image 4xx responses are
skipped rather than blocking the backlog. `/admin/photos` shows the daemon as
up, down, or not configured under
"Image Embeddings". Embeddings are stored per photo with the model name and a
version; a new model or a bump of `embeddingVersion` re-embeds the library in
the background.

## Video transcripts

Transcripts come from whisper.cpp, run by the app as a command (like ffmpeg),
not a daemon. It has to be built on a box, because a build from a newer
distro needs a newer glibc than the servers have (staging is Ubuntu 24.04,
glibc 2.39; production is Debian 13, glibc 2.41). It needs git, cmake and g++;
production had no cmake (`sudo apt install cmake`). Both boxes are installed.

```bash
make speech-models DEPLOY_HOST=vps   # build + ~490 MB into /srv/apps/family/shared/models/whisper
make speech-models DEPLOY_HOST=prod
```

`scripts/install-speech.sh` pins the whisper.cpp release and the model
checksums, builds every x86 CPU variant (ggml picks one at run time), and
finishes by transcribing a sample, so a broken build fails there rather than
in the app. Re-running keeps a working build. Restart the app afterwards; it
looks for `bin/whisper-cli` and `ggml-small.en.bin` in `cfg.SpeechModelsDir`
at startup and logs why when transcription is off.

A transcription uses two threads and up to about 750 MB while it runs, one
video at a time. On the laptop `small.en` takes about 0.6× the clip's length;
staging takes about 18s for the 11s sample (model load included) and
production about 8s.

## Host metrics

`/admin` shows a Host card and folds disk pressure and proxy-measured 5xx into
its problems feed, both read from
[`metrics-server`](https://github.com/sggrissom/tiny-server-helper), which is
already deployed on this box as an `internal@` unit. The traffic block is the
interesting half: it comes from Caddy's access log, so it answers "is the site
erroring for people" independently of anything this application logs about
itself.

Two settings in `shared/.env`, both or neither:

| variable | value |
| --- | --- |
| `METRICS_URL` | `http://127.0.0.1:<PORT>/metrics`, where `PORT` is the one in `/srv/apps/metrics-server/shared/.env` |
| `METRICS_API_KEY` | the `API_KEY` from that same file |

Point it at **loopback**, not `metrics.grissom.zone`: the service runs on this
box and binds `127.0.0.1`, so there is no reason for the request to leave the
machine or depend on public DNS and TLS. A non-loopback host is a startup
failure, as is setting one variable without the other — a URL with no key gets
a 401 the panel would degrade quietly past, which is the kind of
half-configuration `checkAPNs` already exists to prevent.

Unset is a legitimate state: the card is hidden and the feed simply has less to
say. A metrics service that is down never takes the panel with it — the fetch
has a three-second timeout, the result is cached for 30 seconds either way, and
a failure renders as one line naming the reason.

### Backup age and deploy history

The same fetch carries two more blocks per app, and both need a `metrics-server`
built from a checkout that has them:

- **`releases`** — the last five release directories, newest first, with the
  short SHA and the time the directory was created *on the box*. Not the
  timestamp in the release name: `bin/deploy` builds that from the deploying
  machine's clock, in whatever zone that machine happens to be in. Rendered as
  the deploy strip under the diagnostics row, so "this started after Tuesday's
  deploy" is visible rather than reconstructed.
- **`backups`** — whether `/srv/apps/family/shared/backup.conf` exists, and,
  from the status file `backupctl` publishes, when the last run succeeded and
  how large the repository is. Three states reach the problems feed: not
  registered at all, registered but never once successful, and older than two
  nightly windows.

`backupctl` writes that status file to
`/var/lib/tiny-server-helper/status/backup-<app>.json`, mode 644, only after
restic reports success. Its own cache under
`/var/lib/tiny-server-helper/backup/` stays mode 700 — it stages plaintext
database snapshots — so the published file is what an unprivileged reader gets.
`metrics-server` runs as `apps` and reads it there. This application never
reads either: it only sees what the metrics fetch hands it, which is the whole
reason backup state is not this repo's problem.

An older `metrics-server` simply omits both blocks. The deploy strip disappears
and the backup line reads as never registered, so redeploy `metrics-server` in
the same pass as anything that depends on them.

## Storage limits

Two limits keep uploads from filling the disk the database sits on. Both are
compile-time constants in `cfg/`, alongside the storage paths, and both are
enforced in `backend/storage_quota.go`. An admin can override the quota for one
family from **Admin → Users** ("Set storage"): a number of GB, or unlimited.
Blank goes back to the default. The override lives on `Family.StorageQuotaGB`
(0 is the default, -1 is unlimited).

| constant | default | what it stops |
| --- | --- | --- |
| `FamilyStorageQuotaBytes` | 200 GiB | one account costing an unbounded amount. Signup is open and accounts are free, so without it the only limit is the upload rate rule. The users page shows each family's usage against its quota. |
| `MinFreeDiskBytes` | 1 GiB | the machine running out. Per-family quotas multiply by the number of families, so they cannot promise this on their own. |

Video counts more than its original: an upload reserves twice its size plus a
poster allowance until the worker records the real remux and poster sizes, and
outstanding reservations count against the quota and the disk floor, so
concurrent uploads cannot claim the same space.

The quota counts photo **originals**, which is what the `Image` row records.
Derived variants roughly triple what actually lands on disk, so the quota is
deliberately set well under the disk rather than close to it — raising it means
checking the real `shared/static/` size first, not just the free space.

The upload handler, `BeginArchiveImport` and the archive import all check. An
archive upload (at most 40 GiB) holds its declared size against the quota
while it uploads, and `BeginArchiveImport` refuses one that wouldn't fit, or
that would break the disk floor on local storage. Going over during the import
itself stops the photo and video loops and returns a warning rather than
failing the whole import: the people and measurements in that transaction are
worth keeping.

An archive import unpacks its media into `shared/import-staging/import-*/`
(`.serve/import-staging/` locally) before its write transaction, so allow
room there for the largest archive's media on top of the uploaded zip, which
sits in the media store (`shared/media/imports/` on local storage). Each import removes its directory when it ends. One
left by a crash is safe to delete while no import is running. See
`docs/family-archive.md`.

A family over quota gets a message naming its usage and `cfg.SupportEmail`. A
breach of the disk floor is a 503 — the uploader is not the one who can fix it,
and it is logged at error level so it reaches the health check below.

If `Statfs` fails, the write is allowed. Refusing every upload because the
filesystem could not be measured trades a rare problem for a total one.

## Video

What degrades how is in `docs/degraded-dependencies.md`. Video is opt-in per
family: an admin turns it on from **Admin → Users** ("Turn on family video").

### Phase 1: local disk

Needs `ffmpeg` and `ffprobe` on the box (`sudo apt install ffmpeg`). Without
them the app starts, logs `Video processing disabled: ffmpeg not found`, and
refuses video uploads with a clear message; admin health reports it if a family
has video turned on. Uploads stream to `shared/media/` through the app; Caddy
imposes no body size or timeout limit (see above), and the app allows a body up
to the larger of a video (4 GiB) and an archive (40 GiB) with a 12-hour read
deadline on `/api/media/upload/*`. A video may be at most 4 GiB and 30 minutes
(`maxVideoBytes`, `maxVideoDuration` in `backend/media.go`), and its upload URL
lasts six hours.

Backups do **not** include `shared/media/` until `backup.conf` says so. Add
`include=media/videos/*/original.*` **after the first video has finished
processing**: `backupctl` treats a glob that matches nothing as a failed backup,
and rejects include paths that aren't relative to `shared/`. Run
`sudo backupctl doctor` after editing. Production has been on a bucket since
2026-12-04 and no longer has the include; staging is still on local disk. The playback files and posters are derived and need not be
backed up; posters regenerate on reprocessing.

### Phase 2: a bucket

Setting all five variables below in `shared/.env` switches storage to the
bucket at the next start. Partial settings leave video unavailable rather than
falling back to local disk.

| variable | R2 | B2 |
| --- | --- | --- |
| `MEDIA_S3_ENDPOINT` | `<account id>.r2.cloudflarestorage.com` | `s3.<region>.backblazeb2.com` |
| `MEDIA_S3_REGION` | `auto` | the bucket's region, e.g. `us-west-004` |
| `MEDIA_S3_BUCKET` | bucket name | bucket name |
| `MEDIA_S3_ACCESS_KEY_ID` | R2 API token's access key, Object Read & Write on that bucket only | application key ID scoped to the bucket |
| `MEDIA_S3_SECRET_ACCESS_KEY` | its secret | the application key |

The bucket stays private: no public access, no custom domain. Browsers reach it
only through presigned URLs, so it needs a CORS rule for the site's origins:

```json
[{
  "AllowedOrigins": ["https://familyrecord.app", "https://staging.familyrecord.app"],
  "AllowedMethods": ["GET", "PUT", "HEAD"],
  "AllowedHeaders": ["Content-Type", "Range"],
  "ExposeHeaders": ["Content-Length", "Content-Range", "ETag"],
  "MaxAgeSeconds": 3600
}]
```

Web videos over 100 MiB use multipart uploads. The bucket key needs permission
to create, list parts, complete, and abort multipart uploads, in addition to the
existing object access. The browser uses the existing PUT CORS rule and does
not need access to part ETags. Users can retry with the same local file in the
same browser and upload target during the two-hour session. The app aborts expired or
cancelled sessions. A bucket lifecycle rule for incomplete multipart uploads
also covers a server crash between creating an upload and saving its ID.

The content security policy adds the endpoint to `media-src` and `connect-src`
automatically. Moving existing files:

```bash
sudo systemctl stop app@family
# add the MEDIA_S3_* variables to shared/.env
sudo -u apps /srv/apps/family/current/family migrate-media
sudo systemctl start app@family
# once playback is checked:
sudo -u apps /srv/apps/family/current/family migrate-media -delete-local
```

`migrate-media` keeps every key, skips objects already in the bucket at the
same size, verifies each copy, and can be run again until it reports no
failures. After the move, remove the media include from `backup.conf`: bucket
objects are outside restic, so plan their protection separately (R2 has no
versioning; B2 keeps prior versions by default).

## Health alerting

`backend/health_monitor.go` evaluates the same `collectSystemHealth` the `/admin`
panel uses, every 15 minutes, and emails the admin account when the verdict
flips from green to red. It re-sends at most once every 24 hours while a problem
persists, and sends once more on recovery. The first check after a restart only
establishes a baseline unless it is already broken, so a restart does not
generate an alert for a problem that predates the process.

The recipient is the email on user 1 (`AdminUserId`) — there is no separate
variable to configure or forget. Alerts go through the ordinary mail worker, so
unconfigured mail means no alerts.

**This does not tell you the site is down.** A process that has died cannot
report that it died, and neither can it send mail. `/healthz` and `/readyz` are
unauthenticated for exactly this reason; something outside the box has to poll
them. That belongs in `tiny-server-helper` or an external uptime service, not
here.

## Email confirmation

New accounts are created unverified and are sent a confirmation link that
expires in seven days. **Nothing is gated on it.** An unconfirmed account can do
everything a confirmed one can; the only difference is a dismissible banner. The
point is to catch a mistyped address while the owner is still around to fix it,
rather than years later when they need a password reset and cannot get one.

Google sign-in never asks. Google asserts `verified_email` (or `email_verified`
on the ID-token path), and re-proving an address the identity provider already
proved is a round trip for nothing. An existing unverified account is upgraded
the first time its owner signs in with Google.

Failing to send does not fail the signup. The account is still good, and
`ResendVerificationEmail` issues a fresh link — which also invalidates the
previous one, so only the newest link in an inbox works.

Existing accounts from before this shipped decode as unverified, which is
accurate: those addresses were never confirmed. They will see the banner until
they confirm.

## Client-side error reporting

`POST /api/client-error` takes a JSON report from the browser and writes it to
the ordinary log under the `CLIENT` category. Three things feed it: a Preact
error boundary wrapping every route, `window.onerror`, and `unhandledrejection`.
Without it a render crash is a blank page that nobody outside the affected
browser ever hears about.

It is **unauthenticated on purpose** — the errors most worth seeing are the ones
that break the page before anyone can sign in. What bounds it instead:

- the rate limiter (20 per 5 minutes per IP)
- per-field caps, and a body cap under `MaxBytesReader`
- a client-side cap of 5 reports per page load, de-duplicated by message

Reports are logged at **WARN**, not ERROR. `collectSystemHealth` counts ERROR
entries toward the health verdict, so logging them at error level would let one
person's broken browser extension turn the site red and mail the admin.

## The admin account

User 1 (`AdminUserId`) is the only account that can reach `/admin`, and it is
where health alerts are sent. `deleteAccountHandler` refuses to delete it: doing
so would lock everyone out of the admin panel and silently stop alerting, with
no way back short of editing the database.

## Sign in with Apple

Optional, and all-or-nothing: `APPLE_CLIENT_ID`, `APPLE_TEAM_ID`,
`APPLE_KEY_ID`, and `APPLE_KEY_PATH` in `shared/.env`, or none of them. Set some
and the app refuses to start (`checkAppleOAuth` in `backend/config_check.go`),
because a half-set credential is a login button that hands users to Apple and
fails on the way back. Unset, `/api/auth/providers` reports Apple off and the
login page draws no Apple button.

Two things are easy to get wrong:

- `APPLE_CLIENT_ID` is the **Services ID**, not the app's bundle ID, and its
  return URL must be registered with Apple as `$SITE_ROOT/api/apple/callback`
  exactly. Apple compares it verbatim.
- `APPLE_KEY_PATH` is a Sign in with Apple `.p8`, a **different key** from the
  APNs one under `shared/apns/`. Both download once and cannot be retrieved
  again. Keep it mode 600 alongside the APNs key; it is not backed up, so losing
  the host means generating a new key in the developer portal.

Apple issues no static client secret. The server signs a short-lived one per
code exchange from the team ID, key ID, and key, which is why all four values
have to be present and consistent.

The browser flow cannot be tested on a development machine at all: Apple
requires an https return URL and rejects `localhost`. The companion app's flow
(`POST /api/login/apple/token`, see `docs/mobile-api.md` §2.2) can be, since it
only needs `APPLE_IOS_CLIENT_ID` to match the bundle ID in the identity token.

A user who chooses "Hide My Email" arrives with a `@privaterelay.appleid.com`
address. That address is stable and the account works normally, but mail sent to
it is delivered only if the sending domain is registered with Apple's private
email relay service. Apple sign-in never triggers a verification mail — the
identity token already asserts the address — but password resets and health
digests to such an address will bounce until that registration is done.

## Universal links

`/.well-known/apple-app-site-association` is what makes a `familyrecord.app`
link — including the `destination` every push payload carries — open the
companion app instead of Safari. The app serves it; Caddy passes it through with
everything else.

It is off until `IOS_APP_ID` is set in `shared/.env` to the app's
`<TeamID>.<BundleID>`. Unset, the path 404s, which is the correct answer for a
server with no app in the field. Malformed, the app refuses to start — see
`checkIOSAppID` in `backend/config_check.go` — because Apple's CDN and every
device that installed the app cache this file, so an association naming the
wrong app is not something a redeploy takes back.

Three things about the serving path have to stay true, and none of them are
enforceable from inside the application:

- **No redirect.** Apple fetches the file over https and gives up on a 3xx.
  `https://familyrecord.app/.well-known/apple-app-site-association` must answer
  200 directly. The `www` block redirects, which is fine — Apple only ever asks
  the domain named in the app's entitlement.
- **`Content-Type: application/json`**, which the handler sets, and no signing.
  The signed `.pkcs7` form was dropped in iOS 10.
- **The ACME challenge lives under the same prefix.** Caddy answers
  `/.well-known/acme-challenge/*` itself during issuance; it does not claim the
  rest of `/.well-known/`. If a future site block ever routes that whole prefix
  to a static directory, the association file goes with it.

Verify after a deploy that sets it:

```bash
curl -sS -D- -o /dev/null https://familyrecord.app/.well-known/apple-app-site-association
curl -sS https://familyrecord.app/.well-known/apple-app-site-association | jq .
```

The path list itself is in `backend/universal_links.go`, next to the reasoning
for what is on it. Adding a path there without a screen in the app that opens it
produces a link that opens the app and then does nothing — worse than the
browser it took the link from.

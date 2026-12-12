# Video clips

**Status** — First release specified in #418 (tickets #419–#428). The storage
decision is recorded in [ADR 0005](../adr/0005-clips-reference-their-video.md).

Save a stretch of a video worth revisiting without trimming the video. A clip
has its own identity and refers to one continuous time range in a video.
One video can have any number of clips, including overlapping selections.

For example, a parent watching a two-minute home video can save the joke at
0:24–0:29 and the reaction at 0:27–0:36. For a solo, they can save several
highlights, name each one and still watch the whole performance.

## Storage decision

Save the boundaries immediately. Play from the existing playback file for
people who can view the source. Generate a standalone file only when someone
requests a download or explicitly shares a clip outside the family.

| Approach | Benefit | Cost |
| --- | --- | --- |
| Always reference the video | Instant edits and no duplicated footage | A player with the source URL can access the whole recording |
| Copy every selection | Independent playback and downloads | Processing and storage for every cut, even after small edits |
| Render on demand (proposed) | Fast private edits and isolated public playback | Requires a render job and cleanup when sharing ships |

Clips depend on their source. Saving one does not consume additional uploaded
video quota. A poster or rendered file is a regenerable derivative. Keep the
current upload limits and support both local storage and object storage.

## First release — manual clips

### Create and edit

1. Open a ready video and choose **Create clip**. Seed the selection at the
   playhead, extending up to ten seconds ahead. At the end, select the last
   ten seconds instead. **Clip last 10 seconds** selects the interval ending
   at the playhead, clamped to zero. Disable that shortcut at zero.
2. Show a timeline bar with two handles, start and end times, and the
   resulting duration (a filmstrip can come later). Require at least 0.5
   seconds. Provide accessible controls to set either boundary at the playhead
   and nudge it by 0.1 seconds. Keep the controls usable without thumbnails.
3. Loop the selection for preview. Let the user add an optional title and
   choose a poster inside the range. Default to the midpoint.
4. **Save clip** returns to the video with the new item selected. Save only
   on explicit confirmation. Preserve the draft on failure and allow retry.
   Cancel leaves the video and any existing clip unchanged.

List clips below the player in start-time order, breaking ties by ID. Show
the poster, title (fall back to the source time range), and duration. Offer
play, edit and delete. Editing preserves the ID. If a trim excludes the
poster, reset it to the new midpoint. Deleting a clip leaves sibling clips
and the source untouched.

### Watch

Show a five-second selection as 0:00–0:05. Map the scrubber to source time
by adding the start offset. Seek to the start before playing, stop at the
end, and make replay start at the clip beginning. Loop only in the editor.
**Watch full video** switches to the source timeline at the same moment.

Extend the [web player](../../frontend/components/VideoPlayer.tsx) and iOS
`VideoPlayerSection` with an optional end time alongside their existing
start offsets. Preserve ordinary timestamp links and transcript search jumps.
Use the same bounds for scrubbing, caption navigation, replay and recovery
after a signed URL expires. Reapply them when switching clips on one player.
On iOS use `AVPlayerItem.forwardPlaybackEndTime` and constrain seeks. On web
check the playback clock while playing and after seeks, since `timeupdate`
alone can be too coarse for short selections.

The player may buffer outside the selection. These controls are a convenience
for authorized viewers. They cannot restrict access to the underlying file.
Keep clip-only public links and downloads unavailable until rendering ships.

### Persistence and access

Follow the [new entity checklist](../plan.md#adding-a-new-domain-entity).
Store a versioned vpack `VideoClip` in its own vbolt bucket, indexed by
source image ID. A clip always points to a video, never another clip.

| Proposed field | Rule |
| --- | --- |
| `id`, `familyId`, `sourceImageId` | Stable ID and immutable source. Derive family from the source. |
| `startMs`, `endMs` | Integer milliseconds from source start. Require `0 <= startMs < endMs <= durationMs`. End is exclusive. |
| `posterMs` | Source timestamp in the selected interval. The server grabs that frame with FFmpeg on save; use a placeholder until it exists. |
| `title` | Optional, trimmed. A clip has no date of its own: display the source's record time. |
| `createdBy`, `createdAt`, `updatedAt`, `revision` | Server-managed. Reject stale edits or deletes and offer reload. |

Register list-by-source, create, update and delete procedures. Return the
saved record on writes. Document the wire format in the [mobile API](../mobile-api.md)
and generate the TypeScript bindings when implementing. Older clients can
continue to treat a video as a single media item.

- Resolve the source on every request. Apply the same view and mutation
  permissions as the source, including poster access. Reject cross-family
  references without disclosing whether a clip exists.
- Validate against the stored duration of a ready video in the write
  transaction. Reject invalid bounds, missing sources, photos and pending or
  failed uploads. Reuse [authorized playback](../../backend/video_playback.go).
  Never persist signed URLs.
- Warn before source deletion with the number of affected clips. On
  permanent deletion remove clip records and indexes with the source and
  queue derivative cleanup. If the source's stored duration shrinks, return
  clips trimmed to it and mark any left under the minimum as unplayable;
  never delete them automatically.
- Include clip records in the Everything [family archive](../family-archive.md),
  not in Records. Restore after remapping source IDs, validate bounds and
  report missing sources. Export the video once. Older archives restore with
  no clips. Clip posters are derived data and are rebuilt after restore.

### Acceptance checks

- Save both overlapping examples on web. Open them on iOS, edit one and
  delete the other. Confirm the original is unchanged and no new video
  object was written. Repeat in the opposite direction.
- Test a source shorter than ten seconds, both ends of a recording, invalid
  ranges, stale edits, switching clips, replay, seeking and URL renewal.
  Check audible as well as visible boundaries on Safari and iOS.
- Verify view-only users cannot mutate clips and unrelated families cannot
  list, modify or fetch posters. Revoke source access and repeat the reads.
- Round-trip the archive into a family with different IDs. Verify the clips
  still play, then delete the source and check for orphaned records.

## Later increments

### Discovery and transcript selection

Keep the default gallery at one entry per recording. Add a Clips filter,
favorites, descriptions, independent person tags, search, memories and
collection associations. Respect person visibility, merge and deletion.
Reuse timestamped analysis within the selection. Selecting transcript lines
can prefill the editor with a little padding, clamped to the source.

### Downloads and public recaps

Allow the sender to pick the whole performance, several clips, or both.
Extend [recap media picks](../../backend/recap_media.go) to distinguish
`(imageId, clipId)` pairs. Absent clip IDs retain whole-video behavior.
Verify the clip belongs to the attached source and require explicit selection
of each item. Freeze the approved interval and poster at publication so a
later edit cannot silently expand what recipients see. Require an explicit
republish to update them.

Render a self-contained MP4 through the existing FFmpeg worker infrastructure.
Decode and re-encode for accurate cuts between keyframes. Include only the
chosen audio and video interval and an in-range poster. Exclude source
metadata, other tracks and the full transcript. Deduplicate jobs by source
version, approved interval and output settings. Retain published derivatives
while referenced and evict unused ones.

Only issue a short-lived URL for the rendered object after checking the
live recap, attachment, source and clip. Show processing or retry on failure.
Never fall back to the source URL, original download or source poster.
Deleting a clip or revoking a recap stops new grants. Already issued URLs
can remain valid until expiry.

Test a cut between keyframes with distinct sights and sounds immediately
outside both ends. Inspect the downloaded file, poster and public responses.
Verify two picks from the same source survive, edits preserve published
bounds, and render failure or revocation never exposes the full recording.

### Reels and suggestions

A reel can start as an ordered playlist of clip IDs. Later, offer an export
of the sequence. Explore candidate ranges from transcript timing, scene
changes, laughter or applause. Open each suggestion in the same manual
editor for review. Only an explicit save creates a clip. Manual clipping
must work without analysis services or external AI processing.

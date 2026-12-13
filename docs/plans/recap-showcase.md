# Recap showcase

The public recap page becomes a playbill with its highlights up front. A grandparent can tap one button and watch every clip, or find one child's clips without scrolling past dozens of large previews.

## What recipients see

1. **Cover.** The chosen photo or clip poster, framed by a focal point the sender sets. Portrait covers get a taller frame on phones (4:5, up to 70svh). Landscape covers keep 16:10. Links made without a focal point fall back to 50% across and 30% down for portrait images and the centre for landscape ones. The title and gradient stay as they are.
2. **Watch highlights.** One large poster (the featured clip, or else the first ready clip) with a play button, the number of clips and their total running time. Tapping it opens the player on every clip, filtered by the person currently selected.
3. **Cast.** A compact playbill list of names and roles. Small portraits appear only when the sender ticked "Show portraits". Tapping a name selects that person's highlights and shows a "Watch N clips" button. For non-theater events the list is the routine dancers and has no roles.
4. **Clip gallery.** Two columns on phones, three to four on wider screens. Tiles use 3:4 when most clips are portrait and 16:9 otherwise, cropped at the clip's focal point. Each tile shows a duration badge, the title, a small play mark and a check once watched (kept in this browser's localStorage under a hash of the token). Clips still being prepared show as dimmed tiles labelled "Preparing". Person filters sit above the gallery and use the same selection state as the cast list.
5. **Player.** A full-viewport dark overlay with a single reused `<video>` element. It has prev/next/play-pause controls, a "3 of 28" counter, a segmented progress bar, the current clip's title and people, and a playlist sheet. It advances automatically and skips unavailable clips after one playback renewal. Keys: ←/→ change clip, space plays or pauses, Esc closes. Gestures: swipe sideways to change clip, swipe down to close. The page underneath never scrolls, so closing returns to the same place. The playback URL is fetched only for the clip about to play and the one after it. The first `play()` happens inside the tap, which iOS requires.
6. **Photos.** A gallery grid with an immersive viewer that pages through the photos by swipe or arrow keys.
7. **Look.** Warm charcoal background, cream type and a muted gold accent, with a serif display face and restrained fades. Theater keeps the playbill feel. Every other activity uses the same palette with a rose accent in place of gold.

## What the sender controls

- **Clip editor (once per clip):** pick the poster frame from a filmstrip of 8 frames across the clip, or with the existing scrubber, and drag a focal point on the poster. These are stored on the clip, so every recap reuses them. The poster must still come from inside the clip, so a recap never shows a frame outside what it shares (ADR 0005).
- **Recap link dialog:** the cover photo plus a focal-point drag, the featured clip, manual clip order (show order stays the default), "Show portraits", and a preview of the page before publishing. The preview renders the real page from the server's dry-run build. Clips there show their posters but do not play, since nothing is rendered until the link exists.

## Data

- `VideoClip.PosterFocusX/Y` (0–1; 0 for both means unset).
- `RecapClipPick` freezes the poster focus and the video's width and height.
- `RecapLink` gains `CoverFocusX/Y`, `FeaturedClipId`, `ClipsOrdered` (picks stored in the sender's order) and `Portraits` (name, profile photo id and crop, frozen at creation and served live while the photo is still the family's and ready).
- `PublishedRecap` gains `Kind` (activity kind), `Highlights[].durationMs/width/height/focusX/focusY/featured`, `Cover.width/height/focusX/focusY`, and `People[]` (name and portrait URL), all filled when the page is read.
- Portraits are served only at `/recap/<token>/media/people/<n>?size=medium` and only while the link is live.
- New RPC `PreviewRecapLink`, signed-in and contribute access only. It returns the same `PublishedRecap` with family-only URLs and stores nothing.

## PR stack

1. `showcase/1-model`: backend model and pack versions, server.ts, copy strings, this plan.
2. `showcase/2-backend`: focus, featured, order, portraits and preview RPC logic, plus Go tests.
3. `showcase/3-clip-editor`: filmstrip poster picker and poster focal point.
4. `showcase/4-page`: page design, cover framing, cast, photo gallery and viewer.
5. `showcase/5-player`: Watch highlights entry, clip gallery, player.
6. `showcase/6-editor`: recap dialog cover framing, featured clip, ordering, portraits, preview.
7. `showcase/7-tests`: vitest for the highlights logic, Playwright for the theater (28 clips), dance and small recaps, and fixture data.

import * as preact from "preact";
import * as vlens from "vlens";
import * as server from "../../server";
import { copy } from "../../lib/copy";
import { classifyPlaybackError } from "../../lib/videoPlayback";
import { uploadUrl } from "../../lib/videoUpload";
import { formatDuration } from "../../lib/videoFiles";
import {
  MAX_SEGMENTS,
  type HighlightSets,
  firstPlayable,
  focusPosition,
  highlightPeople,
  isReady,
  readWatched,
  runningTime,
  saveWatched,
  stepPlayable,
  swipeOf,
  selectedHighlights,
  tileShape,
  totalMs,
} from "../../lib/recapHighlights";
import "./highlights-styles";

const text = copy.share.recapPage;

type Playback = { url: string; expiresAt: number };

export type Player = {
  token: string;
  preview: boolean;
  person: string;
  open: boolean;
  queue: server.RecapHighlight[];
  at: number;
  playing: boolean;
  progress: number;
  ended: boolean;
  playlistOpen: boolean;
  controlsShown: boolean;
  hideTimer: number;
  playbacks: Map<number, Playback>;
  pending: Map<number, Promise<Playback | null>>;
  renewed: Set<number>;
  unplayable: Set<number>;
  watched: Set<number> | null;
  turn: number;
  video: HTMLVideoElement | null;
  frameRequest: number | null;
  frameReady: boolean;
  retriedFrame: boolean;
  opener: HTMLElement | null;
  touch: { x: number; y: number } | null;
  onKey: ((event: KeyboardEvent) => void) | null;
};

export const usePlayer = vlens.declareHook(
  (token: string, preview: boolean): Player => ({
    token,
    preview,
    person: "",
    open: false,
    queue: [],
    at: 0,
    playing: false,
    progress: 0,
    ended: false,
    playlistOpen: false,
    controlsShown: true,
    hideTimer: 0,
    playbacks: new Map(),
    pending: new Map(),
    renewed: new Set(),
    unplayable: new Set(),
    watched: null,
    turn: 0,
    video: null,
    frameRequest: null,
    frameReady: false,
    retriedFrame: false,
    opener: null,
    touch: null,
    onKey: null,
  })
);

function storage(): Storage | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

function watched(player: Player): Set<number> {
  if (!player.watched)
    player.watched = player.preview ? new Set() : readWatched(storage(), player.token);
  return player.watched;
}

function markWatched(player: Player, highlight: server.RecapHighlight) {
  const seen = watched(player);
  if (seen.has(highlight.index) || player.preview) return;
  seen.add(highlight.index);
  saveWatched(storage(), player.token, seen);
}

const fresh = (playback: Playback | undefined) =>
  !!playback && classifyPlaybackError(0, null, Date.now(), playback.expiresAt) !== "expired";

/** Asks for a clip's signed playback once; a clip still being prepared comes back null. */
export function preparePlayback(
  player: Player,
  highlight: server.RecapHighlight,
  renew = false
): Promise<Playback | null> {
  if (player.preview || !isReady(highlight)) return Promise.resolve(null);
  const known = player.playbacks.get(highlight.index);
  if (!renew && fresh(known)) return Promise.resolve(known!);
  const inFlight = player.pending.get(highlight.index);
  if (!renew && inFlight) return inFlight;
  const request = server
    .GetRecapHighlightPlayback({ token: player.token, index: highlight.index })
    .then(([resp]) => {
      player.pending.delete(highlight.index);
      if (!resp?.playbackUrl) return null;
      const playback = { url: resp.playbackUrl, expiresAt: new Date(resp.expiresAt).getTime() };
      player.playbacks.set(highlight.index, playback);
      return playback;
    });
  player.pending.set(highlight.index, request);
  return request;
}

function skipped(player: Player) {
  return (highlight: server.RecapHighlight) => player.unplayable.has(highlight.index);
}

function setPerson(player: Player, person: string) {
  player.person = player.person === person ? "" : person;
  vlens.scheduleRedraw();
}

export function choosePerson(player: Player, person: string) {
  player.person = person;
  vlens.scheduleRedraw();
  requestAnimationFrame(() => {
    const section = document.getElementById("recap-highlights");
    section?.focus({ preventScroll: true });
    section?.scrollIntoView({ behavior: smoothness(), block: "start" });
  });
}

const smoothness = (): ScrollBehavior =>
  window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";

let lockedAt: number | null = null;

export function keepDialogFocus(event: KeyboardEvent, dialog: HTMLElement | null) {
  if (!dialog) return;
  const controls = Array.from(
    dialog.querySelectorAll<HTMLElement>("button:enabled, a[href]")
  ).filter(control => control.getClientRects().length > 0);
  const focused = controls.findIndex(control => control === document.activeElement);
  const boundary = event.shiftKey ? 0 : controls.length - 1;
  if (focused !== -1 && focused !== boundary) return;

  event.preventDefault();
  const next = event.shiftKey ? controls[controls.length - 1] : controls[0];
  (next ?? dialog).focus({ preventScroll: true });
}

/** Holds the page still behind a full-screen viewer, and puts it back exactly where it was. */
export function lockPage(locked: boolean) {
  const body = document.body;
  if (locked && lockedAt === null) {
    lockedAt = window.scrollY;
    body.style.top = `-${lockedAt}px`;
    document.documentElement.classList.add("recap-viewer-open");
  } else if (!locked && lockedAt !== null) {
    const top = lockedAt;
    lockedAt = null;
    document.documentElement.classList.remove("recap-viewer-open");
    body.style.top = "";
    window.scrollTo({ top, behavior: "instant" as ScrollBehavior });
  }
}

/**
 * Opens the player inside the tap, which iOS Safari needs before it lets the
 * one video element play; every later clip reuses that element.
 */
export function openPlayer(
  player: Player,
  queue: server.RecapHighlight[],
  start: number,
  event?: Event
) {
  if (player.preview) return;
  const at = stepPlayable(queue, Math.max(0, start), 1, skipped(player));
  if (at < 0) return;
  player.opener = (event?.currentTarget as HTMLElement | null) ?? null;
  player.queue = queue;
  player.open = true;
  player.ended = false;
  player.playlistOpen = false;
  lockPage(true);
  // Make the video visible before play(), while the tap still grants playback permission.
  player.video?.parentElement?.classList.add("is-open");
  if (!player.onKey) {
    player.onKey = event => onPlayerKey(player, event);
    document.addEventListener("keydown", player.onKey);
  }
  showControls(player);
  play(player, at, true);
  requestAnimationFrame(() => document.getElementById("recap-player")?.focus());
}

export function closePlayer(player: Player) {
  if (!player.open) return;
  player.turn++;
  player.open = false;
  player.playing = false;
  cancelFrameRequest(player);
  player.video?.pause();
  lockPage(false);
  if (player.onKey) document.removeEventListener("keydown", player.onKey);
  player.onKey = null;
  window.clearTimeout(player.hideTimer);
  const opener = player.opener;
  player.opener = null;
  vlens.scheduleRedraw();
  opener?.focus({ preventScroll: true });
}

function play(player: Player, at: number, inGesture = false) {
  const video = player.video;
  const highlight = player.queue[at];
  if (!video || !highlight) return;
  const turn = ++player.turn;
  cancelFrameRequest(player);
  player.frameReady = false;
  player.retriedFrame = false;
  player.at = at;
  player.progress = 0;
  player.ended = false;
  showControls(player);
  const known = player.playbacks.get(highlight.index);
  if (fresh(known)) {
    start(player, video, known!);
  } else {
    video.pause();
    if (inGesture && !video.getAttribute("src")) video.play().catch(() => {});
    void preparePlayback(player, highlight).then(playback => {
      if (player.turn !== turn || !player.open) return;
      if (!playback) {
        player.unplayable.add(highlight.index);
        advance(player, 1);
        return;
      }
      start(player, video, playback);
    });
  }
  const next = stepPlayable(player.queue, at + 1, 1, skipped(player));
  if (next >= 0) void preparePlayback(player, player.queue[next]);
}

function cancelFrameRequest(player: Player) {
  if (player.frameRequest === null) return;
  player.video?.cancelVideoFrameCallback(player.frameRequest);
  player.frameRequest = null;
}

function showVideoFrame(player: Player) {
  if (player.frameReady) return;
  player.frameReady = true;
  showControls(player);
}

function start(player: Player, video: HTMLVideoElement, playback: Playback) {
  const src = uploadUrl(playback.url);
  cancelFrameRequest(player);
  player.frameReady = false;
  player.retriedFrame = false;
  if (video.getAttribute("src") !== src) video.src = src;
  else if (video.error) video.load();
  else video.currentTime = 0;
  if (video.requestVideoFrameCallback) {
    const turn = player.turn;
    player.frameRequest = video.requestVideoFrameCallback(() => {
      if (!player.open || player.turn !== turn) return;
      player.frameRequest = null;
      showVideoFrame(player);
    });
  }
  video.play().catch(() => {});
}

function advance(player: Player, direction: 1 | -1) {
  const at = stepPlayable(player.queue, player.at + direction, direction, skipped(player));
  if (at >= 0) {
    play(player, at);
    return;
  }
  if (direction === 1) {
    player.ended = true;
    player.playing = false;
    player.controlsShown = true;
    vlens.scheduleRedraw();
  }
}

function jumpTo(player: Player, at: number) {
  player.playlistOpen = false;
  document.getElementById("recap-player")?.focus({ preventScroll: true });
  player.unplayable.delete(player.queue[at]?.index);
  play(player, at, true);
}

function togglePlay(player: Player) {
  const video = player.video;
  if (!video) return;
  if (player.ended) {
    replay(player);
  } else if (video.paused) {
    video.play().catch(() => {});
  } else {
    video.pause();
  }
}

function replay(player: Player) {
  player.unplayable.clear();
  const first = stepPlayable(player.queue, 0, 1);
  if (first >= 0) play(player, first, true);
}

function showControls(player: Player) {
  player.controlsShown = true;
  window.clearTimeout(player.hideTimer);
  player.hideTimer = window.setTimeout(() => {
    if (player.playing && player.frameReady && !player.playlistOpen) {
      player.controlsShown = false;
      vlens.scheduleRedraw();
    }
  }, 2800);
  vlens.scheduleRedraw();
}

function onStageTap(player: Player) {
  if (!player.controlsShown) {
    showControls(player);
    return;
  }
  togglePlay(player);
  showControls(player);
}

function onVideoRef(player: Player, video: HTMLVideoElement | null) {
  if (!video) cancelFrameRequest(player);
  player.video = video;
}

function onPlayState(player: Player, event: Event) {
  player.playing = !(event.currentTarget as HTMLVideoElement).paused;
  if (player.playing) showControls(player);
  else {
    player.controlsShown = true;
    vlens.scheduleRedraw();
  }
}

function onPlaying(player: Player, event: Event) {
  const video = event.currentTarget as HTMLVideoElement;
  if (player.open && !video.requestVideoFrameCallback) showVideoFrame(player);
}

function onTimeUpdate(player: Player, event: Event) {
  const video = event.currentTarget as HTMLVideoElement;
  if (!player.open || !video.duration || !isFinite(video.duration)) return;
  // If the audio clock runs without a presented frame, one in-place seek can wake the decoder.
  if (
    !player.frameReady &&
    !player.retriedFrame &&
    player.frameRequest !== null &&
    !video.paused &&
    !video.seeking &&
    video.currentTime >= Math.min(0.5, video.duration / 2) &&
    video.seekable.length > 0 &&
    video.currentTime - 0.05 >= video.seekable.start(0) &&
    video.currentTime <= video.seekable.end(0)
  ) {
    player.retriedFrame = true;
    video.currentTime -= 0.05;
  }
  player.progress = Math.min(1, video.currentTime / video.duration);
  if (player.progress > 0.8) markWatched(player, player.queue[player.at]);
  vlens.scheduleRedraw();
}

function onEnded(player: Player) {
  if (!player.open) return;
  const current = player.queue[player.at];
  if (current) markWatched(player, current);
  advance(player, 1);
}

/** A clip whose link has lapsed gets one fresh link; one that still fails is skipped. */
function onError(player: Player) {
  const current = player.queue[player.at];
  if (!player.open || !current || !player.video?.getAttribute("src")) return;
  const turn = player.turn;
  if (!player.renewed.has(current.index)) {
    player.renewed.add(current.index);
    void preparePlayback(player, current, true).then(playback => {
      if (player.turn !== turn || !player.open) return;
      if (playback && player.video) start(player, player.video, playback);
      else {
        player.unplayable.add(current.index);
        advance(player, 1);
      }
    });
    return;
  }
  player.unplayable.add(current.index);
  advance(player, 1);
}

function onPlayerKey(player: Player, event: KeyboardEvent) {
  if (event.key === "Tab") {
    keepDialogFocus(event, document.getElementById("recap-player"));
    return;
  }
  const keys: Record<string, () => void> = {
    Escape: () => (player.playlistOpen ? togglePlaylist(player) : closePlayer(player)),
    ArrowRight: () => advance(player, 1),
    ArrowLeft: () => advance(player, -1),
    " ": () => togglePlay(player),
    k: () => togglePlay(player),
  };
  const action = keys[event.key];
  if (!action) return;
  const onButton = (event.target as HTMLElement).tagName === "BUTTON";
  if (event.key === " " && onButton) return;
  event.preventDefault();
  action();
  showControls(player);
}

function onTouchStart(player: Player, event: TouchEvent) {
  const touch = event.touches[0];
  player.touch =
    event.touches.length === 1 && touch ? { x: touch.clientX, y: touch.clientY } : null;
}

function onTouchEnd(player: Player, event: TouchEvent) {
  const begin = player.touch;
  const touch = event.changedTouches[0];
  player.touch = null;
  if (!begin || !touch || player.playlistOpen) return;
  const swipe = swipeOf(touch.clientX - begin.x, touch.clientY - begin.y);
  if (!swipe) return;
  event.preventDefault();
  if (swipe === "close") closePlayer(player);
  else advance(player, swipe === "next" ? 1 : -1);
}

function togglePlaylist(player: Player) {
  player.playlistOpen = !player.playlistOpen;
  showControls(player);
}

export const clipLabel = (highlight: server.RecapHighlight) =>
  highlight.title || text.clipPeople(highlight.names ?? []);

const Poster = ({
  highlight,
  sizes = "medium",
}: {
  highlight: server.RecapHighlight;
  sizes?: "medium" | "";
}) => (
  <img
    src={sizes ? `${highlight.url}?size=${sizes}` : highlight.url}
    alt=""
    loading="lazy"
    decoding="async"
    style={{ objectPosition: focusPosition(highlight) }}
    onError={hideBroken}
  />
);

function hideBroken(event: Event) {
  (event.currentTarget as HTMLElement).style.visibility = "hidden";
}

/** The one big way in: the selected highlights' first poster, how many clips and how long they run. */
const WatchHighlights = ({ player, sets }: { player: Player; sets: HighlightSets }) => {
  const { person, highlights: shown } = selectedHighlights(sets, player.person);
  const ready = shown.filter(isReady);
  const featured = firstPlayable(shown);
  if (!featured) return null;
  if (!player.preview && isReady(featured)) void preparePlayback(player, featured);
  const label = person ? text.watchPerson(person) : text.watchHighlights;
  const meta = ready.length
    ? [text.clipCount(ready.length), runningTime(totalMs(ready))].join(" · ")
    : shown.some(clip => clip.status === "processing")
      ? text.highlightsPreparing
      : text.highlightsUnavailable;
  return (
    <div className="highlights-feature">
      <button
        type="button"
        className={`highlights-feature-poster${tileShape([featured]) === "portrait" ? " is-portrait" : ""}`}
        disabled={player.preview || ready.length === 0}
        aria-label={`${label}, ${meta}`}
        onClick={vlens.cachePartial(onFeatureTap, player, shown)}
      >
        <Poster highlight={featured} sizes="" />
        <span className="highlights-feature-shade" aria-hidden="true" />
        <span className="highlights-feature-text" aria-hidden="true">
          <span className="highlights-feature-play">
            <PlayGlyph />
          </span>
          <span className="highlights-feature-label">{label}</span>
          <span className="highlights-feature-meta">{meta}</span>
        </span>
      </button>
      {player.preview && <p className="highlights-note">{text.previewPlayback}</p>}
    </div>
  );
};

function onFeatureTap(player: Player, queue: server.RecapHighlight[], event: Event) {
  openPlayer(player, queue, 0, event);
}

const PlayGlyph = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
    <path d="M8 5.5v13l10.5-6.5z" />
  </svg>
);

const PauseGlyph = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
    <path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z" />
  </svg>
);

const StepGlyph = ({ back = false }: { back?: boolean }) => (
  <svg
    viewBox="0 0 24 24"
    aria-hidden="true"
    focusable="false"
    style={back ? { transform: "scaleX(-1)" } : undefined}
  >
    <path d="M6 5.5v13l9-6.5zM16 5h2.5v14H16z" />
  </svg>
);

export type PortraitOf = (name: string) => server.RecapPerson | undefined;

export const PersonFilter = ({
  player,
  sets,
  showLabel,
  portraitOf,
}: {
  player: Player;
  sets: HighlightSets;
  showLabel: string;
  portraitOf: PortraitOf;
}) => {
  const people = highlightPeople(sets);
  if (people.length === 0) return null;
  const selected = selectedHighlights(sets, player.person).person;
  const chip = (label: string, value: string) => {
    const person = value ? portraitOf(value) : undefined;
    return (
      <button
        key={value}
        type="button"
        className="highlights-chip"
        aria-pressed={selected === value}
        onClick={vlens.cachePartial(setPerson, player, value)}
      >
        {person && <Portrait person={person} size="small" />}
        {label}
      </button>
    );
  };
  return (
    <div className="highlights-chips" role="group" aria-label={text.highlightPeople}>
      {(sets.highlights ?? []).length > 0 && chip(showLabel, "")}
      {people.map(name => chip(name, name))}
    </div>
  );
};

export const Portrait = ({
  person,
  size,
}: {
  person: server.RecapPerson;
  size: "small" | "large";
}) => (
  <span className={`recap-portrait is-${size}`} aria-hidden="true">
    <img
      src={`${person.portrait}?size=medium`}
      alt=""
      loading="lazy"
      style={{
        transform: `scale(${person.cropScale || 1})`,
        transformOrigin: `${person.cropX || 50}% ${person.cropY || 50}%`,
      }}
      onError={hideBroken}
    />
  </span>
);

/** The selected highlights at a glance: compact tiles in the clips' own orientation. */
export const ClipGallery = ({
  player,
  sets,
  showLabel,
  portraitOf,
}: {
  player: Player;
  sets: HighlightSets;
  showLabel: string;
  portraitOf: PortraitOf;
}) => {
  const shown = selectedHighlights(sets, player.person).highlights;
  if (shown.length === 0) return null;
  const seen = watched(player);
  const shape = tileShape(shown);
  return (
    <section
      id="recap-highlights"
      className="highlights-gallery"
      aria-labelledby="recap-highlights-title"
      tabIndex={-1}
    >
      <div className="highlights-gallery-head">
        <h2 id="recap-highlights-title" className="recap-section-title">
          {text.highlights}
        </h2>
        <span className="highlights-gallery-count">{text.clipCount(shown.length)}</span>
      </div>
      <PersonFilter player={player} sets={sets} showLabel={showLabel} portraitOf={portraitOf} />
      <WatchHighlights player={player} sets={sets} />
      <ul className={`highlights-grid is-${shape}`}>
        {shown.map((highlight, n) => {
          const ready = isReady(highlight);
          const label = clipLabel(highlight);
          const unavailable = highlight.status === "unavailable";
          const watchedNow = seen.has(highlight.index);
          return (
            <li key={highlight.index} className="highlights-tile-item">
              <button
                type="button"
                className={`highlights-tile${ready ? "" : " is-preparing"}${watchedNow ? " is-watched" : ""}`}
                disabled={!ready || player.preview}
                aria-label={
                  ready
                    ? text.playClipNamed(n + 1, label, formatDuration(highlight.durationMs))
                    : unavailable
                      ? text.clipUnavailableNamed(n + 1, label)
                      : text.clipPreparingNamed(n + 1, label)
                }
                onPointerDown={vlens.cachePartial(warmUp, player, highlight)}
                onClick={vlens.cachePartial(openPlayer, player, shown, n)}
              >
                <Poster highlight={highlight} />
                <span className="highlights-tile-shade" aria-hidden="true" />
                {ready ? (
                  <span className="highlights-tile-duration" aria-hidden="true">
                    {watchedNow && <span className="highlights-tile-seen">✓</span>}
                    {formatDuration(highlight.durationMs)}
                  </span>
                ) : (
                  <span className="highlights-tile-status" aria-hidden="true">
                    {unavailable ? text.clipUnavailable : text.preparing}
                  </span>
                )}
                {label && (
                  <span className="highlights-tile-title" aria-hidden="true">
                    {label}
                  </span>
                )}
                {ready && (
                  <span className="highlights-tile-play" aria-hidden="true">
                    <PlayGlyph />
                  </span>
                )}
              </button>
              {highlight.downloadUrl && (
                <a
                  className="recap-download"
                  href={uploadUrl(highlight.downloadUrl)}
                  download
                  aria-label={text.downloadClipNamed(n + 1, label)}
                >
                  {text.downloadClip}
                </a>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
};

function warmUp(player: Player, highlight: server.RecapHighlight) {
  void preparePlayback(player, highlight);
}

/** The player is always in the page, so the first tap can start its video at once. */
export const HighlightsPlayer = ({ player }: { player: Player }) => {
  if (player.preview) return null;
  const current = player.queue[player.at];
  const total = player.queue.length;
  const segments = total > 0 && total <= MAX_SEGMENTS;
  const people = current?.names ?? [];
  const controls = player.controlsShown || !player.playing || player.ended;
  return (
    <div
      id="recap-player"
      className={`highlights-player${player.open ? " is-open" : ""}${controls ? " shows-controls" : ""}`}
      role="dialog"
      aria-modal="true"
      aria-hidden={!player.open}
      aria-label={text.player}
      tabIndex={-1}
      onTouchStart={vlens.cachePartial(onTouchStart, player)}
      onTouchEnd={vlens.cachePartial(onTouchEnd, player)}
      onPointerMove={
        player.open && !controls ? vlens.cachePartial(showControls, player) : undefined
      }
    >
      <video
        ref={vlens.cachePartial(onVideoRef, player)}
        className="highlights-video"
        playsInline
        preload="auto"
        aria-label={current ? clipLabel(current) || text.clip(player.at + 1) : text.player}
        onClick={vlens.cachePartial(onStageTap, player)}
        onPlay={vlens.cachePartial(onPlayState, player)}
        onPause={vlens.cachePartial(onPlayState, player)}
        onPlaying={vlens.cachePartial(onPlaying, player)}
        onTimeUpdate={vlens.cachePartial(onTimeUpdate, player)}
        onEnded={vlens.cachePartial(onEnded, player)}
        onError={vlens.cachePartial(onError, player)}
      />
      {player.open && current && (
        <>
          {!player.frameReady && (
            <img className="highlights-video-poster" src={current.url} alt="" />
          )}
          <div className="highlights-top">
            <button
              type="button"
              className="highlights-icon-button"
              aria-label={text.closePlayer}
              onClick={vlens.cachePartial(closePlayer, player)}
            >
              <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
                <path d="M6.4 5 5 6.4 10.6 12 5 17.6 6.4 19l5.6-5.6 5.6 5.6 1.4-1.4-5.6-5.6L19 6.4 17.6 5 12 10.6z" />
              </svg>
            </button>
            <span className="highlights-position" aria-live="polite">
              {text.position(player.at + 1, total)}
            </span>
            <button
              type="button"
              className="highlights-text-button"
              aria-expanded={player.playlistOpen}
              aria-controls="recap-player-playlist"
              onClick={vlens.cachePartial(togglePlaylist, player)}
            >
              {text.allClips}
            </button>
          </div>
          {player.ended && (
            <div className="highlights-end">
              <p>{text.highlightsDone(total)}</p>
              <div className="highlights-end-actions">
                <button
                  type="button"
                  className="highlights-pill"
                  onClick={vlens.cachePartial(replay, player)}
                >
                  {text.watchAgain}
                </button>
                <button
                  type="button"
                  className="highlights-pill is-quiet"
                  onClick={vlens.cachePartial(closePlayer, player)}
                >
                  {text.backToRecap}
                </button>
              </div>
            </div>
          )}
          <div className="highlights-bottom">
            <div className="highlights-caption">
              <p className="highlights-caption-title">
                {clipLabel(current) || text.clip(player.at + 1)}
              </p>
              {current.title && people.length > 0 && (
                <p className="highlights-caption-people">{text.clipPeople(people)}</p>
              )}
            </div>
            {segments ? (
              <div className="highlights-segments" aria-hidden="true">
                {player.queue.map((highlight, i) => (
                  <span
                    key={highlight.index}
                    className={`highlights-segment${player.unplayable.has(highlight.index) || !isReady(highlight) ? " is-skipped" : ""}`}
                  >
                    <span
                      style={{
                        transform: `scaleX(${i < player.at ? 1 : i === player.at ? player.progress : 0})`,
                      }}
                    />
                  </span>
                ))}
              </div>
            ) : (
              <div className="highlights-segments" aria-hidden="true">
                <span className="highlights-segment">
                  <span
                    style={{
                      transform: `scaleX(${(player.at + player.progress) / Math.max(1, total)})`,
                    }}
                  />
                </span>
              </div>
            )}
            <div className="highlights-controls">
              <button
                type="button"
                className="highlights-icon-button"
                aria-label={text.previousClip}
                disabled={stepPlayable(player.queue, player.at - 1, -1, skipped(player)) < 0}
                onClick={vlens.cachePartial(advance, player, -1)}
              >
                <StepGlyph back />
              </button>
              <button
                type="button"
                className="highlights-icon-button is-main"
                aria-label={player.playing ? text.pause : text.play}
                onClick={vlens.cachePartial(togglePlay, player)}
              >
                {player.playing ? <PauseGlyph /> : <PlayGlyph />}
              </button>
              <button
                type="button"
                className="highlights-icon-button"
                aria-label={text.nextClip}
                disabled={stepPlayable(player.queue, player.at + 1, 1, skipped(player)) < 0}
                onClick={vlens.cachePartial(advance, player, 1)}
              >
                <StepGlyph />
              </button>
            </div>
          </div>
          {player.playlistOpen && (
            <div
              id="recap-player-playlist"
              className="highlights-playlist"
              role="region"
              aria-label={text.allClips}
            >
              <ol>
                {player.queue.map((highlight, i) => {
                  const playable = isReady(highlight) && !player.unplayable.has(highlight.index);
                  return (
                    <li key={highlight.index}>
                      <button
                        type="button"
                        className="highlights-playlist-item"
                        aria-current={i === player.at ? "true" : undefined}
                        disabled={!isReady(highlight)}
                        onClick={vlens.cachePartial(jumpTo, player, i)}
                      >
                        <span className="highlights-playlist-thumb">
                          <Poster highlight={highlight} />
                        </span>
                        <span className="highlights-playlist-text">
                          <span className="highlights-playlist-title">
                            {clipLabel(highlight) || text.clip(i + 1)}
                          </span>
                          <span className="highlights-playlist-meta">
                            {playable
                              ? formatDuration(highlight.durationMs)
                              : text.unavailableShort}
                            {watched(player).has(highlight.index) ? ` · ${text.watched}` : ""}
                          </span>
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ol>
            </div>
          )}
        </>
      )}
    </div>
  );
};

export const hasHighlights = (highlights: server.RecapHighlight[] | null | undefined) =>
  (highlights ?? []).length > 0;

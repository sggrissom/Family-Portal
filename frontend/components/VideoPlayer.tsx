import * as preact from "preact";
import * as vlens from "vlens";
import * as core from "vlens/core";
import { Download, Maximize, Pause, Play, RotateCcw, Volume2, VolumeX } from "lucide-preact";
import * as server from "../server";
import { Icon } from "./Icon";
import { FullImage } from "./ResponsiveImage";
import { usePhotoStatus, Status } from "../hooks/usePhotoStatus";
import { canProbablyPlay, classifyPlaybackError, type PlaybackProblem } from "../lib/videoPlayback";
import { uploadUrl } from "../lib/videoUpload";
import { formatDuration } from "../lib/videoFiles";
import { clipLengthMs, toClipMs, toVideoMs, type ClipBounds } from "../lib/clipTimes";
import { VideoTranscript } from "./VideoTranscript";
import "./video-styles";

type PlayerState = {
  photoId: number;
  playback: server.GetVideoPlaybackResponse | null;
  problem: PlaybackProblem | "";
  forcePlay: boolean;
  resumeAt: number;
  resumePlaying: boolean;
  position: number;
  playing: boolean;
  renewals: number;
  watching: boolean;
  element: HTMLVideoElement | null;
  attempt: number;
  renewing: boolean;
  clip: ClipBounds | null;
  loop: boolean;
  ticking: HTMLVideoElement | null;
  stage: HTMLElement | null;
  onTime: ((seconds: number) => void) | null;
  playRequest: number;
};

const usePlayerState = vlens.declareHook(
  (): PlayerState => ({
    photoId: 0,
    playback: null,
    problem: "",
    forcePlay: false,
    resumeAt: 0,
    resumePlaying: false,
    position: 0,
    playing: false,
    renewals: 0,
    watching: false,
    element: null,
    attempt: 0,
    renewing: false,
    clip: null,
    loop: false,
    ticking: null,
    stage: null,
    onTime: null,
    playRequest: 0,
  })
);

const MAX_RENEWALS = 3;

async function probe(url: string): Promise<number | null> {
  try {
    const resp = await window.fetch(uploadUrl(url), {
      headers: { Range: "bytes=0-0" },
      credentials: "omit",
    });
    // Some servers ignore Range; don't keep downloading an entire video.
    await resp.body?.cancel();
    return resp.status;
  } catch {
    return null;
  }
}

async function renew(state: PlayerState) {
  if (state.renewing) return;
  state.renewing = true;
  const photoId = state.photoId;
  const attempt = ++state.attempt;
  state.resumeAt = state.position;
  state.resumePlaying = state.playing;
  state.renewals++;
  const [fresh] = await server.GetVideoPlayback({ id: photoId });
  if (state.photoId !== photoId || state.attempt !== attempt) return;
  state.renewing = false;
  if (fresh) {
    state.playback = fresh;
    state.problem = "";
    // A redraw during the request may already have mounted the old URL.
    state.attempt++;
  } else {
    state.problem = "network";
  }
  vlens.scheduleRedraw();
}

async function onPlaybackError(state: PlayerState, event: Event) {
  const video = event.currentTarget as HTMLVideoElement;
  const playback = state.playback;
  if (!playback || state.element !== video || state.renewing) return;
  const attempt = state.attempt;
  const errorCode = video.error?.code ?? 0;
  const status = await probe(video.currentSrc || playback.playbackUrl);
  if (
    state.attempt !== attempt ||
    state.playback !== playback ||
    state.element !== video ||
    !video.error
  )
    return;
  const problem = classifyPlaybackError(
    errorCode,
    status,
    Date.now(),
    new Date(playback.expiresAt).getTime()
  );
  if (problem === "expired" && state.renewals < MAX_RENEWALS) {
    await renew(state);
    return;
  }
  state.problem = problem === "expired" ? "network" : problem;
  vlens.scheduleRedraw();
}

// Only the current link's progress counts: a failed load resets the element
// to the start before its error arrives.
function onProgress(state: PlayerState, event: Event) {
  const video = event.currentTarget as HTMLVideoElement;
  if (video.error || video.readyState < 1 || !state.playback) return;
  if (!video.currentSrc.endsWith(state.playback.playbackUrl)) return;
  holdInside(state, video);
  state.position = video.currentTime;
  state.playing = !video.paused;
  state.onTime?.(video.currentTime);
  if (state.clip) vlens.scheduleRedraw();
}

// Seconds don't round-trip to whole milliseconds (32.3 s reads back as
// 32299.999… ms), so edges are compared with a millisecond of slack.
const SLACK_MS = 1;
const beforeStart = (clip: ClipBounds, ms: number) => ms < clip.startMs - SLACK_MS;
const atEnd = (clip: ClipBounds, ms: number) => ms >= clip.endMs - SLACK_MS;

function insideClip(clip: ClipBounds, seconds: number): number {
  const ms = seconds * 1000;
  return beforeStart(clip, ms) || atEnd(clip, ms) ? clip.startMs / 1000 : seconds;
}

function holdInside(state: PlayerState, video: HTMLVideoElement) {
  const clip = state.clip;
  if (!clip) return;
  const ms = video.currentTime * 1000;
  if (beforeStart(clip, ms)) {
    video.currentTime = clip.startMs / 1000;
  } else if (atEnd(clip, ms)) {
    if (state.loop && !video.paused) {
      video.currentTime = clip.startMs / 1000;
    } else {
      video.pause();
      if (Math.abs(ms - clip.endMs) > SLACK_MS) video.currentTime = clip.endMs / 1000;
    }
  }
}

function watchClock(state: PlayerState, video: HTMLVideoElement) {
  if (state.ticking === video) return;
  state.ticking = video;
  const tick = () => {
    if (state.element !== video || video.paused || !state.clip) {
      if (state.ticking === video) state.ticking = null;
      return;
    }
    holdInside(state, video);
    state.position = video.currentTime;
    vlens.scheduleRedraw();
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

function onPlay(state: PlayerState, event: Event) {
  const video = event.currentTarget as HTMLVideoElement;
  const clip = state.clip;
  if (clip) {
    video.currentTime = insideClip(clip, video.currentTime);
    watchClock(state, video);
  }
  onProgress(state, event);
}

function onLoadedMetadata(state: PlayerState, event: Event) {
  const video = event.currentTarget as HTMLVideoElement;
  if (state.clip) {
    video.currentTime = insideClip(state.clip, state.resumeAt);
    state.resumeAt = 0;
  } else if (state.resumeAt > 0) {
    video.currentTime = state.resumeAt;
    state.resumeAt = 0;
  }
  if (state.resumePlaying) {
    state.resumePlaying = false;
    video.play().catch(() => {});
  }
}

// iOS Safari hands <track> elements to AVFoundation, which then refuses to play
// the video at all, so captions are built from the transcript in script.
const captionTracks = new WeakMap<
  HTMLVideoElement,
  { track: TextTrack; segments: server.TranscriptSegment[]; bounds: string }
>();

function syncCaptions(
  video: HTMLVideoElement,
  transcript: server.GetVideoTranscriptResponse | null,
  clip: ClipBounds | null
) {
  const segments = transcript?.captionUrl ? transcript.segments : [];
  const bounds = clip ? `${clip.startMs}-${clip.endMs}` : "";
  let entry = captionTracks.get(video);
  if (entry?.segments === segments && entry.bounds === bounds) return;
  if (!entry) {
    if (segments.length === 0) return;
    const label = transcript?.automatic ? "English (automatic)" : "English";
    entry = {
      track: video.addTextTrack("captions", label, transcript?.language || "en"),
      segments,
      bounds,
    };
    captionTracks.set(video, entry);
  }
  entry.segments = segments;
  entry.bounds = bounds;
  const track = entry.track;
  for (const cue of Array.from(track.cues ?? [])) track.removeCue(cue);
  for (const s of segments) {
    const startMs = clip ? Math.max(s.startMs, clip.startMs) : s.startMs;
    const endMs = clip ? Math.min(s.endMs, clip.endMs) : s.endMs;
    if (endMs > startMs) track.addCue(new VTTCue(startMs / 1000, endMs / 1000, s.text));
  }
}

function retry(state: PlayerState) {
  state.renewals = 0;
  renew(state);
}

function playAnyway(state: PlayerState) {
  state.forcePlay = true;
  state.problem = "";
  vlens.scheduleRedraw();
}

const Poster = ({ photo }: { photo: server.Image }) =>
  photo.filePath ? (
    <div className="video-player-poster">
      <FullImage photoId={photo.id} alt={photo.title} />
    </div>
  ) : null;

const DownloadLink = ({ playback }: { playback: server.GetVideoPlaybackResponse }) =>
  playback.downloadUrl ? (
    <a
      className="btn btn-secondary"
      href={uploadUrl(playback.downloadUrl)}
      download={playback.originalFilename}
    >
      <Icon symbol={Download} /> Download original
    </a>
  ) : null;

function seek(state: PlayerState, seconds: number) {
  const video = state.element;
  if (!video) return;
  video.currentTime = state.clip ? insideClip(state.clip, seconds) : seconds;
  video.play().catch(() => {});
}

function applyBounds(
  state: PlayerState,
  clip: ClipBounds | null,
  play: boolean,
  requested: boolean
) {
  const changed = clip?.startMs !== state.clip?.startMs || clip?.endMs !== state.clip?.endMs;
  state.clip = clip;
  if ((!changed && !requested) || !clip) return;
  const video = state.element;
  if (video && video.readyState >= 1) {
    video.currentTime = clip.startMs / 1000;
    state.position = video.currentTime;
    if (play && video.paused) video.play().catch(() => {});
    else if (!video.paused) watchClock(state, video);
  } else {
    state.resumeAt = clip.startMs / 1000;
    if (play) state.resumePlaying = true;
  }
}

function scrubTo(state: PlayerState, clip: ClipBounds, event: Event) {
  const video = state.element;
  if (!video) return;
  const clipSeconds = Number((event.currentTarget as HTMLInputElement).value);
  video.currentTime = toVideoMs(clip, clipSeconds * 1000) / 1000;
  state.position = video.currentTime;
  vlens.scheduleRedraw();
}

function togglePlay(state: PlayerState) {
  const video = state.element;
  if (!video) return;
  if (video.paused) video.play().catch(() => {});
  else video.pause();
}

function toggleMute(state: PlayerState) {
  const video = state.element;
  if (!video) return;
  video.muted = !video.muted;
  vlens.scheduleRedraw();
}

function setVolume(state: PlayerState, event: Event) {
  const video = state.element;
  if (!video) return;
  const volume = Number((event.currentTarget as HTMLInputElement).value);
  video.volume = volume;
  video.muted = volume === 0;
  vlens.scheduleRedraw();
}

function toggleFullscreen(state: PlayerState) {
  if (document.fullscreenElement) {
    document.exitFullscreen().catch(() => {});
    return;
  }
  const stage = state.stage;
  if (stage?.requestFullscreen) {
    stage.requestFullscreen().catch(() => {});
    return;
  }
  const video = state.element as (HTMLVideoElement & { webkitEnterFullscreen?: () => void }) | null;
  video?.webkitEnterFullscreen?.();
}

function clipControls(state: PlayerState, clip: ClipBounds) {
  const lengthMs = clipLengthMs(clip);
  const atMs = toClipMs(clip, state.position * 1000);
  const muted = state.element?.muted ?? false;
  const volume = muted ? 0 : (state.element?.volume ?? 1);
  return (
    <div className="video-clip-controls">
      <button
        className="btn btn-outline"
        aria-label={state.playing ? "Pause" : "Play"}
        onClick={() => togglePlay(state)}
      >
        <Icon symbol={state.playing ? Pause : Play} />
      </button>
      <input
        type="range"
        aria-label="Clip position"
        min={0}
        max={lengthMs / 1000}
        step={0.1}
        value={atMs / 1000}
        onInput={e => scrubTo(state, clip, e)}
      />
      <span className="video-clip-time">
        {formatDuration(atMs)} / {formatDuration(lengthMs)}
      </span>
      <button
        className="btn btn-outline"
        aria-label={muted ? "Unmute" : "Mute"}
        onClick={() => toggleMute(state)}
      >
        <Icon symbol={muted ? VolumeX : Volume2} />
      </button>
      <input
        type="range"
        className="video-clip-volume"
        aria-label="Volume"
        min={0}
        max={1}
        step={0.05}
        value={volume}
        onInput={e => setVolume(state, e)}
      />
      <button
        className="btn btn-outline"
        aria-label="Full screen"
        onClick={() => toggleFullscreen(state)}
      >
        <Icon symbol={Maximize} />
      </button>
    </div>
  );
}

export const VideoPlayer = ({
  photo,
  playback,
  startAt = 0,
  endAt,
  loop = false,
  playOnChange = false,
  playRequest = 0,
  autoPlay = false,
  onTime,
  transcript = null,
}: {
  photo: server.Image;
  playback: server.GetVideoPlaybackResponse | null;
  startAt?: number;
  endAt?: number;
  loop?: boolean;
  playOnChange?: boolean;
  playRequest?: number;
  autoPlay?: boolean;
  onTime?: (seconds: number) => void;
  transcript?: server.GetVideoTranscriptResponse | null;
}) => {
  const state = usePlayerState();
  const clip =
    endAt === undefined
      ? null
      : { startMs: Math.round(startAt * 1000), endMs: Math.round(endAt * 1000) };
  if (state.photoId !== photo.id) {
    state.attempt++;
    Object.assign(state, {
      photoId: photo.id,
      playback,
      problem: "",
      forcePlay: false,
      resumeAt: startAt,
      resumePlaying: autoPlay,
      position: 0,
      playing: false,
      renewals: 0,
      watching: false,
      element: null,
      renewing: false,
      clip,
      ticking: null,
      playRequest,
    });
  }
  const requested = state.playRequest !== playRequest;
  state.playRequest = playRequest;
  applyBounds(state, clip, playOnChange || requested, requested);
  state.loop = loop;
  state.onTime = onTime ?? null;
  const transcriptPanel = (
    <VideoTranscript
      photoId={photo.id}
      transcript={transcript}
      position={state.position}
      onSeek={seconds => seek(state, seconds)}
    />
  );

  const photoStatus = usePhotoStatus();
  const status = photoStatus.getStatus(photo.id);
  const current = status === Status.Unknown ? photo.status : status;

  if (state.watching && current !== Status.Processing && photo.status === Status.Processing) {
    state.watching = false;
    core.replaceRoute(core.getRoute());
  }

  if (current === Status.Processing) {
    if (!state.watching) {
      state.watching = true;
      photoStatus.startMonitoring(photo.id, photo.status);
    }
    return (
      <div className="video-player">
        <Poster photo={photo} />
        <p className="video-player-note" role="status">
          <strong>Still processing</strong>
          This video is being prepared for playback. A long video can take a few minutes; this page
          will update when it's ready.
        </p>
      </div>
    );
  }

  const p = state.playback;
  if (current === Status.Failed || !p) {
    return (
      <div className="video-player">
        <Poster photo={photo} />
        <p className="video-player-note" role="alert">
          <strong>This video can't be played</strong>
          {photo.processingError || p?.processingError || "It couldn't be prepared for playback."}
        </p>
        {p && (
          <div className="video-player-actions">
            <DownloadLink playback={p} />
          </div>
        )}
      </div>
    );
  }

  const likely = canProbablyPlay(
    type => document.createElement("video").canPlayType(type),
    p.mimeType
  );
  if (
    state.problem === "unsupported" ||
    state.problem === "decode" ||
    (!likely && !state.forcePlay)
  ) {
    return (
      <div className="video-player">
        <Poster photo={photo} />
        <p className="video-player-note">
          <strong>
            {state.problem === "decode"
              ? "Playback stopped"
              : "This browser couldn't play this video"}
          </strong>
          {state.problem === "decode"
            ? "The video couldn't be decoded. Try loading it again."
            : "Try loading it again. If it still won't play, its format may not be supported on this device. You can also download the original."}
        </p>
        <div className="video-player-actions">
          <DownloadLink playback={p} />
          {state.problem && (
            <button
              className="btn btn-outline"
              disabled={state.renewing}
              onClick={() => retry(state)}
            >
              <Icon symbol={RotateCcw} /> Try again
            </button>
          )}
          {!likely && state.problem !== "unsupported" && (
            <button className="btn btn-outline" onClick={() => playAnyway(state)}>
              Try playing anyway
            </button>
          )}
        </div>
        {transcriptPanel}
      </div>
    );
  }

  return (
    <div className="video-player">
      <div
        className="video-player-stage"
        ref={el => {
          state.stage = el;
        }}
      >
        <video
          key={`${photo.id}:${state.attempt}:${p.playbackUrl}`}
          ref={el => {
            state.element = el;
            if (el) syncCaptions(el, transcript, state.clip);
          }}
          src={uploadUrl(p.playbackUrl)}
          poster={photo.filePath ? `/api/photo/${photo.id}/xlarge` : undefined}
          controls={!state.clip}
          playsInline
          preload="metadata"
          width={photo.width || undefined}
          height={photo.height || undefined}
          onError={e => onPlaybackError(state, e)}
          onLoadedMetadata={e => onLoadedMetadata(state, e)}
          onTimeUpdate={e => onProgress(state, e)}
          onPlay={e => onPlay(state, e)}
          onPause={e => onProgress(state, e)}
          onEnded={e => {
            if (state.clip && state.loop) {
              e.currentTarget.currentTime = state.clip.startMs / 1000;
              e.currentTarget.play().catch(() => {});
            }
          }}
          onSeeking={e => onProgress(state, e)}
          onSeeked={e => onProgress(state, e)}
          onVolumeChange={() => state.clip && vlens.scheduleRedraw()}
        />
        {state.clip && clipControls(state, state.clip)}
      </div>
      {state.problem === "network" && (
        <p className="video-player-note" role="alert">
          <strong>Playback stopped</strong>
          The connection to the video was lost.{" "}
          <button className="link-button" onClick={() => retry(state)}>
            <Icon symbol={RotateCcw} size={14} /> Try again
          </button>
        </p>
      )}
      {transcriptPanel}
    </div>
  );
};

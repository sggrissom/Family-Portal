import * as preact from "preact";
import * as vlens from "vlens";
import * as server from "../../server";
import { FocusPicker } from "../../components/FocusPicker";
import { uploadUrl } from "../../lib/videoUpload";
import { clipTime, posterFrames } from "../../lib/clipTimes";
import { defaultFocus, tileFrame } from "../../lib/recapHighlights";

const FRAME_WIDTH = 160;

type Strip = {
  src: string;
  times: number[];
  job: number;
  video: HTMLVideoElement | null;
  canvases: (HTMLCanvasElement | null)[];
  poster: HTMLCanvasElement | null;
  posterMs: number;
  drawn: Set<number>;
  failed: boolean;
};

const useStrip = vlens.declareHook(
  (videoId: number): Strip => ({
    src: "",
    times: [],
    job: 0,
    video: null,
    canvases: [],
    poster: null,
    posterMs: -1,
    drawn: new Set(),
    failed: false,
  })
);

function seek(video: HTMLVideoElement, ms: number): Promise<boolean> {
  return new Promise(resolve => {
    const done = (ok: boolean) => {
      video.removeEventListener("seeked", onSeeked);
      video.removeEventListener("error", onError);
      window.clearTimeout(timer);
      resolve(ok);
    };
    const onSeeked = () => done(true);
    const onError = () => done(false);
    const timer = window.setTimeout(() => done(false), 8000);
    video.addEventListener("seeked", onSeeked);
    video.addEventListener("error", onError);
    video.currentTime = ms / 1000;
  });
}

function draw(video: HTMLVideoElement, canvas: HTMLCanvasElement | null, width: number) {
  if (!canvas || !video.videoWidth) return;
  canvas.width = width;
  canvas.height = Math.round((width * video.videoHeight) / video.videoWidth);
  canvas.getContext("2d")?.drawImage(video, 0, 0, canvas.width, canvas.height);
}

/**
 * Draws frames from a muted copy of the video the editor already plays. The
 * canvases are only shown, never read, so a cross-origin playback copy works.
 */
async function render(strip: Strip, posterOnly: boolean) {
  const job = ++strip.job;
  let video = strip.video;
  if (!video || video.getAttribute("src") !== strip.src) {
    video = document.createElement("video");
    video.muted = true;
    video.playsInline = true;
    video.preload = "auto";
    video.src = strip.src;
    strip.video = video;
    strip.drawn = new Set();
  }
  if (video.readyState < 1) {
    const loaded = await new Promise<boolean>(resolve => {
      video!.addEventListener("loadedmetadata", () => resolve(true), { once: true });
      video!.addEventListener("error", () => resolve(false), { once: true });
      video!.load();
    });
    if (!loaded) {
      strip.failed = true;
      vlens.scheduleRedraw();
      return;
    }
  }
  if (strip.job !== job) return;
  if (await seek(video, strip.posterMs)) draw(video, strip.poster, 480);
  if (posterOnly) return;
  for (let i = 0; i < strip.times.length; i++) {
    if (strip.job !== job) return;
    if (strip.drawn.has(strip.times[i])) continue;
    if (!(await seek(video, strip.times[i]))) continue;
    if (strip.job !== job) return;
    draw(video, strip.canvases[i], FRAME_WIDTH);
    strip.drawn.add(strip.times[i]);
  }
}

function onCanvas(strip: Strip, i: number, canvas: HTMLCanvasElement | null) {
  strip.canvases[i] = canvas;
}

function onPosterCanvas(strip: Strip, canvas: HTMLCanvasElement | null) {
  strip.poster = canvas;
}

/** Pick the poster from a strip of frames across the clip, then where its tile crop sits. */
export const ClipPosterChooser = ({
  video,
  playback,
  startMs,
  endMs,
  posterMs,
  focus,
  onPoster,
  onFocus,
}: {
  video: server.Image;
  playback: server.GetVideoPlaybackResponse | null;
  startMs: number;
  endMs: number;
  posterMs: number;
  focus: server.Focus | null;
  onPoster: (ms: number) => void;
  onFocus: (focus: server.Focus) => void;
}) => {
  const strip = useStrip(video.id);
  const src = playback?.playbackUrl ? uploadUrl(playback.playbackUrl) : "";
  if (!src || strip.failed) return null;
  const times = posterFrames({ startMs, endMs });
  const timesChanged = strip.src !== src || strip.times.join() !== times.join();
  const posterChanged = strip.posterMs !== posterMs;
  if (timesChanged || posterChanged) {
    strip.src = src;
    strip.times = times;
    strip.posterMs = posterMs;
    if (timesChanged) strip.drawn = new Set();
    requestAnimationFrame(() => setTimeout(() => void render(strip, !timesChanged)));
  }
  const nearest = times.reduce(
    (best, t, i) => (Math.abs(t - posterMs) < Math.abs(times[best] - posterMs) ? i : best),
    0
  );
  const width = video.width || 16;
  const height = video.height || 9;
  return (
    <div className="clip-poster-chooser">
      <div className="clip-filmstrip" role="group" aria-label="Frames to use as the poster">
        {times.map((t, i) => (
          <button
            key={i}
            type="button"
            className="clip-filmstrip-frame"
            style={{ aspectRatio: `${width} / ${height}` }}
            tabIndex={-1}
            aria-pressed={i === nearest}
            aria-label={`Use the frame at ${clipTime(t)}`}
            onClick={() => onPoster(t)}
          >
            <canvas ref={vlens.cachePartial(onCanvas, strip, i)} />
          </button>
        ))}
      </div>
      <FocusPicker
        width={width}
        height={height}
        frame={tileFrame(video)}
        focus={focus ?? defaultFocus(video)}
        label="Poster focus: the part a cropped thumbnail keeps in view"
        onChange={onFocus}
      >
        <canvas ref={vlens.cachePartial(onPosterCanvas, strip)} />
      </FocusPicker>
      <p className="clip-poster-hint">
        Tap a frame to use it as the poster, then drag on it to choose what thumbnails keep in view.
      </p>
    </div>
  );
};

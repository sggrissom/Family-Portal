import * as preact from "preact";
import * as vlens from "vlens";
import * as rpc from "vlens/rpc";
import * as server from "../../server";
import { Header, Footer } from "../../layout";
import { copy } from "../../lib/copy";
import { classifyPlaybackError } from "../../lib/videoPlayback";
import { uploadUrl } from "../../lib/videoUpload";
import "./recap-styles";

type Data = { recap: server.PublishedRecap | null };

/** The server's single answer for an unknown, expired or revoked token (ErrRecapUnavailable). */
const unavailableError = "This link isn't available";

/** The token is exactly the one segment after /recap/; anything under it is not a recap. */
export function recapToken(route: string): string {
  const path = route.split(/[?#]/)[0];
  const token = path.startsWith("/recap/") ? path.slice("/recap/".length) : "";
  return /^[0-9a-f]{32}$/.test(token) ? token : "";
}

export async function fetch(route: string, prefix: string): Promise<rpc.Response<Data>> {
  const token = recapToken(route);
  if (!token) return rpc.ok<Data>({ recap: null });
  const [resp, err] = await server.GetRecap({ token });
  if (resp) return rpc.ok<Data>({ recap: resp.recap });
  if (err === unavailableError) return rpc.ok<Data>({ recap: null });
  return [null, err || "Couldn't load these results"];
}

type Viewer = { url: string };

const useViewer = vlens.declareHook((): Viewer => ({ url: "" }));

function openPhoto(viewer: Viewer, url: string) {
  viewer.url = url;
  vlens.scheduleRedraw();
}

function closePhoto(viewer: Viewer) {
  viewer.url = "";
  vlens.scheduleRedraw();
}

function onViewerKey(viewer: Viewer, event: KeyboardEvent) {
  if (event.key === "Escape") closePhoto(viewer);
}

export function view(route: string, prefix: string, data: Data): preact.ComponentChild {
  const viewer = useViewer();
  return (
    <div>
      <Header isHome={false} />
      <main id="app" className="recap-container">
        {data.recap ? <Recap recap={data.recap} viewer={viewer} /> : <Unavailable />}
      </main>
      <Footer />
      {viewer.url && <PhotoViewer viewer={viewer} />}
    </div>
  );
}

const PhotoViewer = ({ viewer }: { viewer: Viewer }) => (
  <div
    className="recap-viewer"
    role="dialog"
    aria-modal="true"
    aria-label={copy.share.recapPage.photo}
    onClick={vlens.cachePartial(closePhoto, viewer)}
    onKeyDown={vlens.cachePartial(onViewerKey, viewer)}
  >
    <img src={viewer.url} alt={copy.share.recapPage.photo} />
    <button
      type="button"
      className="recap-viewer-close"
      autoFocus
      onClick={vlens.cachePartial(closePhoto, viewer)}
    >
      {copy.share.recapPage.close}
    </button>
  </div>
);

const Unavailable = () => (
  <article className="recap-page">
    <h1>{copy.share.recapPage.unavailableTitle}</h1>
    <p className="recap-meta">{copy.share.recapPage.unavailable}</p>
  </article>
);

const Recap = ({ recap, viewer }: { recap: server.PublishedRecap; viewer: Viewer }) => (
  <article className="recap-page">
    <header>
      <h1>{recap.eventName}</h1>
      {[recap.subtitle, recap.place].filter(Boolean).map(line => (
        <p key={line} className="recap-meta">
          {line}
        </p>
      ))}
      {recap.snapshotLabel && <p className="recap-snapshot">{recap.snapshotLabel}</p>}
    </header>
    <VideoList media={recap.media ?? []} />
    <PhotoRow media={recap.media ?? []} viewer={viewer} className="recap-event-photos" />
    {recap.routines.map((routine, i) => (
      <section key={i} className="recap-routine">
        <h2>{routine.name}</h2>
        {[routine.descriptors, routine.roster, routine.summary].filter(Boolean).map(line => (
          <p key={line} className="recap-meta">
            {line}
          </p>
        ))}
        {routine.performances.map((performance, j) => (
          <Performance key={j} performance={performance} viewer={viewer} />
        ))}
      </section>
    ))}
    <p className="recap-footer-note">{copy.share.recapPage.sharedFrom}</p>
  </article>
);

const Performance = ({
  performance,
  viewer,
}: {
  performance: server.PublishedPerformance;
  viewer: Viewer;
}) => {
  const heading = [performance.when, performance.matchup].filter(Boolean).join(" · ");
  const empty = performance.results.length === 0 && !performance.matchup;
  return (
    <div className="recap-performance">
      {heading && <h3>{heading}</h3>}
      <ul className="recap-results">
        {empty && <li className="recap-detail">{copy.share.recapPage.noResults}</li>}
        {performance.results.map((result, k) => (
          <li key={k}>
            <span className="recap-result">{result.text}</span>
            {result.detail && <span className="recap-detail"> ({result.detail})</span>}
          </li>
        ))}
      </ul>
      <VideoList media={performance.media ?? []} />
      <PhotoRow media={performance.media ?? []} viewer={viewer} />
    </div>
  );
};

const VideoList = ({ media }: { media: server.RecapMedia[] }) => {
  const videos = media.filter(item => item.kind === "video");
  if (videos.length === 0) return null;
  return (
    <div className="recap-videos">
      {videos.map((video, n) => (
        <RecapVideo key={video.url} video={video} label={copy.share.recapPage.video(n + 1)} />
      ))}
    </div>
  );
};

type VideoState = {
  playback: server.GetRecapVideoPlaybackResponse | null;
  requested: boolean;
  failed: boolean;
  renewals: number;
  playing: boolean;
  resumeAt: number;
  resumePlaying: boolean;
};

const MAX_RENEWALS = 3;

const useVideoState = vlens.declareHook(
  (url: string): VideoState => ({
    playback: null,
    requested: false,
    failed: false,
    renewals: 0,
    playing: false,
    resumeAt: 0,
    resumePlaying: false,
  })
);

/** The token and index a recap media address names: /recap/<token>/media/<index>. */
export function recapMediaAddress(url: string): { token: string; index: number } | null {
  const match = /^\/recap\/([0-9a-f]{32})\/media\/(\d+)$/.exec(url);
  return match ? { token: match[1], index: Number(match[2]) } : null;
}

async function loadPlayback(state: VideoState, url: string) {
  state.requested = true;
  const address = recapMediaAddress(url);
  const [resp] = address ? await server.GetRecapVideoPlayback(address) : [null];
  state.playback = resp ?? null;
  state.failed = !resp;
  vlens.scheduleRedraw();
}

function renew(state: VideoState, url: string, video: HTMLVideoElement | null) {
  state.renewals++;
  state.resumeAt = video?.currentTime ?? 0;
  state.resumePlaying = state.playing;
  state.playback = null;
  loadPlayback(state, url);
}

function onVideoError(state: VideoState, url: string, event: Event) {
  const video = event.currentTarget as HTMLVideoElement;
  const playback = state.playback;
  if (!playback || !playback.playbackUrl) return;
  const problem = classifyPlaybackError(
    video.error?.code ?? 0,
    null,
    Date.now(),
    new Date(playback.expiresAt).getTime()
  );
  if (problem === "expired" && state.renewals < MAX_RENEWALS) {
    renew(state, url, video);
    return;
  }
  state.failed = true;
  vlens.scheduleRedraw();
}

function onTryAgain(state: VideoState, url: string) {
  state.renewals = 0;
  state.failed = false;
  renew(state, url, null);
}

function onLoadedMetadata(state: VideoState, event: Event) {
  const video = event.currentTarget as HTMLVideoElement;
  if (state.resumeAt > 0) video.currentTime = state.resumeAt;
  state.resumeAt = 0;
  if (state.resumePlaying) video.play().catch(() => {});
  state.resumePlaying = false;
}

function onPlayState(state: VideoState, event: Event) {
  state.playing = !(event.currentTarget as HTMLVideoElement).paused;
}

const RecapVideo = ({ video, label }: { video: server.RecapMedia; label: string }) => {
  const text = copy.share.recapPage;
  const state = useVideoState(video.url);
  const processing =
    video.status === "processing" || (state.playback !== null && !state.playback.playbackUrl);
  if (processing) {
    return (
      <div className="recap-video recap-video-soon" role="status" aria-label={label}>
        <strong>{text.videoComingSoon}</strong>
        <span>{text.videoComingSoonNote}</span>
      </div>
    );
  }
  if (!state.requested) loadPlayback(state, video.url);
  if (state.failed) {
    return (
      <div className="recap-video recap-video-soon" role="alert" aria-label={label}>
        <span>{text.videoUnavailable}</span>
        <button
          type="button"
          className="link-button"
          onClick={vlens.cachePartial(onTryAgain, state, video.url)}
        >
          {text.tryAgain}
        </button>
      </div>
    );
  }
  const playback = state.playback;
  if (!playback) {
    return (
      <div className="recap-video">
        <img src={video.url} alt={label} />
      </div>
    );
  }
  return (
    <div className="recap-video">
      <video
        key={playback.playbackUrl}
        src={uploadUrl(playback.playbackUrl)}
        poster={video.url}
        aria-label={label}
        controls
        playsInline
        preload="none"
        onError={vlens.cachePartial(onVideoError, state, video.url)}
        onLoadedMetadata={vlens.cachePartial(onLoadedMetadata, state)}
        onPlay={vlens.cachePartial(onPlayState, state)}
        onPause={vlens.cachePartial(onPlayState, state)}
      />
    </div>
  );
};

const PhotoRow = ({
  media,
  viewer,
  className = "",
}: {
  media: server.RecapMedia[];
  viewer: Viewer;
  className?: string;
}) => {
  const photos = media.filter(item => item.kind === "photo");
  if (photos.length === 0) return null;
  return (
    <div className={`recap-photos ${className}`.trim()}>
      {photos.map((photo, n) => (
        <button
          key={photo.url}
          type="button"
          className="recap-photo"
          aria-label={copy.share.recapPage.openPhoto(n + 1)}
          onClick={vlens.cachePartial(openPhoto, viewer, photo.url)}
        >
          <img src={photo.url} alt="" loading="lazy" />
        </button>
      ))}
    </div>
  );
};

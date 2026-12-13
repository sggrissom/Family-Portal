import * as preact from "preact";
import * as vlens from "vlens";
import * as rpc from "vlens/rpc";
import { Camera, Play } from "lucide-preact";
import * as server from "../../server";
import { copy } from "../../lib/copy";
import { classifyPlaybackError } from "../../lib/videoPlayback";
import { uploadUrl } from "../../lib/videoUpload";
import { isRealDate, naturalDayRange, naturalWeekday, toDateInputValue } from "../../lib/dateUtils";
import { matchupParts, runSummary } from "../../lib/matchups";
import {
  ordinal,
  resultText,
  ResultKindAdjudication,
  ResultKindPlacement,
} from "../../lib/activityResults";
import "./recap-styles";

type Data = { recap: server.PublishedRecap | null; createdAt: string };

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
  if (!token) return rpc.ok<Data>({ recap: null, createdAt: "" });
  const [resp, err] = await server.GetRecap({ token });
  if (resp) return rpc.ok<Data>({ recap: resp.recap, createdAt: resp.createdAt });
  if (err === unavailableError) return rpc.ok<Data>({ recap: null, createdAt: "" });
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
    <div className="recap-shell">
      <main id="app" className="recap-container">
        {data.recap ? (
          <Recap
            recap={data.recap}
            createdAt={data.createdAt}
            token={recapToken(route)}
            viewer={viewer}
          />
        ) : (
          <Unavailable />
        )}
      </main>
      <footer className="recap-footer">{copy.share.recapPage.sharedFrom}</footer>
      {viewer.url !== "" && <PhotoViewer viewer={viewer} />}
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
  <article className="recap-page recap-unavailable">
    <h1 className="recap-title">{copy.share.recapPage.unavailableTitle}</h1>
    <p className="recap-meta">{copy.share.recapPage.unavailable}</p>
  </article>
);

function localDay(timestamp: string): string {
  const date = new Date(timestamp);
  return isNaN(date.getTime()) ? "" : date.toLocaleDateString();
}

const joined = (parts: (string | null | undefined)[], separator = " · ") =>
  parts.filter(Boolean).join(separator);

type RoutineGroup = { label: string; day: string; routines: number[] };

function routinePlacement(routine: server.PublishedRoutine): server.PublishedResult | undefined {
  return routine.performances
    .flatMap(performance => performance.results ?? [])
    .reduce<server.PublishedResult | undefined>((best, result) => {
      if (result.kind !== ResultKindPlacement || result.individual || result.rank == null)
        return best;
      return best?.rank != null && best.rank <= result.rank ? best : result;
    }, undefined);
}

function routineGroups(recap: server.PublishedRecap): RoutineGroup[] {
  const { routines, groupBy } = recap;
  const indices = routines.map((_, i) => i);
  const sorted = (members: number[]) => {
    if (!recap.sortByPlacement) return members;
    const rank = (i: number) => routinePlacement(routines[i])?.rank ?? Number.MAX_SAFE_INTEGER;
    return members
      .map(i => ({ i, rank: rank(i) }))
      .sort((a, b) => a.rank - b.rank)
      .map(({ i }) => i);
  };
  const groups = new Map<string, number[]>();
  const add = (key: string, i: number) => {
    const members = groups.get(key) ?? [];
    members.push(i);
    groups.set(key, members);
  };
  const flat = () => [{ label: "", day: "", routines: sorted(indices) }];
  if (groupBy === "none") return flat();
  if (groupBy === "dancer") {
    routines.forEach((routine, i) => add(joined([...(routine.dancers ?? [])].sort(), " & "), i));
    return [...groups].map(([name, members]) => ({
      label: name || copy.share.recapPage.otherRoutines,
      day: "",
      routines: sorted(members),
    }));
  }

  // Preserve automatic day headings on links published before the grouping control.
  if (!groupBy) {
    const days = routines.flatMap(routine =>
      routine.performances.length === 0
        ? [""]
        : routine.performances.map(performance => toDateInputValue(performance.day))
    );
    if (days.includes("") || new Set(days).size < 2) return flat();
  }
  routines.forEach((routine, i) => {
    const firstDated = routine.performances.find(performance => isRealDate(performance.day));
    add(firstDated ? toDateInputValue(firstDated.day) : "", i);
  });
  if (groupBy === "day" && groups.size <= 1) return flat();
  return [...groups]
    .sort(([a], [b]) => Number(!a) - Number(!b) || a.localeCompare(b))
    .map(([day, members]) => ({
      label: day ? naturalWeekday(day) : copy.share.recapPage.dateUnknown,
      day,
      routines: sorted(members),
    }));
}

function resultDetail(result: server.PublishedResult): string {
  const who = result.dancerName || (result.individual ? copy.share.individual : "");
  return joined([result.category, who]);
}

const Recap = ({
  recap,
  createdAt,
  token,
  viewer,
}: {
  recap: server.PublishedRecap;
  createdAt: string;
  token: string;
  viewer: Viewer;
}) => {
  const singlePerformance = recap.noncompetitive && recap.routines.length === 1;
  const mainRoutine = singlePerformance ? recap.routines[0] : null;
  const routine = (i: number, day: string, datesEach = false) => (
    <Routine
      key={i}
      id={routineAnchor(i)}
      routine={recap.routines[i]}
      noncompetitive={recap.noncompetitive}
      titleInCover={mainRoutine?.name === recap.eventName}
      castInHeader={singlePerformance}
      day={day}
      datesEach={datesEach}
      token={token}
      viewer={viewer}
    />
  );
  const groups = routineGroups(recap);
  const showingHasVideo = mainRoutine?.performances.some(showing =>
    showing.media?.some(item => item.kind === "video")
  );
  const cover =
    recap.cover ?? (!recap.groupBy ? recap.media?.find(item => item.kind === "photo") : undefined);
  const spansDays =
    isRealDate(recap.endDay) && toDateInputValue(recap.startDay) !== toDateInputValue(recap.endDay);
  const eventMedia = (
    <EventMedia media={recap.media ?? []} cover={cover} token={token} viewer={viewer} />
  );
  return (
    <article className="recap-page">
      <Cover recap={recap} createdAt={createdAt} viewer={viewer} media={cover} />
      {recap.introduction && <p className="recap-introduction">{recap.introduction}</p>}
      {mainRoutine && <Cast members={mainRoutine.cast} />}
      {!recap.noncompetitive && (
        <JumpIndex
          routines={recap.routines}
          groups={groups}
          byDancer={recap.groupBy === "dancer"}
        />
      )}
      <Highlights highlights={recap.highlights ?? []} token={token} />
      {!showingHasVideo && eventMedia}
      {groups.map(group => (
        <preact.Fragment key={group.label}>
          {group.label && <h2 className="recap-day">{group.label}</h2>}
          {group.routines.map(i => routine(i, group.day, spansDays))}
        </preact.Fragment>
      ))}
      {showingHasVideo && eventMedia}
    </article>
  );
};

const JUMP_INDEX_AFTER = 5;

/** Scrolls in place: a hash change would make the router fetch and redraw the page. */
function jumpTo(id: string, event: Event) {
  const target = document.getElementById(id);
  if (!target) return;
  event.preventDefault();
  target.focus({ preventScroll: true });
  target.scrollIntoView({
    behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
  });
}

const JumpIndex = ({
  routines,
  groups,
  byDancer,
}: {
  routines: server.PublishedRoutine[];
  groups: RoutineGroup[];
  byDancer: boolean;
}) => {
  if (routines.length <= JUMP_INDEX_AFTER) return null;
  const text = copy.share.recapPage;
  return (
    <nav className="recap-index" aria-label={text.routines}>
      <h2 className="recap-index-title">{text.routines}</h2>
      {groups.map(group => (
        <preact.Fragment key={group.label}>
          {group.label && <h3 className="recap-index-group">{group.label}</h3>}
          <ol>
            {group.routines.map(i => {
              const routine = routines[i];
              const dancers = joined(routine.dancers ?? [], ", ");
              const results = routine.performances.flatMap(
                performance => performance.results ?? []
              );
              const result =
                routinePlacement(routine) ??
                results.find(item => item.kind === ResultKindAdjudication && !item.individual) ??
                results.find(item => item.kind === ResultKindPlacement && !item.individual);
              const media = routine.performances.flatMap(performance => performance.media ?? []);
              const hasVideo = media.some(item => item.kind === "video" && item.status === "ready");
              const hasPhoto = media.some(item => item.kind === "photo");
              return (
                <li key={i}>
                  <a
                    href={`#${routineAnchor(i)}`}
                    onClick={vlens.cachePartial(jumpTo, routineAnchor(i))}
                  >
                    <span className="recap-index-name">{routine.name}</span>
                    <span className="recap-index-details">
                      {dancers && !byDancer && (
                        <span className="recap-index-dancers">{dancers}</span>
                      )}
                      {result && <span className="recap-index-result">{resultText(result)}</span>}
                      {hasVideo ? (
                        <span className="recap-index-media">
                          <Play size={13} aria-hidden="true" />
                          {text.indexVideo}
                        </span>
                      ) : (
                        hasPhoto && (
                          <span className="recap-index-media">
                            <Camera size={13} aria-hidden="true" />
                            {text.indexPhoto}
                          </span>
                        )
                      )}
                    </span>
                  </a>
                </li>
              );
            })}
          </ol>
        </preact.Fragment>
      ))}
    </nav>
  );
};

/** The stable in-page anchor for the routine at this position in the recap. */
export const routineAnchor = (index: number) => `routine-${index + 1}`;

/** Under a day header, only a performance on another day shows its own day; with no headers, a multi-day event dates every performance. */
const Routine = ({
  id,
  routine,
  noncompetitive,
  titleInCover,
  castInHeader,
  day,
  datesEach,
  token,
  viewer,
}: {
  id: string;
  routine: server.PublishedRoutine;
  noncompetitive?: boolean;
  titleInCover: boolean;
  castInHeader: boolean;
  day: string;
  datesEach: boolean;
  token: string;
  viewer: Viewer;
}) => {
  const dancers = routine.cast?.length ? "" : joined(routine.dancers ?? [], ", ");
  const style = joined([routine.format, routine.style, routine.division, routine.level]);
  const run = routine.performances.length > 1 ? runSummary(routine.performances) : "";
  const when = (performance: server.PublishedPerformance) => {
    if (day)
      return toDateInputValue(performance.day) !== day ? naturalWeekday(performance.day) : "";
    return datesEach ? naturalWeekday(performance.day) : "";
  };
  return (
    <section
      id={id}
      className="recap-routine"
      tabIndex={-1}
      aria-labelledby={titleInCover ? undefined : `${id}-title`}
    >
      {!titleInCover && (
        <h2 id={`${id}-title`} className="recap-routine-title">
          {routine.name}
        </h2>
      )}
      {!castInHeader && <Cast members={routine.cast} />}
      {(dancers || style) && (
        <p className="recap-byline">
          {dancers && <strong className="recap-dancers">{dancers}</strong>}
          {dancers && style && " · "}
          {style}
        </p>
      )}
      {run && <p className="recap-run">{run}</p>}
      {routine.performances.map((performance, j) => (
        <Performance
          key={j}
          performance={performance}
          noncompetitive={noncompetitive}
          when={when(performance)}
          token={token}
          viewer={viewer}
        />
      ))}
    </section>
  );
};

const Cast = ({ members }: { members: server.PublishedCastMember[] | null | undefined }) =>
  members?.length ? (
    <div className="recap-cast">
      <h3>Cast and crew</h3>
      <ul>
        {members.map((member, i) => (
          <li key={i}>
            <strong>{member.name}</strong>
            {member.role && <span>{member.role}</span>}
          </li>
        ))}
      </ul>
    </div>
  ) : null;

const Cover = ({
  recap,
  createdAt,
  viewer,
  media,
}: {
  recap: server.PublishedRecap;
  createdAt: string;
  viewer: Viewer;
  media?: server.RecapMedia;
}) => {
  return (
    <header className={media ? "recap-cover recap-cover-photo" : "recap-cover"}>
      {media && (
        <button
          type="button"
          className="recap-cover-image"
          aria-label={copy.share.recapPage.openCover}
          onClick={vlens.cachePartial(openPhoto, viewer, media.url)}
        >
          <img src={media.url} alt="" />
        </button>
      )}
      <div className="recap-cover-text">
        {recap.seasonName && <p className="recap-season">{recap.seasonName}</p>}
        <h1 className="recap-title">{recap.eventName}</h1>
        {[naturalDayRange(recap.startDay, recap.endDay), joined([recap.location, recap.host])]
          .filter(Boolean)
          .map(line => (
            <p key={line} className="recap-cover-line">
              {line}
            </p>
          ))}
        {recap.isSnapshot && createdAt && (
          <p className="recap-snapshot">{copy.share.asOf(localDay(createdAt))}</p>
        )}
      </div>
    </header>
  );
};

const EventMedia = ({
  media,
  cover,
  token,
  viewer,
}: {
  media: server.RecapMedia[];
  cover?: server.RecapMedia;
  token: string;
  viewer: Viewer;
}) => {
  const coverIsEventPhoto = cover?.kind === "photo" && media.some(item => item.url === cover.url);
  const rest = coverIsEventPhoto ? media.filter(item => item.url !== cover.url) : media;
  if (rest.length === 0) return null;
  return (
    <div className="recap-event-media">
      <VideoList media={rest} token={token} />
      <PhotoRow
        media={rest}
        viewer={viewer}
        className="recap-event-photos"
        firstNumber={coverIsEventPhoto ? 2 : 1}
      />
    </div>
  );
};

const Performance = ({
  performance,
  noncompetitive,
  when,
  token,
  viewer,
}: {
  performance: server.PublishedPerformance;
  noncompetitive?: boolean;
  when: string;
  token: string;
  viewer: Viewer;
}) => {
  const matchup = matchupParts(performance).join(" · ");
  const heading = joined([when, matchup]);
  const results = performance.results ?? [];
  const place = results.find(r => r.kind === ResultKindPlacement && r.rank != null);
  const adjudications = results.filter(r => r.kind === ResultKindAdjudication);
  const rows = results.filter(r => r !== place && r.kind !== ResultKindAdjudication);
  return (
    <div className="recap-performance">
      {heading && <h3>{heading}</h3>}
      {!noncompetitive && results.length === 0 && !matchup && (
        <p className="recap-no-results">{copy.share.recapPage.noResults}</p>
      )}
      {place && <LargePlacement result={place} />}
      {adjudications.map((result, k) => {
        const detail = resultDetail(result);
        return (
          <p key={k} className="recap-adjudication">
            <span className="recap-adjudication-label">{result.label}</span>
            {detail && <span className="recap-detail">{detail}</span>}
          </p>
        );
      })}
      {rows.length > 0 && (
        <ul className="recap-results">
          {rows.map((result, k) => {
            const detail = resultDetail(result);
            return (
              <li key={k} className="recap-result-row">
                <span className="recap-result">{resultText(result)}</span>
                {detail && <span className="recap-detail">{detail}</span>}
              </li>
            );
          })}
        </ul>
      )}
      <VideoList media={performance.media ?? []} token={token} />
      <PhotoRow media={performance.media ?? []} viewer={viewer} />
    </div>
  );
};

const LargePlacement = ({ result }: { result: server.PublishedResult }) => {
  const detail = resultDetail(result);
  return (
    <div className="recap-place">
      <span className="recap-place-rank">{ordinal(result.rank ?? 0)}</span>
      {result.outOf != null && (
        <span className="recap-place-field">{copy.share.recapPage.outOf(result.outOf)}</span>
      )}
      {detail && <span className="recap-place-detail">{detail}</span>}
    </div>
  );
};

const VideoList = ({ media, token }: { media: server.RecapMedia[]; token: string }) => {
  const videos = media.filter(item => item.kind === "video");
  if (videos.length === 0) return null;
  return (
    <div className="recap-videos">
      {videos.map((video, n) => (
        <RecapVideo key={video.url} video={video} token={token} number={n + 1} />
      ))}
    </div>
  );
};

type VideoState = {
  playback: server.GetRecapVideoPlaybackResponse | null;
  requested: boolean;
  failed: boolean;
  posterBroken: boolean;
  renewals: number;
  playing: boolean;
  started: boolean;
  resumeAt: number;
  resumePlaying: boolean;
};

const MAX_RENEWALS = 3;

type PlaybackOwner = { video: HTMLVideoElement | null; pending: VideoState | null };
const usePlaybackOwner = vlens.declareHook(
  (token: string): PlaybackOwner => ({ video: null, pending: null })
);

function claimPlayback(
  owner: PlaybackOwner,
  video: HTMLVideoElement | null,
  pending: VideoState | null = null
) {
  if (owner.pending && owner.pending !== pending) owner.pending.resumePlaying = false;
  if (owner.video && owner.video !== video) owner.video.pause();
  owner.video = video;
  owner.pending = pending;
}

const useVideoState = vlens.declareHook(
  (url: string): VideoState => ({
    playback: null,
    requested: false,
    failed: false,
    posterBroken: false,
    renewals: 0,
    playing: false,
    started: false,
    resumeAt: 0,
    resumePlaying: false,
  })
);

type PlaybackLoader = (req: {
  token: string;
  index: number;
}) => Promise<rpc.Response<server.GetRecapVideoPlaybackResponse>>;

const videoPlayback: PlaybackLoader = req => server.GetRecapVideoPlayback(req);
const highlightPlayback: PlaybackLoader = req => server.GetRecapHighlightPlayback(req);

async function loadPlayback(state: VideoState, load: PlaybackLoader, token: string, index: number) {
  state.requested = true;
  const [resp] = await load({ token, index });
  state.playback = resp ?? null;
  state.failed = !resp;
  vlens.scheduleRedraw();
}

function renew(
  state: VideoState,
  load: PlaybackLoader,
  token: string,
  index: number,
  video: HTMLVideoElement | null
) {
  state.renewals++;
  state.resumeAt = video?.currentTime ?? 0;
  state.resumePlaying = state.playing;
  state.playback = null;
  loadPlayback(state, load, token, index);
}

function onVideoError(
  state: VideoState,
  load: PlaybackLoader,
  token: string,
  index: number,
  event: Event
) {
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
    renew(state, load, token, index, video);
    return;
  }
  state.failed = true;
  vlens.scheduleRedraw();
}

function onTryAgain(state: VideoState, load: PlaybackLoader, token: string, index: number) {
  state.renewals = 0;
  state.failed = false;
  state.posterBroken = false;
  renew(state, load, token, index, null);
}

function onLoadedMetadata(state: VideoState, event: Event) {
  const video = event.currentTarget as HTMLVideoElement;
  if (state.resumeAt > 0) video.currentTime = state.resumeAt;
  state.resumeAt = 0;
  if (state.resumePlaying) video.play().catch(() => {});
  state.resumePlaying = false;
}

function onPlayState(
  state: VideoState,
  owner: PlaybackOwner,
  onStart: (() => void) | undefined,
  event: Event
) {
  state.playing = !(event.currentTarget as HTMLVideoElement).paused;
  if (state.playing) {
    claimPlayback(owner, event.currentTarget as HTMLVideoElement, state);
    state.started = true;
    onStart?.();
  }
}

function onPosterError(state: VideoState) {
  state.posterBroken = true;
  vlens.scheduleRedraw();
}

/**
 * Plays inside the tap itself, which iOS Safari requires, then hands off to native controls.
 * A clip with no playback yet asks for it now and starts once it arrives.
 */
function onPlayTap(
  state: VideoState,
  load: PlaybackLoader,
  token: string,
  index: number,
  owner: PlaybackOwner,
  onStart: (() => void) | undefined,
  event: Event
) {
  const frame = (event.currentTarget as HTMLElement).parentElement;
  const video = frame?.querySelector("video") ?? null;
  onStart?.();
  claimPlayback(owner, video, state);
  video?.play().catch(() => {});
  state.started = true;
  if (!state.playback) state.resumePlaying = true;
  if (!state.requested) {
    loadPlayback(state, load, token, index);
  }
  vlens.scheduleRedraw();
}

type Playable = { url: string; index: number; status: string };

const RecapVideo = ({
  video,
  token,
  number,
  highlight = false,
  onStart,
}: {
  video: Playable;
  token: string;
  number: number;
  highlight?: boolean;
  onStart?: () => void;
}) => {
  const text = copy.share.recapPage;
  const label = highlight ? text.clip(number) : text.video(number);
  const playLabel = highlight ? text.playClip(number) : text.playVideo(number);
  const load = highlight ? highlightPlayback : videoPlayback;
  const state = useVideoState(video.url);
  const owner = usePlaybackOwner(token);
  const processing =
    video.status === "processing" || (state.playback !== null && !state.playback.playbackUrl);
  if (processing) {
    return (
      <div className="recap-video recap-video-soon" role="status" aria-label={label}>
        {highlight && !state.posterBroken && (
          <img src={video.url} alt="" onError={vlens.cachePartial(onPosterError, state)} />
        )}
        <div className="recap-video-message">
          <strong>{highlight ? text.clipComingSoon : text.videoComingSoon}</strong>
          <span>{text.videoComingSoonNote}</span>
        </div>
      </div>
    );
  }
  if (!state.requested && !highlight) loadPlayback(state, load, token, video.index);
  if (state.failed) {
    return (
      <div className="recap-video recap-video-soon" role="alert" aria-label={label}>
        {!state.posterBroken && (
          <img src={video.url} alt="" onError={vlens.cachePartial(onPosterError, state)} />
        )}
        <div className="recap-video-message">
          <span>{text.videoUnavailable}</span>
          <button
            type="button"
            className="recap-try-again"
            onClick={vlens.cachePartial(onTryAgain, state, load, token, video.index)}
          >
            {text.tryAgain}
          </button>
        </div>
      </div>
    );
  }
  const playback = state.playback;
  if (!playback && !highlight) {
    return (
      <div className="recap-video">
        {!state.posterBroken && (
          <img src={video.url} alt={label} onError={vlens.cachePartial(onPosterError, state)} />
        )}
        <button type="button" className="recap-play" aria-label={playLabel} disabled />
      </div>
    );
  }
  return (
    <div className="recap-video">
      <video
        key={state.renewals}
        src={playback ? uploadUrl(playback.playbackUrl) : undefined}
        poster={video.url}
        aria-label={label}
        controls={state.started}
        playsInline
        preload={state.resumePlaying ? "auto" : "none"}
        onError={vlens.cachePartial(onVideoError, state, load, token, video.index)}
        onLoadedMetadata={vlens.cachePartial(onLoadedMetadata, state)}
        onPlay={vlens.cachePartial(onPlayState, state, owner, onStart)}
        onPause={vlens.cachePartial(onPlayState, state, owner, undefined)}
      />
      {!state.started && (
        <button
          type="button"
          className="recap-play"
          aria-label={playLabel}
          onClick={event => onPlayTap(state, load, token, video.index, owner, onStart, event)}
        />
      )}
    </div>
  );
};

type PlayAllState = {
  playing: Playable | null;
  video: HTMLVideoElement | null;
  renewed: boolean;
  turn: number;
};

const usePlayAllState = vlens.declareHook(
  (token: string): PlayAllState => ({ playing: null, video: null, renewed: false, turn: 0 })
);

function isPlayable(item: Playable): boolean {
  const state = useVideoState(item.url);
  const processing = state.playback !== null && !state.playback.playbackUrl;
  return item.status === "ready" && !state.failed && !processing;
}

function nextPlayable(queue: Playable[], after: Playable | null): Playable | undefined {
  const start = after ? queue.findIndex(item => item.url === after.url) + 1 : 0;
  return queue.slice(start).find(isPlayable);
}

function stillFresh(playback: server.GetRecapVideoPlaybackResponse | null): boolean {
  if (!playback?.playbackUrl) return false;
  return (
    classifyPlaybackError(0, null, Date.now(), new Date(playback.expiresAt).getTime()) !== "expired"
  );
}

/** Plays an item on the one Play all element, asking for its playback first when it has none or it has expired. */
async function playOn(
  state: PlayAllState,
  queue: Playable[],
  token: string,
  video: HTMLVideoElement,
  item: Playable | undefined,
  renew = false
) {
  const turn = ++state.turn;
  state.playing = item ?? null;
  state.video = video;
  state.renewed = renew;
  vlens.scheduleRedraw();
  if (!item) return;
  video.hidden = false;
  const tile = useVideoState(item.url);
  if (renew || !stillFresh(tile.playback)) {
    await loadPlayback(tile, highlightPlayback, token, item.index);
    if (state.turn !== turn) return;
    if (!tile.playback?.playbackUrl) {
      playOn(state, queue, token, video, nextPlayable(queue, item));
      return;
    }
  }
  video.src = uploadUrl(tile.playback!.playbackUrl);
  video.play().catch(() => {});
}

/** Starts inside the tap, which iOS Safari requires; the same element then plays the rest. */
function onPlayAllTap(state: PlayAllState, queue: Playable[], token: string, event: Event) {
  const video = (event.currentTarget as HTMLElement).parentElement?.querySelector("video");
  if (video) {
    claimPlayback(usePlaybackOwner(token), video);
    playOn(state, queue, token, video, nextPlayable(queue, null));
  }
}

function onPlayAllEnded(state: PlayAllState, queue: Playable[], token: string, event: Event) {
  if (!state.playing) return;
  const video = event.currentTarget as HTMLVideoElement;
  playOn(state, queue, token, video, nextPlayable(queue, state.playing));
}

/** A failed clip gets its playback asked for again once, in case its link expired, before Play all moves on. */
function onPlayAllError(state: PlayAllState, queue: Playable[], token: string, event: Event) {
  if (!state.playing) return;
  const video = event.currentTarget as HTMLVideoElement;
  if (!state.renewed) playOn(state, queue, token, video, state.playing, true);
  else playOn(state, queue, token, video, nextPlayable(queue, state.playing));
}

function stopPlayAll(state: PlayAllState) {
  if (!state.playing) return;
  state.turn++;
  state.video?.pause();
  state.playing = null;
  vlens.scheduleRedraw();
}

const PlayAll = ({ queue, token }: { queue: Playable[]; token: string }) => {
  const state = usePlayAllState(token);
  const first = nextPlayable(queue, null);
  if (first && !useVideoState(first.url).requested) {
    loadPlayback(useVideoState(first.url), highlightPlayback, token, first.index);
  }
  const playing = state.playing;
  return (
    <div className="recap-highlight-stage">
      <button
        type="button"
        className="recap-play-all"
        disabled={!first}
        onClick={vlens.cachePartial(onPlayAllTap, state, queue, token)}
      >
        {copy.share.recapPage.playAll}
      </button>
      <video
        className="recap-highlight-player"
        poster={playing?.url}
        hidden={!playing}
        controls
        playsInline
        preload="none"
        onEnded={vlens.cachePartial(onPlayAllEnded, state, queue, token)}
        onError={vlens.cachePartial(onPlayAllError, state, queue, token)}
      />
    </div>
  );
};

type HighlightFilter = { person: string };

const useHighlightFilter = vlens.declareHook((token: string): HighlightFilter => ({ person: "" }));

function chooseHighlightPerson(
  filter: HighlightFilter,
  playAll: PlayAllState,
  owner: PlaybackOwner,
  person: string
) {
  if (filter.person === person) return;
  filter.person = person;
  stopPlayAll(playAll);
  claimPlayback(owner, null);
  vlens.scheduleRedraw();
}

function highlightPeople(highlights: server.RecapHighlight[]): string[] {
  const people: string[] = [];
  for (const highlight of highlights) {
    for (const name of highlight.names ?? []) {
      if (!people.includes(name)) people.push(name);
    }
  }
  return people;
}

const Highlights = ({
  highlights,
  token,
}: {
  highlights: server.RecapHighlight[];
  token: string;
}) => {
  const playAll = usePlayAllState(token);
  const filter = useHighlightFilter(token);
  if (highlights.length === 0) return null;
  const text = copy.share.recapPage;
  const people = highlightPeople(highlights);
  const person = people.includes(filter.person) ? filter.person : "";
  const shown = person
    ? highlights.filter(highlight => highlight.names?.includes(person))
    : highlights;
  const chip = (label: string, value: string) => (
    <button
      key={value}
      type="button"
      className="recap-chip"
      aria-pressed={person === value}
      onClick={vlens.cachePartial(
        chooseHighlightPerson,
        filter,
        playAll,
        usePlaybackOwner(token),
        value
      )}
    >
      {label}
    </button>
  );
  return (
    <section className="recap-highlights" aria-labelledby="recap-highlights-title">
      <h2 id="recap-highlights-title" className="recap-highlights-title">
        {text.highlights}
      </h2>
      {people.length > 0 && (
        <div className="recap-chips" role="group" aria-label={text.highlightPeople}>
          {chip(text.everyone, "")}
          {people.map(name => chip(name, name))}
        </div>
      )}
      <PlayAll queue={shown} token={token} />
      <ul className="recap-highlight-list">
        {shown.map((highlight, n) => {
          const label = highlight.title || text.clipPeople(highlight.names ?? []);
          return (
            <li key={highlight.url} className="recap-highlight">
              <RecapVideo
                video={highlight}
                token={token}
                number={n + 1}
                highlight
                onStart={vlens.cachePartial(stopPlayAll, playAll)}
              />
              {label ? <p className="recap-highlight-title">{label}</p> : null}
            </li>
          );
        })}
      </ul>
    </section>
  );
};

const PhotoRow = ({
  media,
  viewer,
  className = "",
  firstNumber = 1,
}: {
  media: server.RecapMedia[];
  viewer: Viewer;
  className?: string;
  firstNumber?: number;
}) => {
  const photos = media.filter(item => item.kind === "photo");
  if (photos.length === 0) return null;
  const row = (items: server.RecapMedia[], offset: number) => (
    <div className={`recap-photos ${className}`.trim()}>
      {items.map((photo, n) => (
        <button
          key={photo.url}
          type="button"
          className="recap-photo"
          aria-label={copy.share.recapPage.openPhoto(n + firstNumber + offset)}
          onClick={vlens.cachePartial(openPhoto, viewer, photo.url)}
        >
          <img src={`${photo.url}?size=medium`} alt="" loading="lazy" />
        </button>
      ))}
    </div>
  );
  const visibleCount = 3;
  return (
    <>
      {row(photos.slice(0, visibleCount), 0)}
      {photos.length > visibleCount && (
        <details className="recap-more-photos">
          <summary>{copy.share.recapPage.morePhotos(photos.length - visibleCount)}</summary>
          {row(photos.slice(visibleCount), visibleCount)}
        </details>
      )}
    </>
  );
};

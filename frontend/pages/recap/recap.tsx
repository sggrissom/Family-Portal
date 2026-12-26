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
import {
  type HighlightSets,
  focusPosition,
  isPortrait,
  selectedHighlights,
} from "../../lib/recapHighlights";
import { eventWord } from "../activities/labels";
import {
  ClipGallery,
  Portrait,
  PortraitOf,
  Player,
  HighlightsPlayer,
  choosePerson,
  keepDialogFocus,
  lockPage,
  openPlayer,
  usePlayer,
} from "./highlights";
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

type ViewerPhoto = Pick<server.RecapMedia, "url" | "downloadUrl">;

type Viewer = {
  photos: ViewerPhoto[];
  at: number;
  opener: HTMLElement | null;
  touchX: number | null;
  onKey: ((event: KeyboardEvent) => void) | null;
};

const useViewer = vlens.declareHook(
  (key: string): Viewer => ({ photos: [], at: 0, opener: null, touchX: null, onKey: null })
);

function openPhoto(viewer: Viewer, photos: ViewerPhoto[], at: number, event?: Event) {
  viewer.photos = photos;
  viewer.at = at;
  viewer.opener = (event?.currentTarget as HTMLElement | null) ?? null;
  lockPage(true);
  if (!viewer.onKey) {
    viewer.onKey = key => onViewerKey(viewer, key);
    document.addEventListener("keydown", viewer.onKey);
  }
  vlens.scheduleRedraw();
}

function closePhoto(viewer: Viewer) {
  viewer.photos = [];
  lockPage(false);
  if (viewer.onKey) document.removeEventListener("keydown", viewer.onKey);
  viewer.onKey = null;
  viewer.opener?.focus({ preventScroll: true });
  viewer.opener = null;
  vlens.scheduleRedraw();
}

function stepPhoto(viewer: Viewer, direction: 1 | -1, event?: Event) {
  event?.stopPropagation();
  const at = viewer.at + direction;
  if (at < 0 || at >= viewer.photos.length) return;
  viewer.at = at;
  vlens.scheduleRedraw();
}

function onViewerKey(viewer: Viewer, event: KeyboardEvent) {
  if (event.key === "Tab") {
    keepDialogFocus(event, document.querySelector<HTMLElement>(".recap-viewer"));
  } else if (event.key === "Escape") closePhoto(viewer);
  else if (event.key === "ArrowRight") stepPhoto(viewer, 1);
  else if (event.key === "ArrowLeft") stepPhoto(viewer, -1);
}

function onViewerTouchStart(viewer: Viewer, event: TouchEvent) {
  viewer.touchX = event.touches.length === 1 ? event.touches[0].clientX : null;
}

function onViewerTouchEnd(viewer: Viewer, event: TouchEvent) {
  const start = viewer.touchX;
  viewer.touchX = null;
  const end = event.changedTouches[0]?.clientX;
  if (start === null || end === undefined || Math.abs(end - start) < 50) return;
  event.preventDefault();
  stepPhoto(viewer, end < start ? 1 : -1);
}

function stopTap(event: Event) {
  event.stopPropagation();
}

export function view(route: string, prefix: string, data: Data): preact.ComponentChild {
  const token = recapToken(route);
  return data.recap ? (
    <RecapPage recap={data.recap} createdAt={data.createdAt} token={token} />
  ) : (
    <div className="recap-shell">
      <main id="app" className="recap-container">
        <Unavailable />
      </main>
      <footer className="recap-footer">{copy.share.recapPage.sharedFrom}</footer>
    </div>
  );
}

/** The whole recipient page; the sender's preview shows the same page with nothing playable. */
export const RecapPage = ({
  recap,
  createdAt,
  token,
  preview = false,
}: {
  recap: server.PublishedRecap;
  createdAt: string;
  token: string;
  preview?: boolean;
}) => {
  const viewer = useViewer(token);
  const player = usePlayer(token, preview);
  return (
    <div className="recap-shell" data-kind={recap.kind || undefined}>
      <main id="app" className="recap-container">
        <Recap recap={recap} createdAt={createdAt} token={token} viewer={viewer} player={player} />
      </main>
      <footer className="recap-footer">{copy.share.recapPage.sharedFrom}</footer>
      <HighlightsPlayer player={player} />
      {viewer.photos.length > 0 && <PhotoViewer viewer={viewer} />}
    </div>
  );
};

function focusPhotoClose(button: HTMLButtonElement | null) {
  button?.focus({ preventScroll: true });
}

const PhotoViewer = ({ viewer }: { viewer: Viewer }) => {
  const text = copy.share.recapPage;
  const photo = viewer.photos[viewer.at];
  const many = viewer.photos.length > 1;
  return (
    <div
      className="recap-viewer"
      role="dialog"
      aria-modal="true"
      aria-label={many ? text.photoPosition(viewer.at + 1, viewer.photos.length) : text.photo}
      tabIndex={-1}
      onClick={vlens.cachePartial(closePhoto, viewer)}
      onTouchStart={vlens.cachePartial(onViewerTouchStart, viewer)}
      onTouchEnd={vlens.cachePartial(onViewerTouchEnd, viewer)}
    >
      <img key={photo.url} src={photo.url} alt={text.photo} onClick={stopTap} />
      <div className="recap-viewer-bar" onClick={stopTap}>
        <button
          type="button"
          className="recap-viewer-close"
          ref={focusPhotoClose}
          onClick={vlens.cachePartial(closePhoto, viewer)}
        >
          {text.close}
        </button>
        {many && (
          <span className="recap-viewer-count">
            {text.position(viewer.at + 1, viewer.photos.length)}
          </span>
        )}
        {photo.downloadUrl && (
          <a className="recap-viewer-close" href={uploadUrl(photo.downloadUrl)} download>
            {text.downloadPhoto}
          </a>
        )}
      </div>
      {many && (
        <>
          <button
            type="button"
            className="recap-viewer-step is-previous"
            aria-label={text.previousPhoto}
            disabled={viewer.at === 0}
            onClick={vlens.cachePartial(stepPhoto, viewer, -1)}
          >
            ‹
          </button>
          <button
            type="button"
            className="recap-viewer-step is-next"
            aria-label={text.nextPhoto}
            disabled={viewer.at === viewer.photos.length - 1}
            onClick={vlens.cachePartial(stepPhoto, viewer, 1)}
          >
            ›
          </button>
        </>
      )}
    </div>
  );
};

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
  player,
}: {
  recap: server.PublishedRecap;
  createdAt: string;
  token: string;
  viewer: Viewer;
  player: Player;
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
      player={player}
      sets={recap}
      portraitOf={portraitOf}
    />
  );
  const groups = routineGroups(recap);
  const showLabel = copy.share.recapPage.showHighlights(
    eventWord(recap.kind, recap.noncompetitive)
  );
  const portraits = new Map((recap.people ?? []).map(person => [person.name, person]));
  const portraitOf: PortraitOf = name => portraits.get(name);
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
      {mainRoutine && (
        <Cast
          members={mainRoutine.cast}
          player={player}
          sets={recap}
          portraitOf={portraitOf}
          lead
        />
      )}
      {!recap.noncompetitive && (
        <JumpIndex
          routines={recap.routines}
          groups={groups}
          byDancer={recap.groupBy === "dancer"}
        />
      )}
      <ClipGallery player={player} sets={recap} showLabel={showLabel} portraitOf={portraitOf} />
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
  player,
  sets,
  portraitOf,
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
  player: Player;
  sets: HighlightSets;
  portraitOf: PortraitOf;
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
      {!castInHeader && (
        <Cast members={routine.cast} player={player} sets={sets} portraitOf={portraitOf} />
      )}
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

/** A playbill list: each name with its role, and a way straight to that person's highlights. */
const Cast = ({
  members,
  player,
  sets,
  portraitOf,
  lead = false,
}: {
  members: server.PublishedCastMember[] | null | undefined;
  player: Player;
  sets: HighlightSets;
  portraitOf: PortraitOf;
  lead?: boolean;
}) => {
  if (!members?.length) return null;
  const text = copy.share.recapPage;
  const selected = selectedHighlights(sets, player.person).person;
  const Heading = lead ? "h2" : "h3";
  return (
    <div className={`recap-cast${lead ? " is-lead" : ""}`}>
      <Heading className={lead ? "recap-section-title" : "recap-cast-title"}>
        {members.some(member => member.role) ? text.castAndCrew : text.cast}
      </Heading>
      <ul>
        {members.map((member, i) => {
          const portrait = portraitOf(member.name);
          const own = selectedHighlights(sets, member.name);
          const clips =
            own.person === member.name ? own.highlights.filter(h => h.status === "ready") : [];
          const chosen = selected === member.name;
          return (
            <li key={i} className={chosen ? "is-selected" : undefined}>
              {portrait && <Portrait person={portrait} size="large" />}
              <span className="recap-cast-name">
                {clips.length > 0 ? (
                  <button
                    type="button"
                    className="recap-cast-link"
                    aria-pressed={chosen}
                    aria-label={text.showPersonClips(member.name, clips.length)}
                    onClick={vlens.cachePartial(choosePerson, player, member.name)}
                  >
                    {member.name}
                  </button>
                ) : (
                  <strong>{member.name}</strong>
                )}
                {member.role && <span className="recap-cast-role">{member.role}</span>}
              </span>
              {clips.length > 0 && !player.preview && (
                <button
                  type="button"
                  className="recap-cast-watch"
                  onClick={event => openPlayer(player, clips, 0, event)}
                >
                  {text.watchPersonClips(clips.length)}
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
};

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
  const shape = media && isPortrait(media) ? " is-portrait" : "";
  return (
    <header className={media ? `recap-cover recap-cover-photo${shape}` : "recap-cover"}>
      {media && (
        <button
          type="button"
          className="recap-cover-image"
          aria-label={copy.share.recapPage.openCover}
          onClick={event =>
            openPhoto(
              viewer,
              [media.kind === "photo" ? media : { url: media.url, downloadUrl: "" }],
              0,
              event
            )
          }
        >
          <img src={media.url} alt="" style={{ objectPosition: focusPosition(media) }} />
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
      {rest.some(item => item.kind === "photo") && (
        <h2 className="recap-section-title">{copy.share.recapPage.photos}</h2>
      )}
      <VideoList media={rest} token={token} />
      <PhotoRow
        media={rest}
        viewer={viewer}
        className="recap-event-photos"
        firstNumber={coverIsEventPhoto ? 2 : 1}
        visibleCount={Infinity}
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
        <div key={video.url} className="recap-video-item">
          <RecapVideo video={video} token={token} number={n + 1} />
          {video.downloadUrl && (
            <a
              className="recap-download"
              href={uploadUrl(video.downloadUrl)}
              download
              aria-label={copy.share.recapPage.downloadVideoNumber(n + 1)}
            >
              {copy.share.recapPage.downloadVideo}
            </a>
          )}
        </div>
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

function onPlayState(state: VideoState, owner: PlaybackOwner, event: Event) {
  state.playing = !(event.currentTarget as HTMLVideoElement).paused;
  if (state.playing) {
    claimPlayback(owner, event.currentTarget as HTMLVideoElement, state);
    state.started = true;
  }
}

function onPosterError(state: VideoState) {
  state.posterBroken = true;
  vlens.scheduleRedraw();
}

/**
 * Plays inside the tap itself, which iOS Safari requires, then hands off to native controls.
 * A video with no playback yet asks for it now and starts once it arrives.
 */
function onPlayTap(
  state: VideoState,
  load: PlaybackLoader,
  token: string,
  index: number,
  owner: PlaybackOwner,
  event: Event
) {
  const frame = (event.currentTarget as HTMLElement).parentElement;
  const video = frame?.querySelector("video") ?? null;
  claimPlayback(owner, video, state);
  video?.play().catch(() => {});
  state.started = true;
  if (!state.playback) state.resumePlaying = true;
  if (!state.requested) {
    loadPlayback(state, load, token, index);
  }
  vlens.scheduleRedraw();
}

type Playable = { url: string; index: number; status: string; width?: number; height?: number };

/** A video's frame takes its own shape, so a portrait video isn't cropped to a letterbox. */
function frameStyle(video: Playable) {
  if (!video.width || !video.height) return undefined;
  const ratio = video.width / video.height;
  return {
    aspectRatio: `${video.width} / ${video.height}`,
    width: `min(100%, calc(75svh * ${ratio.toFixed(4)}))`,
  };
}

const RecapVideo = ({
  video,
  token,
  number,
}: {
  video: Playable;
  token: string;
  number: number;
}) => {
  const text = copy.share.recapPage;
  const label = text.video(number);
  const playLabel = text.playVideo(number);
  const load = videoPlayback;
  const state = useVideoState(video.url);
  const owner = usePlaybackOwner(token);
  const processing =
    video.status === "processing" || (state.playback !== null && !state.playback.playbackUrl);
  if (processing) {
    return (
      <div
        className="recap-video recap-video-soon"
        role="status"
        aria-label={label}
        style={frameStyle(video)}
      >
        <div className="recap-video-message">
          <strong>{text.videoComingSoon}</strong>
          <span>{text.videoComingSoonNote}</span>
        </div>
      </div>
    );
  }
  if (!state.requested) loadPlayback(state, load, token, video.index);
  if (state.failed) {
    return (
      <div
        className="recap-video recap-video-soon"
        role="alert"
        aria-label={label}
        style={frameStyle(video)}
      >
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
  if (!playback) {
    return (
      <div className="recap-video" style={frameStyle(video)}>
        {!state.posterBroken && (
          <img src={video.url} alt={label} onError={vlens.cachePartial(onPosterError, state)} />
        )}
        <button type="button" className="recap-play" aria-label={playLabel} disabled />
      </div>
    );
  }
  return (
    <div className="recap-video" style={frameStyle(video)}>
      <video
        key={state.renewals}
        src={uploadUrl(playback.playbackUrl)}
        poster={video.url}
        aria-label={label}
        controls={state.started}
        playsInline
        preload={state.resumePlaying ? "auto" : "none"}
        onError={vlens.cachePartial(onVideoError, state, load, token, video.index)}
        onLoadedMetadata={vlens.cachePartial(onLoadedMetadata, state)}
        onPlay={vlens.cachePartial(onPlayState, state, owner)}
        onPause={vlens.cachePartial(onPlayState, state, owner)}
      />
      {!state.started && (
        <button
          type="button"
          className="recap-play"
          aria-label={playLabel}
          onClick={event => onPlayTap(state, load, token, video.index, owner, event)}
        />
      )}
    </div>
  );
};

const PhotoRow = ({
  media,
  viewer,
  className = "",
  firstNumber = 1,
  visibleCount = 3,
}: {
  media: server.RecapMedia[];
  viewer: Viewer;
  className?: string;
  firstNumber?: number;
  visibleCount?: number;
}) => {
  const photos = media.filter(item => item.kind === "photo");
  if (photos.length === 0) return null;
  const row = (items: server.RecapMedia[], offset: number) => (
    <div className={`recap-photos ${className}`.trim()}>
      {items.map((photo, n) => (
        <button
          key={photo.url}
          type="button"
          className={`recap-photo${isPortrait(photo) ? " is-portrait" : ""}`}
          aria-label={copy.share.recapPage.openPhoto(n + firstNumber + offset)}
          onClick={event => openPhoto(viewer, photos, n + offset, event)}
        >
          <img
            src={`${photo.url}?size=medium`}
            alt=""
            loading="lazy"
            decoding="async"
            style={{ objectPosition: focusPosition(photo) }}
          />
        </button>
      ))}
    </div>
  );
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

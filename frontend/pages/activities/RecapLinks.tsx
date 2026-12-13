import * as preact from "preact";
import * as vlens from "vlens";
import { ArrowDown, ArrowUp, Copy, Eye, Link } from "lucide-preact";
import { Icon } from "../../components/Icon";
import { FocusPicker } from "../../components/FocusPicker";
import { coverFrame, defaultFocus } from "../../lib/recapHighlights";
import * as server from "../../server";
import { copy } from "../../lib/copy";
import {
  CompetitionShare,
  RecapClipChoice,
  RecapMediaChoice,
  RecapPreviewChoice,
  RecapPresentation,
  recapClipCount,
  recapLinkInput,
} from "../../lib/share/competitionShare";
import { clipLabel, clipLengthMs } from "../../lib/clipTimes";
import { formatDuration } from "../../lib/videoFiles";
import { ActivityLabels } from "./labels";
import "./recap-links-styles";

const text = copy.share.recapLink;

type GroupBy = "dancer" | "day" | "none";

export type RecapLinksState = {
  eventId: number;
  links: server.RecapLinkView[];
  loadError: string;
  expiresInDays: number;
  confirming: boolean;
  publishing: boolean;
  created: string;
  copied: boolean;
  error: string;
  busyId: number;
  /** Keys of the media the sender unticked for the next link. */
  unpicked: Set<string>;
  preview: RecapPreviewChoice;
  groupBy: GroupBy | null;
  sortByPlacement: boolean;
  introduction: string;
  /** Clips by video id, for the videos on the event's performances. */
  clips: Record<number, server.VideoClip[]>;
  clipsLoading: boolean;
  clipsError: string;
  clipVideoIds: number[];
  clipsRequest: number;
  coverFocus: server.Focus | null;
  coverSize: { src: string; width: number; height: number } | null;
  featuredClipId: number;
  /** Clip ids in the sender's order; empty keeps show order. */
  clipOrder: number[];
  showsPortraits: boolean;
  previewLoading: boolean;
  previewError: string;
  previewRecap: server.PublishedRecap | null;
  recapPage: typeof import("../recap/recap") | null;
};

export function newRecapLinks(): RecapLinksState {
  return {
    eventId: 0,
    links: [],
    loadError: "",
    expiresInDays: 30,
    confirming: false,
    publishing: false,
    created: "",
    copied: false,
    error: "",
    busyId: 0,
    unpicked: new Set(),
    preview: "default",
    groupBy: null,
    sortByPlacement: false,
    introduction: "",
    clips: {},
    clipsLoading: false,
    clipsError: "",
    clipVideoIds: [],
    clipsRequest: 0,
    coverFocus: null,
    coverSize: null,
    featuredClipId: 0,
    clipOrder: [],
    showsPortraits: false,
    previewLoading: false,
    previewError: "",
    previewRecap: null,
    recapPage: null,
  };
}

function presentation(state: RecapLinksState): RecapPresentation {
  return {
    coverFocus: state.coverFocus,
    featuredClipId: state.featuredClipId,
    clipOrder: state.clipOrder,
    showsPortraits: state.showsPortraits,
  };
}

/** Starts the panel fresh for this event and fetches its existing links. */
export async function openRecapLinks(
  state: RecapLinksState,
  eventId: number,
  videoIds: number[] = []
) {
  state.eventId = eventId;
  state.confirming = false;
  state.publishing = false;
  state.created = "";
  state.copied = false;
  state.error = "";
  state.loadError = "";
  state.unpicked = new Set();
  state.preview = "default";
  state.groupBy = null;
  state.sortByPlacement = false;
  state.introduction = "";
  state.clips = {};
  state.coverFocus = null;
  state.coverSize = null;
  state.featuredClipId = 0;
  state.clipOrder = [];
  state.showsPortraits = false;
  state.previewRecap = null;
  state.previewError = "";
  void loadRecapClips(state, eventId, videoIds);
  const [resp, err] = await server.ListRecapLinks({ eventId });
  if (state.eventId !== eventId) return;
  if (err || !resp) state.loadError = text.loadFailed;
  else state.links = resp.links ?? [];
  vlens.scheduleRedraw();
}

async function loadRecapClips(state: RecapLinksState, eventId: number, videoIds: number[]) {
  const request = ++state.clipsRequest;
  state.clipVideoIds = videoIds;
  state.clipsLoading = videoIds.length > 0;
  state.clipsError = "";
  const lists = await Promise.all(
    [...new Set(videoIds)].map(async videoId => {
      const [resp] = await server.ListVideoClips({ videoId });
      return [videoId, resp ? (resp.clips ?? []) : null] as const;
    })
  );
  if (state.eventId !== eventId || state.clipsRequest !== request) return;
  state.clipsLoading = false;
  if (lists.some(([, clips]) => clips === null)) {
    state.clipsError = "Couldn't load the clips. Try again before creating a link.";
  } else {
    state.clips = Object.fromEntries(lists.map(([id, clips]) => [id, clips ?? []]));
  }
  vlens.scheduleRedraw();
}

function retryRecapClips(state: RecapLinksState) {
  void loadRecapClips(state, state.eventId, state.clipVideoIds);
  vlens.scheduleRedraw();
}

function onExpiryChange(state: RecapLinksState, event: Event) {
  state.expiresInDays = Number((event.target as HTMLSelectElement).value) || 0;
  vlens.scheduleRedraw();
}

function setConfirming(state: RecapLinksState, confirming: boolean) {
  if (confirming && (state.clipsLoading || state.clipsError)) return;
  state.confirming = confirming;
  state.error = "";
  vlens.scheduleRedraw();
}

function recapGrouping(state: RecapLinksState, showsNames: boolean): GroupBy {
  const requested = state.groupBy ?? (showsNames ? "dancer" : "day");
  return requested === "dancer" && !showsNames ? "day" : requested;
}

function onGroupChange(state: RecapLinksState, event: Event) {
  state.groupBy = (event.target as HTMLSelectElement).value as GroupBy;
  vlens.scheduleRedraw();
}

function onSortChange(state: RecapLinksState, event: Event) {
  state.sortByPlacement = (event.target as HTMLInputElement).checked;
  vlens.scheduleRedraw();
}

async function onPublish(
  state: RecapLinksState,
  recap: CompetitionShare,
  appearances: server.AppearanceDetail[]
) {
  if (state.publishing || state.clipsLoading || state.clipsError) return;
  state.publishing = true;
  state.error = "";
  vlens.scheduleRedraw();

  const eventId = state.eventId;
  const [resp, err] = await server.CreateRecapLink({
    eventId,
    expiresInDays: state.expiresInDays,
    recap: linkInput(state, recap, appearances),
  });
  state.publishing = false;
  if (state.eventId !== eventId) return;
  if (err || !resp) {
    state.error = err || "Couldn't create the link.";
  } else {
    state.created = resp.url;
    state.copied = false;
    state.confirming = false;
    state.links = [resp.link, ...state.links];
  }
  vlens.scheduleRedraw();
}

function linkInput(
  state: RecapLinksState,
  recap: CompetitionShare,
  appearances: server.AppearanceDetail[]
): server.RecapInput {
  return recapLinkInput(
    recap,
    appearances,
    {
      groupBy: recapGrouping(state, recap.showsNames),
      sortByPlacement: state.sortByPlacement,
      introduction: state.introduction,
    },
    presentation(state)
  );
}

async function onPreviewPage(
  state: RecapLinksState,
  recap: CompetitionShare,
  appearances: server.AppearanceDetail[]
) {
  if (state.previewLoading) return;
  state.previewLoading = true;
  state.previewError = "";
  vlens.scheduleRedraw();
  const eventId = state.eventId;
  const [[resp, err], page] = await Promise.all([
    server.PreviewRecapLink({ eventId, recap: linkInput(state, recap, appearances) }),
    state.recapPage ?? import("../recap/recap"),
  ]);
  state.previewLoading = false;
  if (state.eventId !== eventId) return;
  state.recapPage = page;
  if (resp) state.previewRecap = resp.recap;
  else state.previewError = err || text.previewFailed;
  vlens.scheduleRedraw();
}

function closePreview(state: RecapLinksState) {
  state.previewRecap = null;
  vlens.scheduleRedraw();
}

function onPreviewKey(state: RecapLinksState, event: KeyboardEvent) {
  if (event.key === "Escape") {
    event.stopPropagation();
    event.preventDefault();
    closePreview(state);
  }
}

function setCoverFocus(state: RecapLinksState, focus: server.Focus | null) {
  state.coverFocus = focus;
  vlens.scheduleRedraw();
}

function onCoverLoad(state: RecapLinksState, event: Event) {
  const img = event.currentTarget as HTMLImageElement;
  if (!img.naturalWidth) return;
  state.coverSize = {
    src: img.getAttribute("src") ?? "",
    width: img.naturalWidth,
    height: img.naturalHeight,
  };
  vlens.scheduleRedraw();
}

function setFeatured(state: RecapLinksState, clipId: number) {
  state.featuredClipId = clipId;
  vlens.scheduleRedraw();
}

function moveClip(state: RecapLinksState, ordered: number[], at: number, direction: 1 | -1) {
  const to = at + direction;
  if (to < 0 || to >= ordered.length) return;
  const order = [...ordered];
  [order[at], order[to]] = [order[to], order[at]];
  state.clipOrder = order;
  vlens.scheduleRedraw();
}

function useShowOrder(state: RecapLinksState) {
  state.clipOrder = [];
  vlens.scheduleRedraw();
}

function onPortraitsChange(state: RecapLinksState, event: Event) {
  state.showsPortraits = (event.target as HTMLInputElement).checked;
  vlens.scheduleRedraw();
}

/** Included clips in the order they'll play: the sender's, then the rest in show order. */
export function orderedClips(recap: CompetitionShare, clipOrder: number[]): RecapClipChoice[] {
  const shown = recap.routines.flatMap(routine =>
    routine.performances.flatMap(performance => {
      const place = (clip: RecapClipChoice) =>
        performance.media.findIndex(item => item.id === clip.videoId);
      return performance.clips
        .filter(clip => clip.included)
        .sort((a, b) => place(a) - place(b) || a.startMs - b.startMs);
    })
  );
  const rank = new Map(clipOrder.map((id, i) => [id, i]));
  const placed = shown
    .filter(clip => rank.has(clip.id))
    .sort((a, b) => rank.get(a.id)! - rank.get(b.id)!);
  return [...placed, ...shown.filter(clip => !rank.has(clip.id))];
}

function previewSource(option: { kind: string; id: number; thumbUrl: string }): string {
  return option.kind === "clip" ? option.thumbUrl : `/api/photo/${option.id}/large`;
}

async function onCopy(state: RecapLinksState) {
  try {
    await navigator.clipboard.writeText(state.created);
    state.copied = true;
  } catch {
    state.copied = false;
  }
  vlens.scheduleRedraw();
}

async function onRevoke(state: RecapLinksState, id: number) {
  if (state.busyId) return;
  state.busyId = id;
  state.error = "";
  vlens.scheduleRedraw();

  const [, err] = await server.RevokeRecapLink({ id });
  state.busyId = 0;
  if (err) {
    state.error = err;
  } else {
    state.links = state.links.filter(link => link.id !== id);
  }
  vlens.scheduleRedraw();
}

function onToggleMedia(state: RecapLinksState, key: string) {
  if (state.unpicked.has(key)) state.unpicked.delete(key);
  else state.unpicked.add(key);
  vlens.scheduleRedraw();
}

function onPreviewChange(state: RecapLinksState, preview: RecapPreviewChoice) {
  state.preview = preview;
  state.coverFocus = null;
  vlens.scheduleRedraw();
}

function selectAll(event: FocusEvent) {
  (event.target as HTMLInputElement).select();
}

function localDay(timestamp: string): string {
  const date = new Date(timestamp);
  return isNaN(date.getTime()) ? "" : date.toLocaleDateString();
}

function lastsText(days: number): string {
  return days > 0 ? text.forDays(days) : text.untilTurnedOff;
}

export const RecapLinks = ({
  state,
  recap,
  appearances,
  labels,
}: {
  state: RecapLinksState;
  recap: CompetitionShare;
  appearances: server.AppearanceDetail[];
  labels: ActivityLabels;
}) => {
  const count = recap.routines.length;
  const picked = recap.routines
    .flatMap(routine => routine.performances)
    .flatMap(performance => performance.media)
    .concat(recap.media)
    .filter(item => item.included);
  const photos = picked.filter(item => item.kind === "photo").length;
  const videos = picked.length - photos;
  const clips = recapClipCount(recap);
  const parts = [
    `${count} ${(count === 1 ? labels.entry : labels.entryPlural).toLowerCase()}`,
    videos ? text.videoCount(videos) : "",
    clips ? text.clipCount(clips) : "",
    photos ? text.photoCount(photos) : "",
  ].filter(Boolean);
  const included =
    parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}` : parts[0];
  const showsNames = recap.showsNames;

  return (
    <section className="recap-links" aria-labelledby="recapLinksTitle">
      <h3 id="recapLinksTitle">{text.title}</h3>
      <p className="share-dialog-note">{text.explain}</p>

      {state.created ? (
        <div className="recap-link-created">
          <p className="share-dialog-note">{text.created}</p>
          <div className="recap-link-row">
            <input
              className="recap-link-url"
              type="text"
              readOnly
              value={state.created}
              aria-label={text.title}
              onFocus={selectAll}
            />
            <button
              type="button"
              className="btn btn-secondary"
              onClick={vlens.cachePartial(onCopy, state)}
            >
              <Icon symbol={Copy} /> {state.copied ? copy.share.copied : text.copy}
            </button>
          </div>
        </div>
      ) : state.confirming ? (
        <div className="recap-link-confirm">
          <p>{text.confirm(included, showsNames, lastsText(state.expiresInDays))}</p>
          {state.introduction.trim() && <p>{state.introduction.trim()}</p>}
          {recap.preview !== null && (
            <img
              className="recap-link-cover-preview"
              src={recap.preview.thumbUrl}
              alt={text.previewTitle}
            />
          )}
          <div className="recap-link-row">
            <button
              type="button"
              className="btn btn-primary"
              disabled={state.publishing || count === 0 || state.clipsLoading || !!state.clipsError}
              onClick={vlens.cachePartial(onPublish, state, recap, appearances)}
            >
              {state.publishing ? text.publishing : text.publish}
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              disabled={state.publishing}
              onClick={vlens.cachePartial(setConfirming, state, false)}
            >
              {text.cancel}
            </button>
          </div>
        </div>
      ) : (
        <>
          <label className="form-group">
            <span>Introduction for link recipients (optional)</span>
            <textarea
              rows={2}
              maxLength={500}
              value={state.introduction}
              onInput={e => {
                state.introduction = e.currentTarget.value;
                vlens.scheduleRedraw();
              }}
            />
          </label>
          {!recap.noncompetitive && (
            <div className="recap-link-row">
              <label className="recap-link-expiry">
                <span>{text.groupBy}</span>
                <select
                  value={recapGrouping(state, showsNames)}
                  onChange={vlens.cachePartial(onGroupChange, state)}
                >
                  {showsNames && <option value="dancer">{labels.roster}</option>}
                  <option value="day">{text.groupByDay}</option>
                  <option value="none">{text.groupByNone}</option>
                </select>
              </label>
              <label className="recap-link-expiry">
                <input
                  type="checkbox"
                  checked={state.sortByPlacement}
                  onChange={vlens.cachePartial(onSortChange, state)}
                />
                <span>{text.sortByPlacement}</span>
              </label>
            </div>
          )}
          <RecapMediaPicker state={state} recap={recap} />
        </>
      )}

      {!state.created && !state.confirming && (
        <div className="recap-link-row">
          <label className="recap-link-expiry">
            <span>{text.lasts}</span>
            <select
              value={String(state.expiresInDays)}
              onChange={vlens.cachePartial(onExpiryChange, state)}
            >
              {text.expiryOptions.map(option => (
                <option key={option.days} value={String(option.days)}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            className="btn btn-secondary"
            disabled={
              count === 0 || state.clipsLoading || !!state.clipsError || state.previewLoading
            }
            onClick={vlens.cachePartial(onPreviewPage, state, recap, appearances)}
          >
            <Icon symbol={Eye} /> {state.previewLoading ? text.previewing : text.previewPage}
          </button>
          <button
            type="button"
            className="btn btn-secondary"
            disabled={count === 0 || state.clipsLoading || !!state.clipsError}
            onClick={vlens.cachePartial(setConfirming, state, true)}
          >
            <Icon symbol={Link} /> {text.create}
          </button>
        </div>
      )}
      {state.previewError && (
        <p className="error-message" role="alert">
          {state.previewError}
        </p>
      )}
      {state.previewRecap && state.recapPage && (
        <div
          className="recap-link-page-preview"
          role="dialog"
          aria-modal="true"
          aria-label={text.previewPage}
          onKeyDown={vlens.cachePartial(onPreviewKey, state)}
        >
          <div className="recap-link-page-preview-bar">
            <span>{text.previewBanner}</span>
            <button
              type="button"
              className="btn btn-primary btn-small"
              autoFocus
              onClick={vlens.cachePartial(closePreview, state)}
            >
              {text.closePreview}
            </button>
          </div>
          <state.recapPage.RecapPage
            recap={state.previewRecap}
            createdAt={new Date().toISOString()}
            token="preview"
            preview
          />
        </div>
      )}

      {state.error && (
        <p className="error-message" role="alert">
          {state.error}
        </p>
      )}
      {state.clipsLoading && <p role="status">Loading clips…</p>}
      {state.clipsError && (
        <div role="alert">
          <p>{state.clipsError}</p>
          <button type="button" onClick={vlens.cachePartial(retryRecapClips, state)}>
            {copy.share.recapPage.tryAgain}
          </button>
        </div>
      )}
      <p className="share-dialog-note">{text.turnOffNote}</p>

      {state.loadError && <p className="share-dialog-note">{state.loadError}</p>}
      {state.links.length > 0 && (
        <div className="recap-link-list">
          <h4>{text.existing}</h4>
          <ul>
            {state.links.map(link => (
              <RecapLinkRow key={link.id} state={state} link={link} labels={labels} />
            ))}
          </ul>
        </div>
      )}
    </section>
  );
};

function mediaLabel(media: RecapMediaChoice[], item: RecapMediaChoice, where: string): string {
  const n = media.filter(other => other.kind === item.kind).indexOf(item) + 1;
  return item.kind === "video" ? text.videoLabel(n, where) : text.photoLabel(n, where);
}

const RecapMediaPicker = ({
  state,
  recap,
}: {
  state: RecapLinksState;
  recap: CompetitionShare;
}) => {
  const groups = [{ where: recap.eventName, media: recap.media, clips: [] as RecapClipChoice[] }]
    .concat(
      recap.routines.flatMap(routine =>
        routine.performances.map(performance => ({
          where: [routine.name, performance.when, performance.matchup].filter(Boolean).join(" · "),
          media: performance.media,
          clips: performance.clips,
        }))
      )
    )
    .filter(group => group.media.length > 0 || group.clips.length > 0);
  if (groups.length === 0) return null;
  const hasVideos = groups.some(
    group => group.clips.length > 0 || group.media.some(item => item.kind === "video")
  );
  const clipCount = recapClipCount(recap);
  const labelOf = new Map(
    groups.flatMap(group => [
      ...group.media.map(item => [item.key, mediaLabel(group.media, item, group.where)] as const),
      ...group.clips.map(clip => [clip.key, clipLabel(clip)] as const),
    ])
  );
  return (
    <div className="recap-link-media">
      <h4>{hasVideos ? text.mediaTitleWithVideos : text.mediaTitle}</h4>
      <p className="share-dialog-note">{text.mediaNote}</p>
      {groups.map((group, i) => (
        <fieldset key={i} className="recap-link-media-group">
          <legend>{group.where}</legend>
          <div className="recap-link-media-row">
            {group.media.map(item => (
              <div key={item.key} className={item.kind === "video" ? "recap-link-video-picks" : ""}>
                <label
                  className={`recap-link-media-item${item.kind === "video" ? " is-video" : ""}`}
                >
                  <input
                    type="checkbox"
                    checked={item.included}
                    aria-label={mediaLabel(group.media, item, group.where)}
                    onChange={vlens.cachePartial(onToggleMedia, state, item.key)}
                  />
                  <img src={`/api/photo/${item.id}/thumb`} alt="" loading="lazy" />
                </label>
                {item.kind === "video" && group.clips.some(clip => clip.videoId === item.id) && (
                  <ul
                    className="recap-link-clips"
                    aria-label={text.clipsIn(mediaLabel(group.media, item, group.where))}
                  >
                    {group.clips
                      .filter(clip => clip.videoId === item.id)
                      .map(clip => (
                        <li key={clip.key}>
                          <label className="recap-link-clip">
                            <input
                              type="checkbox"
                              checked={clip.included}
                              onChange={vlens.cachePartial(onToggleMedia, state, clip.key)}
                            />
                            {clip.thumbUrl ? (
                              <img src={clip.thumbUrl} alt="" loading="lazy" />
                            ) : (
                              <span className="recap-link-clip-poster" />
                            )}
                            <span className="recap-link-clip-label">
                              {clipLabel(clip)}
                              {clip.people.length > 0 && (
                                <small className="recap-link-clip-people">
                                  {clip.people.map(person => person.name).join(", ")}
                                </small>
                              )}
                            </span>
                            <span className="recap-link-clip-length">
                              {formatDuration(clipLengthMs(clip))}
                            </span>
                          </label>
                        </li>
                      ))}
                  </ul>
                )}
              </div>
            ))}
          </div>
        </fieldset>
      ))}
      {clipCount > 0 && <p className="share-dialog-note">{text.clipsInLink(clipCount)}</p>}
      {recap.previewChoices.length > 0 && (
        <fieldset className="recap-link-media-group recap-link-preview">
          <legend>{text.previewTitle}</legend>
          <p className="share-dialog-note">{text.previewNote}</p>
          <div className="recap-link-media-row">
            <label className="recap-link-preview-none">
              <input
                type="radio"
                name="recap-preview"
                checked={recap.preview === null}
                onChange={vlens.cachePartial(onPreviewChange, state, "none")}
              />
              <span>{text.noImage}</span>
            </label>
            {recap.previewChoices.map(item => (
              <label
                key={item.key}
                className={`recap-link-media-item${item.kind === "video" ? " is-video" : ""}`}
              >
                <input
                  type="radio"
                  name="recap-preview"
                  checked={recap.preview?.key === item.key}
                  aria-label={labelOf.get(item.key)}
                  onChange={vlens.cachePartial(onPreviewChange, state, item.key)}
                />
                <img src={item.thumbUrl} alt="" loading="lazy" />
              </label>
            ))}
          </div>
        </fieldset>
      )}
      <CoverFraming state={state} recap={recap} />
      <HighlightsOrder state={state} recap={recap} />
      {recap.showsNames && (
        <label className="recap-link-expiry recap-link-portraits">
          <input
            type="checkbox"
            checked={state.showsPortraits}
            onChange={vlens.cachePartial(onPortraitsChange, state)}
          />
          <span>
            {text.showsPortraits}
            <small className="share-dialog-note">{text.showsPortraitsNote}</small>
          </span>
        </label>
      )}
    </div>
  );
};

const CoverFraming = ({ state, recap }: { state: RecapLinksState; recap: CompetitionShare }) => {
  const option = recap.preview;
  if (!option) return null;
  const src = previewSource(option);
  const size = state.coverSize?.src === src ? state.coverSize : null;
  const framed = { width: size?.width ?? 4, height: size?.height ?? 3, focus: state.coverFocus };
  return (
    <fieldset className="recap-link-media-group recap-link-framing">
      <legend>{text.coverFraming}</legend>
      <p className="share-dialog-note">{text.coverFramingNote}</p>
      <FocusPicker
        width={framed.width}
        height={framed.height}
        frame={coverFrame(framed)}
        focus={defaultFocus(framed)}
        label={text.coverFraming}
        onChange={vlens.cachePartial(setCoverFocus, state)}
      >
        <img src={src} alt="" onLoad={vlens.cachePartial(onCoverLoad, state)} />
      </FocusPicker>
      {state.coverFocus && (
        <button
          type="button"
          className="btn btn-secondary btn-small"
          onClick={() => setCoverFocus(state, null)}
        >
          {text.resetFraming}
        </button>
      )}
    </fieldset>
  );
};

const HighlightsOrder = ({ state, recap }: { state: RecapLinksState; recap: CompetitionShare }) => {
  const clips = orderedClips(recap, state.clipOrder);
  if (clips.length === 0) return null;
  const ids = clips.map(clip => clip.id);
  const featured = ids.includes(state.featuredClipId) ? state.featuredClipId : ids[0];
  return (
    <fieldset className="recap-link-media-group recap-link-order">
      <legend>{text.highlightsTitle}</legend>
      <p className="share-dialog-note">{text.highlightsNote}</p>
      <ol className="recap-link-order-list">
        {clips.map((clip, i) => {
          const label = clipLabel(clip);
          return (
            <li key={clip.key}>
              <label className="recap-link-order-feature">
                <input
                  type="radio"
                  name="recap-featured"
                  checked={clip.id === featured}
                  aria-label={text.featured(label)}
                  onChange={vlens.cachePartial(setFeatured, state, clip.id)}
                />
                {clip.thumbUrl ? (
                  <img src={clip.thumbUrl} alt="" loading="lazy" />
                ) : (
                  <span className="recap-link-clip-poster" />
                )}
                <span className="recap-link-clip-label">{label}</span>
              </label>
              <span className="recap-link-order-moves">
                <button
                  type="button"
                  className="btn btn-secondary btn-small"
                  aria-label={text.moveUp(label)}
                  disabled={i === 0}
                  onClick={vlens.cachePartial(moveClip, state, ids, i, -1)}
                >
                  <Icon symbol={ArrowUp} size={14} />
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-small"
                  aria-label={text.moveDown(label)}
                  disabled={i === clips.length - 1}
                  onClick={vlens.cachePartial(moveClip, state, ids, i, 1)}
                >
                  <Icon symbol={ArrowDown} size={14} />
                </button>
              </span>
            </li>
          );
        })}
      </ol>
      {state.clipOrder.length > 0 && (
        <button
          type="button"
          className="btn btn-secondary btn-small"
          onClick={vlens.cachePartial(useShowOrder, state)}
        >
          {text.showOrder}
        </button>
      )}
    </fieldset>
  );
};

const RecapLinkRow = ({
  state,
  link,
  labels,
}: {
  state: RecapLinksState;
  link: server.RecapLinkView;
  labels: ActivityLabels;
}) => {
  const routines = `${link.routineCount} ${(link.routineCount === 1 ? labels.entry : labels.entryPlural).toLowerCase()}`;
  const expiry = link.expired
    ? text.expired
    : link.expiresAt
      ? text.expires(localDay(link.expiresAt))
      : text.noExpiry;
  return (
    <li className={link.expired ? "recap-link-item is-expired" : "recap-link-item"}>
      <div>
        <p>{text.createdBy(localDay(link.createdAt), link.createdByName)}</p>
        <p className="share-dialog-note">
          {[routines, link.isSnapshot ? copy.share.asOf(localDay(link.createdAt)) : "", expiry]
            .filter(Boolean)
            .join(" · ")}
        </p>
      </div>
      {link.canRevoke && (
        <button
          type="button"
          className="btn btn-secondary btn-small"
          disabled={state.busyId !== 0}
          onClick={vlens.cachePartial(onRevoke, state, link.id)}
        >
          {link.expired ? text.remove : text.turnOff}
        </button>
      )}
    </li>
  );
};

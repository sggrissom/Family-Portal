import { ArrowDown, ArrowUp, Play, Plus, RotateCcw, SkipBack, SkipForward, X } from "lucide-preact";
import * as preact from "preact";
import * as vlens from "vlens";
import * as server from "../../server";
import { Icon } from "../../components/Icon";
import { VideoPlayer } from "../../components/VideoPlayer";
import { clipLabel, clipPeopleText } from "../../lib/clipTimes";
import { copy } from "../../lib/copy";
import {
  addableClips,
  moveClip,
  setName,
  setTitle,
  shownSets,
  showOffer,
} from "../../lib/eventHighlights";
import type { ActivityLabels } from "./labels";
import "./event-highlights-styles";

const text = copy.eventHighlights;

type LoadedVideo = { photo: server.Image; playback: server.GetVideoPlaybackResponse | null };

type HighlightsPlayer = {
  personId: number;
  index: number;
  request: number;
  video: LoadedVideo | null;
  error: string;
};

export type EventHighlightsState = {
  eventId: number;
  load: number;
  source: server.EventHighlightsResponse | null | undefined;
  data: server.EventHighlightsResponse | null;
  loadError: string;
  editing: number | null;
  draft: number[];
  saving: boolean;
  error: string;
  stale: boolean;
  player: HighlightsPlayer | null;
  videos: Map<number, LoadedVideo>;
};

export const newEventHighlights = (): EventHighlightsState => ({
  eventId: 0,
  load: 0,
  source: undefined,
  data: null,
  loadError: "",
  editing: null,
  draft: [],
  saving: false,
  error: "",
  stale: false,
  player: null,
  videos: new Map(),
});

function forOtherEvent(state: EventHighlightsState, eventId: number) {
  if (state.eventId === eventId) return;
  Object.assign(state, newEventHighlights(), { load: state.load + 1 });
  state.eventId = eventId;
}

export function showEventHighlights(
  state: EventHighlightsState,
  eventId: number,
  resp: server.EventHighlightsResponse | null
) {
  if (state.eventId === eventId && state.source === resp) return;
  forOtherEvent(state, eventId);
  state.source = resp;
  state.load++;
  state.data = resp;
  state.loadError = resp ? "" : text.loadFailed;
}

export async function loadEventHighlights(state: EventHighlightsState, eventId: number) {
  forOtherEvent(state, eventId);
  const load = ++state.load;
  const [resp, err] = await server.GetEventHighlights({ eventId });
  if (state.load !== load) return;
  if (resp) state.data = resp;
  state.loadError = resp ? "" : err || text.loadFailed;
  vlens.scheduleRedraw();
}

function setOf(state: EventHighlightsState, personId: number): server.EventHighlightSet | null {
  const data = state.data;
  if (!data) return null;
  if (personId === 0) return data.show;
  return (data.people ?? []).find(set => set.personId === personId) ?? null;
}

function replaceSet(state: EventHighlightsState, saved: server.EventHighlightSet) {
  const data = state.data;
  if (!data) return;
  state.data =
    saved.personId === 0
      ? { ...data, show: saved }
      : {
          ...data,
          people: (data.people ?? []).map(set => (set.personId === saved.personId ? saved : set)),
        };
}

function startEditing(state: EventHighlightsState, personId: number) {
  const set = setOf(state, personId);
  if (!set || state.saving) return;
  state.editing = personId;
  state.draft = (set.clips ?? []).map(c => c.id);
  state.error = "";
  state.stale = false;
  vlens.scheduleRedraw();
}

function cancelEditing(state: EventHighlightsState) {
  if (state.saving) return;
  state.editing = null;
  state.draft = [];
  state.error = "";
  state.stale = false;
  vlens.scheduleRedraw();
}

function addToDraft(state: EventHighlightsState, clipId: number) {
  if (!state.draft.includes(clipId)) state.draft = [...state.draft, clipId];
  vlens.scheduleRedraw();
}

function removeFromDraft(state: EventHighlightsState, clipId: number) {
  state.draft = state.draft.filter(id => id !== clipId);
  vlens.scheduleRedraw();
}

function moveInDraft(state: EventHighlightsState, index: number, by: -1 | 1) {
  state.draft = moveClip(state.draft, index, by);
  vlens.scheduleRedraw();
}

async function saveSet(state: EventHighlightsState, personId: number, clipIds: number[]) {
  const set = setOf(state, personId);
  if (!set || state.saving) return;
  state.saving = true;
  state.error = "";
  state.stale = false;
  vlens.scheduleRedraw();
  const [resp, err] = await server.SetHighlights({
    eventId: state.eventId,
    personId,
    revision: set.revision,
    clipIds,
  });
  state.saving = false;
  if (!resp) {
    state.stale = err === server.ErrHighlightsChanged;
    state.error = err || text.saveFailed;
    vlens.scheduleRedraw();
    return;
  }
  replaceSet(state, resp.highlights);
  if (state.editing === personId) {
    state.editing = null;
    state.draft = [];
  }
  if (state.player?.personId === personId) state.player = null;
  vlens.scheduleRedraw();
}

function acceptOffer(state: EventHighlightsState) {
  if (!state.data) return;
  return saveSet(
    state,
    0,
    showOffer(state.data).map(c => c.id)
  );
}

function saveDraft(state: EventHighlightsState, personId: number) {
  return saveSet(state, personId, state.draft);
}

async function reload(state: EventHighlightsState) {
  state.editing = null;
  state.draft = [];
  state.error = "";
  state.stale = false;
  state.player = null;
  await loadEventHighlights(state, state.eventId);
}

function playerClips(state: EventHighlightsState): server.VideoClip[] {
  return state.player ? (setOf(state, state.player.personId)?.clips ?? []) : [];
}

async function showClip(state: EventHighlightsState, personId: number, index: number) {
  const clip = (setOf(state, personId)?.clips ?? [])[index];
  if (!clip) return;
  const player: HighlightsPlayer = {
    personId,
    index,
    request: (state.player?.request ?? 0) + 1,
    video: state.videos.get(clip.sourceImageId) ?? null,
    error: "",
  };
  state.player = player;
  vlens.scheduleRedraw();
  if (player.video) return;
  const videoId = clip.sourceImageId;
  const [[photo, err], [playback]] = await Promise.all([
    server.GetPhoto({ id: videoId }),
    server.GetVideoPlayback({ id: videoId }),
  ]);
  if (photo) state.videos.set(videoId, { photo: photo.image, playback: playback ?? null });
  if (state.player !== player) return;
  player.video = state.videos.get(videoId) ?? null;
  player.error = player.video ? "" : err || text.videoFailed;
  vlens.scheduleRedraw();
}

function watch(state: EventHighlightsState, personId: number) {
  return showClip(state, personId, 0);
}

function step(state: EventHighlightsState, by: -1 | 1) {
  const player = state.player;
  if (!player) return;
  const index = player.index + by;
  if (index < 0 || index >= playerClips(state).length) return;
  return showClip(state, player.personId, index);
}

function onClipTime(
  state: EventHighlightsState,
  index: number,
  clip: server.VideoClip,
  seconds: number
) {
  if (state.player?.index !== index) return;
  if (seconds * 1000 < clip.endMs - 1) return;
  void step(state, 1);
}

function closePlayer(state: EventHighlightsState) {
  state.player = null;
  vlens.scheduleRedraw();
}

export const EventHighlights = ({
  state,
  labels,
  editable,
}: {
  state: EventHighlightsState;
  labels: ActivityLabels;
  editable: boolean;
}) => {
  const data = state.data;
  if (!data) {
    return editable && state.loadError ? (
      <section className="activities-section">
        <div className="activities-section-head">
          <h2>{text.title}</h2>
        </div>
        <div className="error-message" role="alert">
          {state.loadError}{" "}
          <button type="button" className="link-button" onClick={vlens.cachePartial(reload, state)}>
            <Icon symbol={RotateCcw} size={14} /> {text.reload}
          </button>
        </div>
      </section>
    ) : null;
  }
  const sets = shownSets(data, editable);
  if (sets.length === 0) return null;
  return (
    <section className="activities-section event-highlights" aria-label={text.title}>
      <div className="activities-section-head">
        <h2>{text.title}</h2>
      </div>
      {(state.error || state.loadError) && (
        <div className="error-message" role="alert">
          {state.error || state.loadError}{" "}
          {(state.stale || !state.error) && (
            <button
              type="button"
              className="link-button"
              onClick={vlens.cachePartial(reload, state)}
            >
              <Icon symbol={RotateCcw} size={14} /> {text.reload}
            </button>
          )}
        </div>
      )}
      <HighlightsWatch state={state} labels={labels} />
      <div className="event-highlight-sets">
        {sets.map(set => (
          <HighlightSetView
            key={set.personId}
            state={state}
            set={set}
            labels={labels}
            editable={editable}
          />
        ))}
      </div>
    </section>
  );
};

const HighlightsWatch = ({
  state,
  labels,
}: {
  state: EventHighlightsState;
  labels: ActivityLabels;
}) => {
  const player = state.player;
  if (!player) return null;
  const set = setOf(state, player.personId);
  const clips = playerClips(state);
  const clip = clips[player.index];
  if (!set || !clip) return null;
  const index = player.index;
  return (
    <div className="event-highlights-player" role="region" aria-label={setTitle(set, labels.event)}>
      <div className="event-highlights-player-head">
        <h3>{setTitle(set, labels.event)}</h3>
        <span className="event-highlights-position">{text.position(index + 1, clips.length)}</span>
        <button
          type="button"
          className="btn btn-outline btn-small"
          aria-label={text.closePlayer}
          onClick={vlens.cachePartial(closePlayer, state)}
        >
          <Icon symbol={X} />
        </button>
      </div>
      {player.video ? (
        <VideoPlayer
          photo={player.video.photo}
          playback={player.video.playback}
          startAt={clip.startMs / 1000}
          endAt={clip.endMs / 1000}
          autoPlay
          playOnChange
          playRequest={player.request}
          onTime={seconds => onClipTime(state, index, clip, seconds)}
        />
      ) : player.error ? (
        <p className="error-message" role="alert">
          {player.error}
        </p>
      ) : (
        <p className="event-highlights-loading" role="status">
          {text.loading}
        </p>
      )}
      <p className="event-highlights-clip">{clipLabel(clip)}</p>
      <div className="event-highlights-steps">
        <button
          type="button"
          className="btn btn-outline btn-small"
          aria-label={text.previousClip}
          disabled={index === 0}
          onClick={vlens.cachePartial(step, state, -1)}
        >
          <Icon symbol={SkipBack} />
        </button>
        <button
          type="button"
          className="btn btn-outline btn-small"
          aria-label={text.nextClip}
          disabled={index >= clips.length - 1}
          onClick={vlens.cachePartial(step, state, 1)}
        >
          <Icon symbol={SkipForward} />
        </button>
      </div>
    </div>
  );
};

const HighlightSetView = ({
  state,
  set,
  labels,
  editable,
}: {
  state: EventHighlightsState;
  set: server.EventHighlightSet;
  labels: ActivityLabels;
  editable: boolean;
}) => {
  const title = setTitle(set, labels.event);
  const name = setName(set, labels.event);
  const clips = set.clips ?? [];
  if (editable && state.editing === set.personId) {
    return <HighlightSetEditor state={state} set={set} title={title} name={name} />;
  }
  const offer = editable && set.personId === 0 && clips.length === 0 ? showOffer(state.data!) : [];
  return (
    <div className="event-highlight-set">
      <div className="event-highlight-set-head">
        <h3>{title}</h3>
        <span className="event-highlight-count">{text.clipCount(clips.length)}</span>
      </div>
      {clips.length > 0 && <ClipStrip clips={clips} />}
      {offer.length > 0 && (
        <div className="event-highlight-offer">
          <p>{text.offer(labels.roster, offer.length)}</p>
          <ClipStrip clips={offer} />
          <button
            type="button"
            className="btn btn-secondary btn-small"
            disabled={state.saving}
            onClick={vlens.cachePartial(acceptOffer, state)}
          >
            {text.useOffer}
          </button>
        </div>
      )}
      <div className="event-highlight-actions">
        {clips.length > 0 && (
          <button
            type="button"
            className="btn btn-primary btn-small"
            aria-label={text.watch(name)}
            onClick={vlens.cachePartial(watch, state, set.personId)}
          >
            <Icon symbol={Play} /> {text.watchShort}
          </button>
        )}
        {editable && (
          <button
            type="button"
            className="btn btn-secondary btn-small"
            aria-label={text.edit(name)}
            disabled={state.saving || state.editing !== null}
            onClick={vlens.cachePartial(startEditing, state, set.personId)}
          >
            {clips.length > 0 ? text.editShort : text.addShort}
          </button>
        )}
      </div>
    </div>
  );
};

const ClipStrip = ({ clips }: { clips: server.VideoClip[] }) => (
  <ol className="event-highlight-clips">
    {clips.map(clip => (
      <li key={clip.id} className="event-highlight-clip">
        <ClipThumb clip={clip} />
        <span className="event-highlight-clip-label">{clipLabel(clip)}</span>
      </li>
    ))}
  </ol>
);

const ClipThumb = ({ clip }: { clip: server.VideoClip }) =>
  clip.thumbUrl ? (
    <img src={clip.thumbUrl} alt="" loading="lazy" />
  ) : (
    <span className="event-highlight-poster" />
  );

const HighlightSetEditor = ({
  state,
  set,
  title,
  name,
}: {
  state: EventHighlightsState;
  set: server.EventHighlightSet;
  title: string;
  name: string;
}) => {
  const all = state.data?.clips ?? [];
  const byId = new Map(all.map(c => [c.id, c]));
  for (const c of set.clips ?? []) if (!byId.has(c.id)) byId.set(c.id, c);
  const chosen = state.draft.map(id => byId.get(id)).filter((c): c is server.VideoClip => !!c);
  const addable = addableClips({ ...set, clips: chosen }, all);
  return (
    <div className="event-highlight-set event-highlight-editing">
      <div className="event-highlight-set-head">
        <h3>{title}</h3>
        <span className="event-highlight-count">{text.clipCount(chosen.length)}</span>
      </div>
      {chosen.length === 0 ? (
        <p className="form-hint">{text.emptyDraft}</p>
      ) : (
        <ol className="event-highlight-order" aria-label={text.order(name)}>
          {chosen.map((clip, i) => {
            const label = clipLabel(clip);
            return (
              <li key={clip.id} className="event-highlight-row">
                <ClipThumb clip={clip} />
                <span className="event-highlight-clip-label">
                  {label}
                  <ClipPeople clip={clip} />
                </span>
                <div className="event-highlight-row-actions">
                  <button
                    type="button"
                    className="btn btn-outline btn-small"
                    aria-label={text.moveEarlier(label)}
                    disabled={i === 0 || state.saving}
                    onClick={vlens.cachePartial(moveInDraft, state, i, -1)}
                  >
                    <Icon symbol={ArrowUp} />
                  </button>
                  <button
                    type="button"
                    className="btn btn-outline btn-small"
                    aria-label={text.moveLater(label)}
                    disabled={i === chosen.length - 1 || state.saving}
                    onClick={vlens.cachePartial(moveInDraft, state, i, 1)}
                  >
                    <Icon symbol={ArrowDown} />
                  </button>
                  <button
                    type="button"
                    className="btn btn-outline btn-small"
                    aria-label={text.remove(label)}
                    disabled={state.saving}
                    onClick={vlens.cachePartial(removeFromDraft, state, clip.id)}
                  >
                    <Icon symbol={X} />
                  </button>
                </div>
              </li>
            );
          })}
        </ol>
      )}
      {addable.length > 0 && (
        <div className="event-highlight-add">
          <h4>{text.addTitle}</h4>
          <ul className="event-highlight-order">
            {addable.map(clip => {
              const label = clipLabel(clip);
              return (
                <li key={clip.id} className="event-highlight-row">
                  <ClipThumb clip={clip} />
                  <span className="event-highlight-clip-label">
                    {label}
                    <ClipPeople clip={clip} />
                  </span>
                  <button
                    type="button"
                    className="btn btn-outline btn-small"
                    aria-label={text.add(label)}
                    disabled={state.saving}
                    onClick={vlens.cachePartial(addToDraft, state, clip.id)}
                  >
                    <Icon symbol={Plus} />
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      )}
      {all.length === 0 && <p className="form-hint">{text.noClips}</p>}
      <div className="form-actions">
        <button
          type="button"
          className="btn btn-primary"
          disabled={state.saving}
          onClick={vlens.cachePartial(saveDraft, state, set.personId)}
        >
          {text.save}
        </button>
        <button
          type="button"
          className="btn btn-secondary"
          disabled={state.saving}
          onClick={vlens.cachePartial(cancelEditing, state)}
        >
          {text.cancel}
        </button>
      </div>
    </div>
  );
};

const ClipPeople = ({ clip }: { clip: server.VideoClip }) => {
  const people = clipPeopleText(clip);
  return people ? <span className="event-highlight-clip-people">{people}</span> : null;
};

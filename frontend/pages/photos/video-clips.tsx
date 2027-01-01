import * as preact from "preact";
import * as vlens from "vlens";
import {
  Film,
  Link,
  Pencil,
  Repeat,
  Rewind,
  RotateCcw,
  Scissors,
  Trash2,
  Users,
} from "lucide-preact";
import * as server from "../../server";
import * as auth from "../../lib/authCache";
import { Icon } from "../../components/Icon";
import { FamilyPicker, resetPicker } from "../../components/PersonPicker";
import { formatDuration } from "../../lib/videoFiles";
import {
  choosePoster,
  clipLabel,
  clipLastSeconds,
  clipPeopleText,
  clipLengthMs,
  clipTime,
  defaultPosterMs,
  keepPosterInside,
  nudge,
  NUDGE_MS,
  seedClip,
  setBoundary,
  thumbPending,
  toggleClipPerson,
  type ClipBounds,
  type ClipEdge,
} from "../../lib/clipTimes";
import { clipRoute } from "../../lib/photoSequence";
import { ClipPosterChooser } from "./clip-poster";
import "./video-clips-styles";

type ClipDraft = ClipBounds & {
  posterMs: number;
  posterFocus: server.Focus | null;
  title: string;
  personIds: number[];
  id?: number;
  revision?: number;
};

type ClipsState = {
  photoId: number;
  linkedId: number;
  source: server.VideoClip[] | null;
  clips: server.VideoClip[];
  people: server.ClipPersonChoice[];
  selectedId: number;
  copiedId: number;
  playOnChange: boolean;
  playRequest: number;
  playheadMs: number;
  draft: ClipDraft | null;
  previewing: boolean;
  focus: "" | "editor" | "selected";
  saving: boolean;
  error: string;
  stale: boolean;
};

export const useVideoClips = vlens.declareHook(
  (): ClipsState => ({
    photoId: 0,
    linkedId: 0,
    source: null,
    clips: [],
    people: [],
    selectedId: 0,
    copiedId: 0,
    playOnChange: false,
    playRequest: 0,
    playheadMs: 0,
    draft: null,
    previewing: false,
    focus: "",
    saving: false,
    error: "",
    stale: false,
  })
);

export function syncClips(
  state: ClipsState,
  photoId: number,
  clips: server.VideoClip[],
  linkedId = 0,
  people: server.ClipPersonChoice[] = []
) {
  if (state.photoId !== photoId || state.linkedId !== linkedId) {
    Object.assign(state, {
      photoId,
      linkedId,
      selectedId: linkedId,
      copiedId: 0,
      playOnChange: false,
      playRequest: 0,
      playheadMs: 0,
      draft: null,
      previewing: false,
      focus: "",
      saving: false,
      error: "",
      stale: false,
    });
  }
  if (state.source !== clips) {
    state.source = clips;
    state.clips = clips;
    state.people = people;
  }
}

export function selectedClip(state: ClipsState): server.VideoClip | null {
  if (state.draft) return null;
  return state.clips.find(c => c.id === state.selectedId && !c.unplayable) ?? null;
}

export function playerBounds(state: ClipsState): { clip: ClipBounds | null; loop: boolean } {
  if (state.draft)
    return state.previewing ? { clip: state.draft, loop: true } : { clip: null, loop: false };
  return { clip: selectedClip(state), loop: false };
}

export function trackPlayhead(state: ClipsState, seconds: number) {
  const before = clipLastSeconds(state.playheadMs) !== null;
  state.playheadMs = seconds * 1000;
  if ((clipLastSeconds(state.playheadMs) !== null) !== before) vlens.scheduleRedraw();
}

export const canClip = (photo: server.Image, playback: server.GetVideoPlaybackResponse | null) =>
  auth.canContribute(photo.familyId) &&
  photo.status === 0 &&
  !!playback?.playbackUrl &&
  seedClip(0, photo.durationMs) !== null;

function select(state: ClipsState, clipId: number) {
  state.selectedId = clipId;
  if (clipId !== 0) state.playRequest++;
  state.playOnChange = clipId !== 0;
  vlens.scheduleRedraw();
}

async function copyLink(state: ClipsState, clip: server.VideoClip) {
  try {
    await navigator.clipboard.writeText(
      window.location.origin + clipRoute(clip.sourceImageId, clip.id)
    );
    state.copiedId = clip.id;
  } catch {
    state.copiedId = 0;
  }
  vlens.scheduleRedraw();
}

const CLIP_PICKER = "clip-people";

function openEditor(state: ClipsState, draft: ClipDraft) {
  resetPicker(CLIP_PICKER);
  state.draft = draft;
  state.selectedId = 0;
  state.playOnChange = false;
  state.previewing = false;
  state.focus = "editor";
  state.error = "";
  state.stale = false;
  vlens.scheduleRedraw();
}

function startDraft(state: ClipsState, seed: ClipBounds | null) {
  if (seed)
    openEditor(state, {
      ...seed,
      posterMs: defaultPosterMs(seed),
      posterFocus: null,
      title: "",
      personIds: [],
    });
}

function startEdit(state: ClipsState, clip: server.VideoClip, durationMs: number) {
  const bounds = (clip.unplayable && seedClip(clip.startMs, durationMs)) || clip;
  openEditor(state, {
    id: clip.id,
    revision: clip.revision,
    startMs: bounds.startMs,
    endMs: bounds.endMs,
    posterMs: keepPosterInside(bounds, clip.posterMs),
    posterFocus: clip.posterFocus ?? null,
    title: clip.title,
    personIds: (clip.people ?? []).map(p => p.id).filter(id => state.people.some(p => p.id === id)),
  });
}

function updateBounds(state: ClipsState, bounds: ClipBounds) {
  const draft = state.draft;
  if (!draft) return;
  state.draft = { ...draft, ...bounds, posterMs: keepPosterInside(bounds, draft.posterMs) };
  state.playOnChange = state.previewing;
  vlens.scheduleRedraw();
}

function movePoster(state: ClipsState, videoMs: number) {
  const draft = state.draft;
  if (!draft) return;
  state.draft = { ...draft, posterMs: choosePoster(draft, videoMs) };
  vlens.scheduleRedraw();
}

function movePosterFocus(state: ClipsState, focus: server.Focus) {
  if (!state.draft) return;
  state.draft = { ...state.draft, posterFocus: focus };
  vlens.scheduleRedraw();
}

function togglePreview(state: ClipsState) {
  state.previewing = !state.previewing;
  state.playOnChange = state.previewing;
  vlens.scheduleRedraw();
}

function focusOnce(state: ClipsState, target: ClipsState["focus"]) {
  return (el: HTMLElement | null) => {
    if (el && state.focus === target) {
      state.focus = "";
      el.focus();
    }
  };
}

function moveEdge(state: ClipsState, photo: server.Image, edge: ClipEdge, videoMs: number) {
  if (state.draft) updateBounds(state, setBoundary(state.draft, edge, videoMs, photo.durationMs));
}

function cancelDraft(state: ClipsState) {
  if (state.saving) return;
  state.draft = null;
  state.previewing = false;
  state.playOnChange = false;
  state.error = "";
  state.stale = false;
  vlens.scheduleRedraw();
}

function failed(state: ClipsState, err: string, fallback: string) {
  state.stale = err === server.ErrClipChanged;
  state.error = err || fallback;
  vlens.scheduleRedraw();
}

async function reloadClips(state: ClipsState, photo: server.Image) {
  const [resp, err] = await server.ListVideoClips({ videoId: photo.id });
  if (state.photoId !== photo.id) return;
  if (!resp) {
    failed(state, err, "The clips couldn't be reloaded.");
    return;
  }
  state.clips = resp.clips;
  state.people = resp.people ?? [];
  state.draft = null;
  state.error = "";
  state.stale = false;
  if (!resp.clips.some(c => c.id === state.selectedId)) state.selectedId = 0;
  vlens.scheduleRedraw();
}

async function deleteClip(state: ClipsState, photo: server.Image, clip: server.VideoClip) {
  if (!confirm(`Delete the clip ${clipLabel(clip)}? The video stays.`)) return;
  state.error = "";
  state.stale = false;
  const [resp, err] = await server.DeleteVideoClip({ id: clip.id, revision: clip.revision });
  if (state.photoId !== photo.id) return;
  if (!resp) {
    failed(state, err, "The clip couldn't be deleted.");
    return;
  }
  state.clips = state.clips.filter(c => c.id !== clip.id);
  if (state.selectedId === clip.id) state.selectedId = 0;
  vlens.scheduleRedraw();
}

const byStart = (a: server.VideoClip, b: server.VideoClip) => a.startMs - b.startMs || a.id - b.id;

async function saveDraft(state: ClipsState, photo: server.Image) {
  const draft = state.draft;
  if (!draft || state.saving) return;
  state.saving = true;
  state.error = "";
  state.stale = false;
  vlens.scheduleRedraw();
  const fields = {
    startMs: draft.startMs,
    endMs: draft.endMs,
    posterMs: draft.posterMs,
    posterFocus: draft.posterFocus,
    title: draft.title,
    personIds: draft.personIds,
  };
  const [resp, err] = draft.id
    ? await server.UpdateVideoClip({ id: draft.id, revision: draft.revision ?? 0, ...fields })
    : await server.CreateVideoClip({ videoId: photo.id, ...fields });
  if (state.photoId !== photo.id) return;
  state.saving = false;
  if (!resp) {
    failed(state, err, "The clip couldn't be saved.");
    return;
  }
  state.clips = [...state.clips.filter(c => c.id !== resp.clip.id), resp.clip].sort(byStart);
  state.draft = null;
  state.previewing = false;
  state.selectedId = resp.clip.id;
  state.playOnChange = false;
  state.focus = "selected";
  vlens.scheduleRedraw();
  if (thumbPending(resp.clip)) waitForThumb(state, photo.id, resp.clip.id);
}

const THUMB_POLL_MS = 2000;
const THUMB_POLLS = 15;

async function waitForThumb(state: ClipsState, photoId: number, clipId: number) {
  for (let i = 0; i < THUMB_POLLS; i++) {
    await new Promise(resolve => setTimeout(resolve, THUMB_POLL_MS));
    const current = state.clips.find(c => c.id === clipId);
    if (state.photoId !== photoId || !current || !thumbPending(current)) return;
    const [resp] = await server.ListVideoClips({ videoId: photoId });
    const fresh = resp?.clips.find(c => c.id === clipId);
    if (state.photoId !== photoId || !fresh) continue;
    const latest = state.clips.find(c => c.id === clipId);
    if (!latest || latest.revision !== fresh.revision) return;
    if (fresh.thumbUrl !== latest.thumbUrl) {
      state.clips = state.clips.map(c =>
        c.id === clipId ? { ...c, thumbUrl: fresh.thumbUrl } : c
      );
      vlens.scheduleRedraw();
    }
    if (!thumbPending(fresh)) return;
  }
}

const ReloadButton = ({ state, photo }: { state: ClipsState; photo: server.Image }) => (
  <button type="button" className="link-button" onClick={() => reloadClips(state, photo)}>
    <Icon symbol={RotateCcw} size={14} /> Reload clips
  </button>
);

const ARROW_DIRECTIONS: Record<string, 1 | -1> = {
  ArrowLeft: -1,
  ArrowDown: -1,
  ArrowRight: 1,
  ArrowUp: 1,
};

// The sliders step by the millisecond so any edge is reachable; arrow keys
// still move a tenth of a second.
function arrowStep(e: KeyboardEvent, move: (direction: 1 | -1) => void) {
  const direction = ARROW_DIRECTIONS[e.key];
  if (!direction) return;
  e.preventDefault();
  move(direction);
}

const percent = (ms: number, durationMs: number) => `${(ms / durationMs) * 100}%`;

function togglePerson(state: ClipsState, personId: number) {
  if (!state.draft) return;
  state.draft = { ...state.draft, personIds: toggleClipPerson(state.draft.personIds, personId) };
  vlens.scheduleRedraw();
}

const ClipPeopleChooser = ({ state, draft }: { state: ClipsState; draft: ClipDraft }) => {
  if (state.people.length === 0) return null;
  const option = (person: server.ClipPersonChoice) => (
    <label key={person.id} className="clip-person">
      <input
        type="checkbox"
        checked={draft.personIds.includes(person.id)}
        onChange={() => togglePerson(state, person.id)}
      />
      {person.name}
    </label>
  );
  const options = (people: server.ClipPersonChoice[]) => (
    <div className="clip-people-options">{people.map(option)}</div>
  );
  const group = (heading: string, people: server.ClipPersonChoice[]) =>
    people.length > 0 && (
      <div className="clip-people-group" role="group" aria-label={heading}>
        <span className="clip-people-heading">{heading}</span>
        {options(people)}
      </div>
    );
  const firstList = (people: server.ClipPersonChoice[]) => {
    const cast = people.filter(p => p.inCast);
    const rest = people.filter(p => !p.inCast);
    return cast.length > 0 ? (
      <>
        {group("Cast", cast)}
        {group("Rest of the family", rest)}
      </>
    ) : (
      options(rest)
    );
  };
  return (
    <fieldset className="clip-people">
      <legend>People in this clip</legend>
      <FamilyPicker
        pickerKey={CLIP_PICKER}
        people={state.people.map(p => ({ ...p, extended: p.extended && !p.inCast }))}
        selected={draft.personIds}
        list={(people, place) => (place === "first" ? firstList(people) : options(people))}
      />
    </fieldset>
  );
};

const ClipEditor = ({
  state,
  photo,
  draft,
  playback,
}: {
  state: ClipsState;
  photo: server.Image;
  draft: ClipDraft;
  playback: server.GetVideoPlaybackResponse | null;
}) => {
  const durationMs = photo.durationMs;
  const heading = draft.id ? "Edit clip" : "New clip";
  const edgeMs = (edge: ClipEdge, bounds: ClipBounds = draft) =>
    edge === "start" ? bounds.startMs : bounds.endMs;
  const edgeInput = (edge: ClipEdge, label: string) => (
    <input
      type="range"
      aria-label={label}
      aria-valuetext={clipTime(edgeMs(edge))}
      min={0}
      max={durationMs / 1000}
      step={0.001}
      value={edgeMs(edge) / 1000}
      ref={edge === "start" ? focusOnce(state, "editor") : undefined}
      onKeyDown={e =>
        arrowStep(e, direction => {
          if (state.draft) updateBounds(state, nudge(state.draft, edge, direction, durationMs));
        })
      }
      onInput={e => {
        const input = e.currentTarget;
        moveEdge(state, photo, edge, Number(input.value) * 1000);
        if (state.draft) input.value = String(edgeMs(edge, state.draft) / 1000);
      }}
    />
  );
  const name = (edge: ClipEdge) => (edge === "start" ? "Start" : "End");
  const nudgeButton = (edge: ClipEdge, direction: 1 | -1) => {
    const moved = nudge(draft, edge, direction, durationMs);
    const unchanged = moved.startMs === draft.startMs && moved.endMs === draft.endMs;
    return (
      <button
        type="button"
        className="btn btn-outline btn-small"
        aria-label={`${name(edge)} 0.1 seconds ${direction < 0 ? "earlier" : "later"}`}
        disabled={unchanged}
        onClick={() =>
          state.draft && updateBounds(state, nudge(state.draft, edge, direction, durationMs))
        }
      >
        {direction < 0 ? "−0.1 s" : "+0.1 s"}
      </button>
    );
  };
  const edgeControls = (edge: ClipEdge) => (
    <div className="clip-edge" role="group" aria-label={name(edge)}>
      <span className="clip-edge-name">{name(edge)}</span>
      {nudgeButton(edge, -1)}
      <span className="clip-edge-time">{clipTime(edgeMs(edge))}</span>
      {nudgeButton(edge, 1)}
      <button
        type="button"
        className="btn btn-outline btn-small"
        onClick={() => moveEdge(state, photo, edge, state.playheadMs)}
      >
        Set {edge} at playhead
      </button>
    </div>
  );
  return (
    <section className="clip-editor" aria-label={heading}>
      <h3>{heading}</h3>
      <div className="clip-timeline">
        <div
          className="clip-timeline-selection"
          style={{
            left: percent(draft.startMs, durationMs),
            width: percent(clipLengthMs(draft), durationMs),
          }}
        />
        {edgeInput("start", "Clip start")}
        {edgeInput("end", "Clip end")}
      </div>
      <div className="clip-readouts" aria-live="polite">
        <span>Start {clipTime(draft.startMs)}</span>
        <span>End {clipTime(draft.endMs)}</span>
        <span>Length {clipTime(clipLengthMs(draft))}</span>
      </div>
      {edgeControls("start")}
      {edgeControls("end")}
      <div className="clip-editor-row">
        <button
          type="button"
          className="btn btn-outline btn-small"
          aria-pressed={state.previewing}
          onClick={() => togglePreview(state)}
        >
          <Icon symbol={Repeat} /> Loop preview
        </button>
      </div>
      <div className="clip-poster">
        <label className="clip-poster-field">
          Poster frame
          <input
            type="range"
            min={draft.startMs / 1000}
            max={(draft.endMs - 1) / 1000}
            step={0.001}
            value={draft.posterMs / 1000}
            onKeyDown={e =>
              arrowStep(e, direction => {
                if (state.draft) movePoster(state, state.draft.posterMs + direction * NUDGE_MS);
              })
            }
            onInput={e => movePoster(state, Number(e.currentTarget.value) * 1000)}
          />
        </label>
        <span>Poster {clipTime(draft.posterMs)}</span>
        <button
          type="button"
          className="btn btn-outline btn-small"
          onClick={() => movePoster(state, state.playheadMs)}
        >
          Set poster at playhead
        </button>
      </div>
      <ClipPosterChooser
        video={photo}
        playback={playback}
        startMs={draft.startMs}
        endMs={draft.endMs}
        posterMs={draft.posterMs}
        focus={draft.posterFocus}
        onPoster={ms => movePoster(state, ms)}
        onFocus={focus => movePosterFocus(state, focus)}
      />
      <ClipPeopleChooser state={state} draft={draft} />
      <label className="clip-title-field">
        Title
        <input
          type="text"
          maxLength={120}
          placeholder="Optional"
          value={draft.title}
          onInput={e => {
            if (state.draft) state.draft.title = e.currentTarget.value;
          }}
        />
      </label>
      {state.error && (
        <p className="clip-editor-error" role="alert">
          {state.error}{" "}
          {state.stale ? (
            <ReloadButton state={state} photo={photo} />
          ) : (
            <button
              type="button"
              className="link-button"
              disabled={state.saving}
              onClick={() => saveDraft(state, photo)}
            >
              <Icon symbol={RotateCcw} size={14} /> Try again
            </button>
          )}
        </p>
      )}
      <div className="clip-editor-row">
        <button
          type="button"
          className="btn btn-primary"
          disabled={state.saving}
          onClick={() => saveDraft(state, photo)}
        >
          {state.saving ? "Saving…" : "Save clip"}
        </button>
        <button
          type="button"
          className="btn btn-outline"
          disabled={state.saving}
          onClick={() => cancelDraft(state)}
        >
          Cancel
        </button>
      </div>
    </section>
  );
};

export const VideoClips = ({
  state,
  photo,
  playback,
}: {
  state: ClipsState;
  photo: server.Image;
  playback: server.GetVideoPlaybackResponse | null;
}) => {
  if (state.draft)
    return <ClipEditor state={state} photo={photo} draft={state.draft} playback={playback} />;
  const creatable = canClip(photo, playback);
  const selected = selectedClip(state);
  const lastSeconds = clipLastSeconds(Math.min(state.playheadMs, photo.durationMs));
  const editable = auth.canContribute(photo.familyId);
  if (state.clips.length === 0 && !creatable) return null;
  return (
    <section className="video-clips">
      <div className="video-clips-actions">
        {selected && (
          <button className="btn btn-outline btn-small" onClick={() => select(state, 0)}>
            Watch full video
          </button>
        )}
        {creatable && (
          <button
            className="btn btn-outline btn-small"
            onClick={() => startDraft(state, seedClip(state.playheadMs, photo.durationMs))}
          >
            <Icon symbol={Scissors} /> Create clip
          </button>
        )}
        {creatable && (
          <button
            className="btn btn-outline btn-small"
            disabled={lastSeconds === null}
            onClick={() => startDraft(state, lastSeconds)}
          >
            <Icon symbol={Rewind} /> Clip last 10 seconds
          </button>
        )}
      </div>
      {state.error && (
        <p className="clip-editor-error" role="alert">
          {state.error} {state.stale && <ReloadButton state={state} photo={photo} />}
        </p>
      )}
      {state.clips.length > 0 && (
        <ul className="video-clip-list" aria-label="Clips">
          {state.clips.map(clip => (
            <li key={clip.id}>
              <button
                className="video-clip-item"
                aria-pressed={clip.id === state.selectedId && !clip.unplayable}
                disabled={clip.unplayable}
                ref={clip.id === state.selectedId ? focusOnce(state, "selected") : undefined}
                onClick={() => select(state, clip.id)}
              >
                <span className="video-clip-thumb" aria-hidden="true">
                  {clip.thumbUrl ? (
                    <img src={clip.thumbUrl} alt="" loading="lazy" />
                  ) : (
                    <Icon symbol={Film} />
                  )}
                </span>
                <span className="video-clip-label">{clipLabel(clip)}</span>
                <span className="video-clip-length">
                  {clip.unplayable ? "Unplayable" : formatDuration(clipLengthMs(clip))}
                </span>
              </button>
              <button
                type="button"
                className="video-clip-copy"
                aria-label={`Copy link to ${clipLabel(clip)}`}
                title="Copy link"
                onClick={() => copyLink(state, clip)}
              >
                <Icon symbol={Link} size={16} />
              </button>
              <div className="video-clip-meta">
                {clipPeopleText(clip) && (
                  <span className="video-clip-people">
                    <Icon symbol={Users} size={14} /> {clipPeopleText(clip)}
                  </span>
                )}
                {clip.createdByName && <span>Added by {clip.createdByName}</span>}
                {editable && (
                  <span className="video-clip-manage">
                    <button
                      type="button"
                      className="link-button"
                      aria-label="Edit clip"
                      onClick={() => startEdit(state, clip, photo.durationMs)}
                    >
                      <Icon symbol={Pencil} size={14} /> Edit
                    </button>
                    <button
                      type="button"
                      className="link-button"
                      aria-label="Delete clip"
                      onClick={() => deleteClip(state, photo, clip)}
                    >
                      <Icon symbol={Trash2} size={14} /> Delete
                    </button>
                  </span>
                )}
              </div>
              {state.copiedId === clip.id && (
                <span className="video-clip-copied" role="status">
                  Link copied
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
};

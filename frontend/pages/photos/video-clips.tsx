import * as preact from "preact";
import * as vlens from "vlens";
import { Film, Pencil, RotateCcw, Scissors, Trash2 } from "lucide-preact";
import * as server from "../../server";
import * as auth from "../../lib/authCache";
import { Icon } from "../../components/Icon";
import { formatDuration } from "../../lib/videoFiles";
import {
  clipLabel,
  clipLengthMs,
  defaultPosterMs,
  keepPosterInside,
  seedClip,
  setBoundary,
  type ClipBounds,
  type ClipEdge,
} from "../../lib/clipTimes";
import "./video-clips-styles";

type ClipDraft = ClipBounds & { posterMs: number; title: string; id?: number; revision?: number };

type ClipsState = {
  photoId: number;
  source: server.VideoClip[] | null;
  clips: server.VideoClip[];
  selectedId: number;
  playOnChange: boolean;
  playheadMs: number;
  draft: ClipDraft | null;
  saving: boolean;
  error: string;
  stale: boolean;
};

export const useVideoClips = vlens.declareHook(
  (): ClipsState => ({
    photoId: 0,
    source: null,
    clips: [],
    selectedId: 0,
    playOnChange: false,
    playheadMs: 0,
    draft: null,
    saving: false,
    error: "",
    stale: false,
  })
);

export function syncClips(state: ClipsState, photoId: number, clips: server.VideoClip[]) {
  if (state.photoId !== photoId) {
    Object.assign(state, {
      photoId,
      selectedId: 0,
      playOnChange: false,
      playheadMs: 0,
      draft: null,
      saving: false,
      error: "",
      stale: false,
    });
  }
  if (state.source !== clips) {
    state.source = clips;
    state.clips = clips;
  }
}

export function selectedClip(state: ClipsState): server.VideoClip | null {
  if (state.draft) return null;
  return state.clips.find(c => c.id === state.selectedId) ?? null;
}

export const canClip = (photo: server.Image, playback: server.GetVideoPlaybackResponse | null) =>
  auth.canContribute(photo.familyId) &&
  photo.status === 0 &&
  !!playback?.playbackUrl &&
  seedClip(0, photo.durationMs) !== null;

function select(state: ClipsState, clipId: number) {
  state.selectedId = clipId;
  state.playOnChange = clipId !== 0;
  vlens.scheduleRedraw();
}

function startDraft(state: ClipsState, photo: server.Image) {
  const seed = seedClip(state.playheadMs, photo.durationMs);
  if (!seed) return;
  state.draft = { ...seed, posterMs: defaultPosterMs(seed), title: "" };
  state.selectedId = 0;
  state.playOnChange = false;
  state.error = "";
  vlens.scheduleRedraw();
}

function moveEdge(state: ClipsState, photo: server.Image, edge: ClipEdge, videoMs: number) {
  const draft = state.draft;
  if (!draft) return;
  const bounds = setBoundary(draft, edge, videoMs, photo.durationMs);
  state.draft = { ...draft, ...bounds, posterMs: keepPosterInside(bounds, draft.posterMs) };
  vlens.scheduleRedraw();
}

function startEdit(state: ClipsState, clip: server.VideoClip) {
  state.draft = {
    id: clip.id,
    revision: clip.revision,
    startMs: clip.startMs,
    endMs: clip.endMs,
    posterMs: clip.posterMs,
    title: clip.title,
  };
  state.selectedId = 0;
  state.playOnChange = false;
  state.error = "";
  state.stale = false;
  vlens.scheduleRedraw();
}

function cancelDraft(state: ClipsState) {
  state.draft = null;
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
    title: draft.title,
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
  state.selectedId = resp.clip.id;
  state.playOnChange = false;
  vlens.scheduleRedraw();
}

const ReloadButton = ({ state, photo }: { state: ClipsState; photo: server.Image }) => (
  <button type="button" className="link-button" onClick={() => reloadClips(state, photo)}>
    <Icon symbol={RotateCcw} size={14} /> Reload clips
  </button>
);

const percent = (ms: number, durationMs: number) => `${(ms / durationMs) * 100}%`;

const ClipEditor = ({
  state,
  photo,
  draft,
}: {
  state: ClipsState;
  photo: server.Image;
  draft: ClipDraft;
}) => {
  const durationMs = photo.durationMs;
  const heading = draft.id ? "Edit clip" : "New clip";
  const edgeInput = (edge: ClipEdge, label: string, ms: number) => (
    <input
      type="range"
      aria-label={label}
      min={0}
      max={durationMs / 1000}
      step={0.1}
      value={ms / 1000}
      onInput={e => moveEdge(state, photo, edge, Number(e.currentTarget.value) * 1000)}
    />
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
        {edgeInput("start", "Clip start", draft.startMs)}
        {edgeInput("end", "Clip end", draft.endMs)}
      </div>
      <div className="clip-readouts">
        <span>Start {formatDuration(draft.startMs)}</span>
        <span>End {formatDuration(draft.endMs)}</span>
        <span>Length {formatDuration(clipLengthMs(draft))}</span>
      </div>
      <div className="clip-editor-row">
        <button
          type="button"
          className="btn btn-outline btn-small"
          onClick={() => moveEdge(state, photo, "start", state.playheadMs)}
        >
          Set start at playhead
        </button>
        <button
          type="button"
          className="btn btn-outline btn-small"
          onClick={() => moveEdge(state, photo, "end", state.playheadMs)}
        >
          Set end at playhead
        </button>
      </div>
      <label className="clip-title-field">
        Title
        <input
          type="text"
          maxLength={120}
          placeholder="Optional"
          value={draft.title}
          onInput={e => (draft.title = e.currentTarget.value)}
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
        <button type="button" className="btn btn-outline" onClick={() => cancelDraft(state)}>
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
  if (state.draft) return <ClipEditor state={state} photo={photo} draft={state.draft} />;
  const creatable = canClip(photo, playback);
  const selected = selectedClip(state);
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
          <button className="btn btn-outline btn-small" onClick={() => startDraft(state, photo)}>
            <Icon symbol={Scissors} /> Create clip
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
                aria-pressed={clip.id === state.selectedId}
                onClick={() => select(state, clip.id)}
              >
                <span className="video-clip-thumb" aria-hidden="true">
                  <Icon symbol={Film} />
                </span>
                <span className="video-clip-label">{clipLabel(clip)}</span>
                <span className="video-clip-length">{formatDuration(clipLengthMs(clip))}</span>
              </button>
              <div className="video-clip-meta">
                {clip.createdByName && <span>Added by {clip.createdByName}</span>}
                {editable && (
                  <span className="video-clip-manage">
                    <button
                      type="button"
                      className="link-button"
                      aria-label="Edit clip"
                      onClick={() => startEdit(state, clip)}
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
            </li>
          ))}
        </ul>
      )}
    </section>
  );
};

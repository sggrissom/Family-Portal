import * as preact from "preact";
import * as vlens from "vlens";
import { Film, RotateCcw, Scissors } from "lucide-preact";
import * as server from "../../server";
import * as auth from "../../lib/authCache";
import { Icon } from "../../components/Icon";
import { formatDuration } from "../../lib/videoFiles";
import {
  choosePoster,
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

type ClipDraft = ClipBounds & { posterMs: number; title: string };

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

function movePoster(state: ClipsState, videoMs: number) {
  const draft = state.draft;
  if (!draft) return;
  state.draft = { ...draft, posterMs: choosePoster(draft, videoMs) };
  vlens.scheduleRedraw();
}

function cancelDraft(state: ClipsState) {
  state.draft = null;
  state.error = "";
  vlens.scheduleRedraw();
}

const byStart = (a: server.VideoClip, b: server.VideoClip) => a.startMs - b.startMs || a.id - b.id;

async function saveDraft(state: ClipsState, photo: server.Image) {
  const draft = state.draft;
  if (!draft || state.saving) return;
  state.saving = true;
  state.error = "";
  vlens.scheduleRedraw();
  const [resp, err] = await server.CreateVideoClip({
    videoId: photo.id,
    startMs: draft.startMs,
    endMs: draft.endMs,
    posterMs: draft.posterMs,
    title: draft.title,
  });
  if (state.photoId !== photo.id) return;
  state.saving = false;
  if (!resp) {
    state.error = err || "The clip couldn't be saved.";
    vlens.scheduleRedraw();
    return;
  }
  state.clips = [...state.clips, resp.clip].sort(byStart);
  state.draft = null;
  state.selectedId = resp.clip.id;
  state.playOnChange = false;
  vlens.scheduleRedraw();
}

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
    <section className="clip-editor" aria-label="New clip">
      <h3>New clip</h3>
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
      <div className="clip-poster">
        <label className="clip-poster-field">
          Poster frame
          <input
            type="range"
            min={draft.startMs / 1000}
            max={(draft.endMs - 1) / 1000}
            step={0.1}
            value={draft.posterMs / 1000}
            onInput={e => movePoster(state, Number(e.currentTarget.value) * 1000)}
          />
        </label>
        <span>Poster {formatDuration(draft.posterMs)}</span>
        <button
          type="button"
          className="btn btn-outline btn-small"
          onClick={() => movePoster(state, state.playheadMs)}
        >
          Set poster at playhead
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
          <button
            type="button"
            className="link-button"
            disabled={state.saving}
            onClick={() => saveDraft(state, photo)}
          >
            <Icon symbol={RotateCcw} size={14} /> Try again
          </button>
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
                  {clip.thumbUrl ? (
                    <img src={clip.thumbUrl} alt="" loading="lazy" />
                  ) : (
                    <Icon symbol={Film} />
                  )}
                </span>
                <span className="video-clip-label">{clipLabel(clip)}</span>
                <span className="video-clip-length">{formatDuration(clipLengthMs(clip))}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
};

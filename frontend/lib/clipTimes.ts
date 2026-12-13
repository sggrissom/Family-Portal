import { formatDuration } from "./videoFiles";

export const CLIP_SEED_MS = 10_000;
export const MIN_CLIP_MS = 500;
export const NUDGE_MS = 100;

export type ClipBounds = { startMs: number; endMs: number };

const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);

export function seedClip(playheadMs: number, durationMs: number): ClipBounds | null {
  if (durationMs < MIN_CLIP_MS) return null;
  const start = clamp(Math.round(playheadMs), 0, durationMs);
  if (durationMs - start < MIN_CLIP_MS) {
    return { startMs: Math.max(0, durationMs - CLIP_SEED_MS), endMs: durationMs };
  }
  return { startMs: start, endMs: Math.min(start + CLIP_SEED_MS, durationMs) };
}

export const clipLengthMs = (clip: ClipBounds) => clip.endMs - clip.startMs;

export const toVideoMs = (clip: ClipBounds, clipMs: number) =>
  clamp(clip.startMs + clipMs, clip.startMs, clip.endMs);

export const toClipMs = (clip: ClipBounds, videoMs: number) =>
  clamp(videoMs - clip.startMs, 0, clipLengthMs(clip));

export const clipLabel = (clip: ClipBounds & { title: string }) =>
  clip.title.trim() || `${formatDuration(clip.startMs)}–${formatDuration(clip.endMs)}`;

export function clipTime(ms: number): string {
  const tenths = Math.round(ms / 100);
  const seconds = Math.floor(tenths / 10);
  const pad = (n: number) => String(n).padStart(2, "0");
  const h = Math.floor(seconds / 3600);
  const m = Math.floor(seconds / 60) % 60;
  const rest = `${pad(seconds % 60)}.${tenths % 10}`;
  return h > 0 ? `${h}:${pad(m)}:${rest}` : `${m}:${rest}`;
}

export const defaultPosterMs = (clip: ClipBounds) =>
  clip.startMs + Math.floor(clipLengthMs(clip) / 2);

export const keepPosterInside = (clip: ClipBounds, posterMs: number) =>
  posterMs >= clip.startMs && posterMs < clip.endMs ? posterMs : defaultPosterMs(clip);

export const POSTER_FRAMES = 8;

/** Evenly spaced frames across the clip to choose a poster from. */
export function posterFrames(clip: ClipBounds, count = POSTER_FRAMES): number[] {
  const length = clipLengthMs(clip);
  return Array.from({ length: count }, (_, i) =>
    Math.min(clip.endMs - 1, Math.round(clip.startMs + ((i + 0.5) * length) / count))
  );
}

export const choosePoster = (clip: ClipBounds, videoMs: number) =>
  clamp(Math.round(videoMs), clip.startMs, clip.endMs - 1);

export type ClipEdge = "start" | "end";

export function setBoundary(
  clip: ClipBounds,
  edge: ClipEdge,
  videoMs: number,
  durationMs: number
): ClipBounds {
  const ms = Math.round(videoMs);
  return edge === "start"
    ? { startMs: clamp(ms, 0, clip.endMs - MIN_CLIP_MS), endMs: clip.endMs }
    : { startMs: clip.startMs, endMs: clamp(ms, clip.startMs + MIN_CLIP_MS, durationMs) };
}

export function nudge(
  clip: ClipBounds,
  edge: ClipEdge,
  direction: 1 | -1,
  durationMs: number
): ClipBounds {
  const current = edge === "start" ? clip.startMs : clip.endMs;
  return setBoundary(clip, edge, current + direction * NUDGE_MS, durationMs);
}

export const clipCountText = (count: number) => (count === 1 ? "1 clip" : `${count} clips`);

export function videoDeleteWarning(title: string, clipCount: number) {
  const clips = clipCount > 0 ? ` Its ${clipCountText(clipCount)} will be deleted too.` : "";
  return `Are you sure you want to delete "${title}"?${clips} This action cannot be undone.`;
}

export const thumbPending = (clip: { thumbUrl: string; posterMs: number; unplayable: boolean }) =>
  !clip.unplayable && !clip.thumbUrl.endsWith(`/${clip.posterMs}`);

export function clipLastSeconds(playheadMs: number): ClipBounds | null {
  const end = Math.round(playheadMs);
  if (end < MIN_CLIP_MS) return null;
  return { startMs: Math.max(0, end - CLIP_SEED_MS), endMs: end };
}

export const clipPeopleText = (clip: { people: { id: number; name: string }[] | null }) =>
  (clip.people ?? []).map(p => p.name).join(", ");

export const toggleClipPerson = (personIds: number[], personId: number) =>
  personIds.includes(personId) ? personIds.filter(id => id !== personId) : [...personIds, personId];

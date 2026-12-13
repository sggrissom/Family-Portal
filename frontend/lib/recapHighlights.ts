import type * as server from "../server";

type Framed = { width?: number; height?: number; focus?: server.Focus | null };

export const isPortrait = (item: Framed) =>
  !!item.width && !!item.height && item.height > item.width;

/** Where to anchor a cropped image: the sender's focus, else high on portrait shots where faces usually are. */
export function focusPosition(item: Framed): string {
  const pct = (n: number) => `${Math.round(Math.min(Math.max(n, 0), 1) * 1000) / 10}%`;
  if (item.focus) return `${pct(item.focus.x)} ${pct(item.focus.y)}`;
  return isPortrait(item) ? "50% 30%" : "50% 45%";
}

export const isReady = (highlight: server.RecapHighlight) => highlight.status === "ready";

export type HighlightSets = Pick<server.PublishedRecap, "highlights" | "peopleHighlights">;

const peopleSets = (recap: HighlightSets) =>
  (recap.peopleHighlights ?? []).filter(set => (set.highlights ?? []).length > 0);

/** The people whose highlights the link carries. */
export const highlightPeople = (recap: HighlightSets) => peopleSets(recap).map(set => set.name);

/** The chosen person's highlights, else the show's, else the first person's when the link has none of the show's. */
export function selectedHighlights(
  recap: HighlightSets,
  person: string
): { person: string; highlights: server.RecapHighlight[] } {
  const people = peopleSets(recap);
  const chosen = people.find(set => set.name === person);
  if (chosen) return { person, highlights: chosen.highlights };
  const show = recap.highlights ?? [];
  if (show.length > 0 || people.length === 0) return { person: "", highlights: show };
  return { person: people[0].name, highlights: people[0].highlights };
}

/** The poster that fronts the player: the first clip ready to play. */
export function firstPlayable(shown: server.RecapHighlight[]): server.RecapHighlight | undefined {
  return shown.find(isReady) ?? shown[0];
}

export const totalMs = (highlights: server.RecapHighlight[]) =>
  highlights.reduce((sum, h) => sum + Math.max(0, h.durationMs || 0), 0);

export function runningTime(ms: number): string {
  const seconds = Math.round(ms / 1000);
  if (seconds < 60) return `${seconds} sec`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min`;
  const rest = minutes % 60;
  return rest ? `${Math.floor(minutes / 60)} hr ${rest} min` : `${minutes / 60} hr`;
}

/** Tiles share one shape so the grid stays even: tall when most clips are portrait. */
export function tileShape(highlights: Framed[]): "portrait" | "landscape" {
  const portrait = highlights.filter(isPortrait).length;
  return portrait * 2 >= highlights.length && portrait > 0 ? "portrait" : "landscape";
}

/** The next position at or after `from` (or before it, going back) that can play, or -1. */
export function stepPlayable(
  queue: server.RecapHighlight[],
  from: number,
  direction: 1 | -1,
  skip: (highlight: server.RecapHighlight) => boolean = () => false
): number {
  for (let i = from; i >= 0 && i < queue.length; i += direction) {
    if (isReady(queue[i]) && !skip(queue[i])) return i;
  }
  return -1;
}

/** A stable, token-free storage key, so the share token never sits in the recipient's storage. */
export function watchedKey(token: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < token.length; i++) {
    hash ^= token.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return `recap-watched:${hash.toString(36)}`;
}

type Store = Pick<Storage, "getItem" | "setItem">;

export function readWatched(store: Store | null, token: string): Set<number> {
  try {
    const parsed = JSON.parse(store?.getItem(watchedKey(token)) ?? "[]");
    return new Set(Array.isArray(parsed) ? parsed.filter(n => Number.isInteger(n)) : []);
  } catch {
    return new Set();
  }
}

export function saveWatched(store: Store | null, token: string, watched: Set<number>) {
  try {
    store?.setItem(watchedKey(token), JSON.stringify([...watched]));
  } catch {}
}

export type Swipe = "next" | "previous" | "close" | null;

export function swipeOf(dx: number, dy: number): Swipe {
  if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) return dx < 0 ? "next" : "previous";
  if (dy > 90 && dy > Math.abs(dx) * 1.5) return "close";
  return null;
}

/** Segments stop being readable past this many clips; the bar then shows overall progress. */
export const MAX_SEGMENTS = 40;

export type CropWindow = { left: number; top: number; width: number; height: number };

/** The part of a picture (as fractions of it) that a `frame`-shaped crop keeps, anchored like CSS object-position. */
export function cropWindow(source: number, frame: number, focus: server.Focus): CropWindow {
  if (!(source > 0) || !(frame > 0)) return { left: 0, top: 0, width: 1, height: 1 };
  if (source > frame) {
    const width = frame / source;
    return { left: (1 - width) * focus.x, top: 0, width, height: 1 };
  }
  const height = source / frame;
  return { left: 0, top: (1 - height) * focus.y, width: 1, height };
}

/** The frame a picture is cropped to: tall on the cover and in tiles when it's portrait. */
export const coverFrame = (item: Framed) => (isPortrait(item) ? 4 / 5 : 16 / 10);
export const tileFrame = (item: Framed) => (isPortrait(item) ? 3 / 4 : 16 / 9);

/** The focus a picture starts with when nobody has chosen one, matching focusPosition. */
export const defaultFocus = (item: Framed): server.Focus =>
  item.focus ?? (isPortrait(item) ? { x: 0.5, y: 0.3 } : { x: 0.5, y: 0.45 });

import type * as server from "../server";

export function showOffer(resp: server.EventHighlightsResponse): server.VideoClip[] {
  const held = new Set((resp.people ?? []).flatMap(set => (set.clips ?? []).map(c => c.id)));
  return (resp.clips ?? []).filter(c => held.has(c.id));
}

export function addableClips(
  set: server.EventHighlightSet,
  clips: server.VideoClip[]
): server.VideoClip[] {
  const held = new Set((set.clips ?? []).map(c => c.id));
  const free = clips.filter(c => !held.has(c.id));
  if (set.personId === 0) return free;
  const names = (c: server.VideoClip) => (c.personIds ?? []).includes(set.personId);
  return [...free.filter(names), ...free.filter(c => !names(c))];
}

export function moveClip(ids: number[], index: number, by: -1 | 1): number[] {
  const to = index + by;
  if (index < 0 || to < 0 || to >= ids.length) return ids;
  const next = [...ids];
  [next[index], next[to]] = [next[to], next[index]];
  return next;
}

export function shownSets(
  resp: server.EventHighlightsResponse,
  editable: boolean
): server.EventHighlightSet[] {
  const sets = [resp.show, ...(resp.people ?? [])];
  const filled = sets.filter(set => (set.clips ?? []).length > 0);
  return editable && (resp.clips ?? []).length > 0 ? sets : filled;
}

export const setName = (set: server.EventHighlightSet, eventWord: string) =>
  set.personId === 0 ? `the ${eventWord.toLowerCase()}'s highlights` : `${set.name}'s highlights`;

export const setTitle = (set: server.EventHighlightSet, eventWord: string) => {
  const name = setName(set, eventWord);
  return name.charAt(0).toUpperCase() + name.slice(1);
};

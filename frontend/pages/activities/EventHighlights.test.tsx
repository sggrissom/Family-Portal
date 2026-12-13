import { beforeEach, describe, expect, it, vi } from "vitest";
import type * as server from "../../server";

vi.mock("lucide-preact", () => ({
  ArrowDown: () => null,
  ArrowUp: () => null,
  Play: () => null,
  Plus: () => null,
  RotateCcw: () => null,
  SkipBack: () => null,
  SkipForward: () => null,
  X: () => null,
}));
vi.mock("../../components/Icon", () => ({ Icon: () => null }));
vi.mock("vlens/css", () => ({ block: () => {} }));
vi.mock("vlens", () => ({
  cachePartial:
    (fn: (...args: any[]) => any, ...args: any[]) =>
    (...rest: any[]) =>
      fn(...args, ...rest),
  scheduleRedraw: () => {},
}));
vi.mock("../../components/VideoPlayer", () => ({
  VideoPlayer: (props: unknown) => ({ type: "player", props }),
}));
const api = vi.hoisted(() => ({
  get: vi.fn(),
  set: vi.fn(),
  photo: vi.fn(),
  playback: vi.fn(),
}));
vi.mock("../../server", () => ({
  ErrHighlightsChanged: "changed",
  GetEventHighlights: (req: unknown) => api.get(req),
  SetHighlights: (req: unknown) => api.set(req),
  GetPhoto: (req: unknown) => api.photo(req),
  GetVideoPlayback: (req: unknown) => api.playback(req),
}));
import {
  EventHighlights,
  loadEventHighlights,
  newEventHighlights,
  showEventHighlights,
} from "./EventHighlights";

function nodes(node: any): any[] {
  if (Array.isArray(node)) return node.flatMap(nodes);
  if (!node || typeof node !== "object") return [];
  if (typeof node.type === "function") return nodes(node.type(node.props));
  return [node, ...nodes(node.props?.children)];
}
function content(node: any): string {
  if (Array.isArray(node)) return node.map(content).join("");
  if (node == null || typeof node === "boolean") return "";
  return typeof node === "object" ? content(node.props?.children) : String(node);
}

const clip = (id: number, title: string, video = 10, personIds: number[] = []) =>
  ({
    id,
    sourceImageId: video,
    startMs: id * 10_000,
    endMs: id * 10_000 + 4000,
    title,
    personIds,
    people: [],
    thumbUrl: "",
  }) as unknown as server.VideoClip;

const song = clip(1, "Song", 10, [2, 3]);
const solo = clip(2, "Solo", 10, [2]);
const duet = clip(3, "Duet", 11, [3]);

const set = (personId: number, name: string, clips: server.VideoClip[], revision = 0) => ({
  personId,
  name,
  revision,
  clips,
});

function highlights(
  show: server.EventHighlightSet,
  people: server.EventHighlightSet[]
): server.EventHighlightsResponse {
  return { eventId: 9, show, people, clips: [song, solo, duet] };
}

const labels = {
  entry: "Routine",
  entryPlural: "Routines",
  event: "Competition",
  eventPlural: "Competitions",
  appearance: "Performance",
  appearancePlural: "Performances",
  roster: "Dancers",
  entryTraits: true,
};

const settle = () => new Promise(resolve => setTimeout(resolve, 0));

async function open(resp: server.EventHighlightsResponse) {
  api.get.mockResolvedValue([resp, ""]);
  const state = newEventHighlights();
  await loadEventHighlights(state, 9);
  return state;
}

const render = (state: ReturnType<typeof newEventHighlights>, editable: boolean) =>
  nodes(EventHighlights({ state, labels, editable }));
const label = (n: any) => n.props?.["aria-label"] ?? content(n).trim();
const buttons = (state: ReturnType<typeof newEventHighlights>, editable: boolean) =>
  render(state, editable)
    .filter(n => n.type === "button")
    .map(label);
const press = (state: ReturnType<typeof newEventHighlights>, editable: boolean, name: string) => {
  const button = render(state, editable).find(n => n.type === "button" && label(n) === name);
  if (!button) throw new Error(`no button "${name}" in ${buttons(state, editable).join(" | ")}`);
  return button.props.onClick();
};
const text = (state: ReturnType<typeof newEventHighlights>, editable: boolean) =>
  render(state, editable)
    .filter(n => typeof n.props?.children === "string")
    .map(n => n.props.children)
    .join(" | ");

beforeEach(() => {
  vi.clearAllMocks();
  api.photo.mockImplementation(({ id }: { id: number }) =>
    Promise.resolve([{ image: { id, status: 2 } }, ""])
  );
  api.playback.mockImplementation(({ id }: { id: number }) =>
    Promise.resolve([{ playbackUrl: `/v/${id}` }, ""])
  );
});

describe("event highlights for view-only members", () => {
  it("has no section when there are no highlights", async () => {
    const state = await open(highlights(set(0, "", []), [set(2, "Ava", [])]));
    expect(render(state, false)).toEqual([]);
  });

  it("lists only sets with clips and offers no editing", async () => {
    const state = await open(
      highlights(set(0, "", []), [set(2, "Ava", [solo], 1), set(3, "Bo", [])])
    );
    expect(text(state, false)).toContain("Ava's highlights");
    expect(text(state, false)).not.toContain("Bo's highlights");
    expect(buttons(state, false)).toEqual(["Watch Ava's highlights"]);
  });
});

describe("opening the page", () => {
  it("starts from the page's highlights and forgets another event's player and draft", async () => {
    const state = await open(highlights(set(0, "", [song], 1), []));
    await press(state, true, "Edit the competition's highlights");
    showEventHighlights(state, 9, highlights(set(0, "", [song], 1), []));
    expect(state.editing).toBe(0);
    showEventHighlights(state, 12, { ...highlights(set(0, "", [duet], 3), []), eventId: 12 });
    expect(state.editing).toBe(null);
    expect(state.data!.show.clips).toEqual([duet]);
  });

  it("offers a retry to editors when the highlights couldn't be loaded", async () => {
    const state = newEventHighlights();
    showEventHighlights(state, 9, null);
    expect(render(state, false)).toEqual([]);
    api.get.mockResolvedValue([highlights(set(0, "", [song], 1), []), ""]);
    await press(state, true, "Reload highlights");
    expect(state.data!.show.clips).toEqual([song]);
  });
});

describe("watching highlights", () => {
  it("plays a set's clips in its order, moving on when each clip ends", async () => {
    const state = await open(highlights(set(0, "", [duet, song], 2), []));
    await press(state, false, "Watch the competition's highlights");
    await settle();
    let player = render(state, false).find(n => n.type === "player")!;
    expect(player.props.photo.id).toBe(11);
    expect(player.props.playback.playbackUrl).toBe("/v/11");
    expect([player.props.startAt, player.props.endAt]).toEqual([30, 34]);
    expect(player.props.autoPlay).toBe(true);
    expect(text(state, false)).toContain("1 of 2");

    player.props.onTime(33);
    expect(text(state, false)).toContain("1 of 2");
    player.props.onTime(34);
    await settle();
    player = render(state, false).find(n => n.type === "player")!;
    expect(player.props.photo.id).toBe(10);
    expect([player.props.startAt, player.props.endAt]).toEqual([10, 14]);
    expect(text(state, false)).toContain("2 of 2");
  });

  it("steps between clips and closes the player", async () => {
    const state = await open(highlights(set(0, "", [duet, song], 2), []));
    await press(state, false, "Watch the competition's highlights");
    await settle();
    expect(buttons(state, false)).toContain("Previous clip");
    await press(state, false, "Next clip");
    await settle();
    expect(text(state, false)).toContain("2 of 2");
    await press(state, false, "Close player");
    expect(render(state, false).some(n => n.type === "player")).toBe(false);
  });
});

describe("curating highlights", () => {
  it("adds, reorders and removes clips, then saves the set against its revision", async () => {
    const state = await open(
      highlights(set(0, "", []), [set(2, "Ava", [song], 4), set(3, "Bo", [])])
    );
    await press(state, true, "Edit Ava's highlights");
    expect(buttons(state, true)).toEqual(
      expect.arrayContaining(["Add Solo", "Add Duet", "Remove Song"])
    );
    const added = buttons(state, true).filter(b => b.startsWith("Add "));
    expect(added).toEqual(["Add Solo", "Add Duet"]);
    await press(state, true, "Add Solo");
    await press(state, true, "Move Solo earlier");
    await press(state, true, "Add Duet");
    await press(state, true, "Remove Song");

    const saved = set(2, "Ava", [solo, duet], 5);
    api.set.mockResolvedValue([{ highlights: saved }, ""]);
    await press(state, true, "Save");
    expect(api.set).toHaveBeenCalledWith({
      eventId: 9,
      personId: 2,
      revision: 4,
      clipIds: [2, 3],
    });
    expect(state.data!.people[0]).toEqual(saved);
    expect(buttons(state, true)).toContain("Edit Ava's highlights");
  });

  it("drops the draft on cancel", async () => {
    const state = await open(highlights(set(0, "", []), [set(2, "Ava", [song], 4)]));
    await press(state, true, "Edit Ava's highlights");
    await press(state, true, "Remove Song");
    await press(state, true, "Cancel");
    expect(api.set).not.toHaveBeenCalled();
    expect(state.data!.people[0].clips).toEqual([song]);
  });

  it("offers the cast's clips for an empty show's set and saves a copy when accepted", async () => {
    const state = await open(
      highlights(set(0, "", []), [set(2, "Ava", [solo, song], 1), set(3, "Bo", [duet], 1)])
    );
    expect(text(state, true)).toContain("Start from the dancers' highlights: 3 clips");
    api.set.mockResolvedValue([{ highlights: set(0, "", [song, solo, duet], 1) }, ""]);
    await press(state, true, "Use these clips");
    expect(api.set).toHaveBeenCalledWith({
      eventId: 9,
      personId: 0,
      revision: 0,
      clipIds: [1, 2, 3],
    });
    expect(state.data!.show.clips).toEqual([song, solo, duet]);
  });

  it("makes no offer when the cast has no highlights", async () => {
    const state = await open(highlights(set(0, "", []), [set(2, "Ava", [])]));
    expect(buttons(state, true)).not.toContain("Use these clips");
  });

  it("offers a reload when someone else changed the set first", async () => {
    const state = await open(highlights(set(0, "", []), [set(2, "Ava", [song], 4)]));
    await press(state, true, "Edit Ava's highlights");
    await press(state, true, "Remove Song");
    api.set.mockResolvedValue([null, "changed"]);
    await press(state, true, "Save");
    expect(render(state, true).find(n => n.props?.role === "alert")).toBeDefined();

    api.get.mockResolvedValue([highlights(set(0, "", []), [set(2, "Ava", [duet], 5)]), ""]);
    await press(state, true, "Reload highlights");
    await settle();
    expect(state.editing).toBe(null);
    expect(state.data!.people[0].clips).toEqual([duet]);
    expect(render(state, true).find(n => n.props?.role === "alert")).toBeUndefined();
  });
});

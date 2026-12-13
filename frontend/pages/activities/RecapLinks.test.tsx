import { beforeEach, describe, expect, it, vi } from "vitest";
import type { CompetitionShare } from "../../lib/share/competitionShare";

vi.mock("lucide-preact", () => ({
  ArrowDown: () => null,
  ArrowUp: () => null,
  Copy: () => null,
  Eye: () => null,
  Link: () => null,
}));

vi.mock("vlens/css", () => ({ block: () => {} }));
vi.mock("vlens", () => ({
  cachePartial:
    (fn: (...args: any[]) => any, ...args: any[]) =>
    (...rest: any[]) =>
      fn(...args, ...rest),
  scheduleRedraw: () => {},
}));
const listClips = vi.hoisted(() => vi.fn());
const publish = vi.hoisted(() => vi.fn());
vi.mock("../../server", () => ({
  ListRecapLinks: () => Promise.resolve([{ links: [] }, ""]),
  ListVideoClips: (req: unknown) => listClips(req),
  CreateRecapLink: (req: unknown) => publish(req),
}));
import { newRecapLinks, openRecapLinks, orderedClips, RecapLinks } from "./RecapLinks";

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
const recap: CompetitionShare = {
  eventName: "Show",
  subtitle: null,
  place: null,
  snapshotLabel: null,
  showsNames: true,
  isSnapshot: false,
  media: [],
  previewChoices: [],
  preview: null,
  routines: [
    { id: 1, name: "Act", descriptors: null, roster: null, summary: null, performances: [] },
  ],
};
const labels = {
  entry: "Routine",
  entryPlural: "Routines",
  event: "Event",
  eventPlural: "Events",
  appearance: "Performance",
  appearancePlural: "Performances",
  roster: "Cast",
  entryTraits: false,
};
const render = (state: ReturnType<typeof newRecapLinks>, share = recap) =>
  nodes(RecapLinks({ state, recap: share, appearances: [], labels }));
const button = (state: ReturnType<typeof newRecapLinks>, label: string) =>
  render(state).find(n => n.type === "button" && content(n).trim() === label)!;
const settle = () => new Promise(resolve => setTimeout(resolve, 0));

describe("recap clip picker", () => {
  beforeEach(() => {
    listClips.mockReset();
    publish.mockReset();
  });

  it("waits for clips before confirmation, so late default picks cannot bypass review", async () => {
    let resolve!: (value: unknown) => void;
    listClips.mockReturnValue(
      new Promise(done => {
        resolve = done;
      })
    );
    const state = newRecapLinks();
    await openRecapLinks(state, 1, [4]);
    const create = button(state, "Create recap link");
    expect(create.props.disabled).toBe(true);
    create.props.onClick();
    expect(state.confirming).toBe(false);
    resolve([{ clips: [{ id: 7 }] }, ""]);
    await settle();
    expect(state.clips[4]).toEqual([{ id: 7 }]);
    expect(button(state, "Create recap link").props.disabled).toBe(false);
    button(state, "Create recap link").props.onClick();
    expect(state.confirming).toBe(true);
  });

  it("keeps creation blocked after a failed list and lets the sender retry", async () => {
    listClips.mockResolvedValueOnce([null, "offline"]);
    const state = newRecapLinks();
    await openRecapLinks(state, 1, [4]);
    await settle();
    expect(button(state, "Create recap link").props.disabled).toBe(true);
    expect(render(state).some(n => n.props?.role === "alert")).toBe(true);
    listClips.mockResolvedValueOnce([{ clips: null }, ""]);
    button(state, "Try again").props.onClick();
    await settle();
    expect(state.clipsError).toBe("");
    expect(button(state, "Create recap link").props.disabled).toBe(false);
  });

  it("ignores an older request when the same event is reopened", async () => {
    let resolve!: (value: unknown) => void;
    listClips.mockReturnValueOnce(
      new Promise(done => {
        resolve = done;
      })
    );
    const state = newRecapLinks();
    await openRecapLinks(state, 1, [4]);
    listClips.mockResolvedValueOnce([{ clips: [] }, ""]);
    await openRecapLinks(state, 1, [4]);
    await settle();
    resolve([{ clips: [{ id: 7 }] }, ""]);
    await settle();
    expect(state.clips[4]).toEqual([]);
  });

  it("shows people on each clip underneath its own video", () => {
    const state = newRecapLinks();
    const clips = [4, 5].map(videoId => ({
      key: `clip:${videoId}`,
      id: videoId,
      videoId,
      thumbUrl: "",
      title: "Solo",
      people: [{ id: videoId, name: videoId === 4 ? "Ava" : "Bo" }],
      startMs: 0,
      endMs: 2000,
      included: true,
    }));
    const share = {
      ...recap,
      routines: [
        {
          ...recap.routines[0],
          performances: [
            {
              id: 1,
              when: null,
              matchup: null,
              results: [],
              clips,
              media: [4, 5].map(id => ({
                id,
                key: String(id),
                kind: "video" as const,
                included: true,
              })),
            },
          ],
        },
      ],
    };
    const groups = render(state, share).filter(
      n => n.props?.className === "recap-link-video-picks"
    );
    expect(groups).toHaveLength(2);
    expect(content(groups[0])).toContain("Ava");
    expect(content(groups[0])).not.toContain("Bo");
    expect(content(groups[1])).toContain("Bo");
  });
});

describe("recap highlights order", () => {
  const clip = (id: number, videoId: number, startMs: number, title = "") => ({
    key: `clip:${id}`,
    id,
    videoId,
    thumbUrl: "",
    title,
    people: [],
    startMs,
    endMs: startMs + 2000,
    included: true,
  });
  const show = (clips: ReturnType<typeof clip>[]): CompetitionShare => ({
    ...recap,
    routines: [
      {
        ...recap.routines[0],
        performances: [
          {
            id: 1,
            when: null,
            matchup: null,
            results: [],
            clips,
            media: [8, 9].map(id => ({
              id,
              key: String(id),
              kind: "video" as const,
              included: true,
            })),
          },
        ],
      },
    ],
  });
  const titles = (clips: { title: string }[]) => clips.map(c => c.title);

  it("plays the first video's clips before the second's, each from its start, by default", () => {
    const share = show([
      clip(1, 9, 0, "Act two opens"),
      clip(2, 8, 30_000, "Market at dusk"),
      clip(3, 8, 3_000, "Overture"),
      { ...clip(4, 8, 1_000, "Cut"), included: false },
    ]);
    expect(titles(orderedClips(share, []))).toEqual([
      "Overture",
      "Market at dusk",
      "Act two opens",
    ]);
    expect(titles(orderedClips(share, [1, 99]))).toEqual([
      "Act two opens",
      "Overture",
      "Market at dusk",
    ]);
  });

  it("moves a clip, features one, and goes back to show order", () => {
    const state = newRecapLinks();
    const share = show([clip(1, 8, 0, "Overture"), clip(2, 8, 5_000, "Bows")]);
    const labelled = (label: string) =>
      render(state, share).find(n => n.props?.["aria-label"] === label)!;

    expect(labelled("Move Overture earlier").props.disabled).toBe(true);
    expect(labelled("Feature Overture").props.checked).toBe(true);
    labelled("Move Overture later").props.onClick();
    expect(state.clipOrder).toEqual([2, 1]);
    labelled("Feature Overture").props.onChange();
    expect(state.featuredClipId).toBe(1);
    expect(labelled("Feature Bows").props.checked).toBe(false);

    render(state, share)
      .find(n => n.type === "button" && content(n).trim() === "Use show order")!
      .props.onClick();
    expect(state.clipOrder).toEqual([]);
  });
});

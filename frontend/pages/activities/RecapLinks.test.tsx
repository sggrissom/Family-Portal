import { beforeEach, describe, expect, it, vi } from "vitest";
import type * as server from "../../server";
import { buildCompetitionShare, type CompetitionShare } from "../../lib/share/competitionShare";

vi.mock("lucide-preact", () => ({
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
const loadHighlights = vi.hoisted(() => vi.fn());
const publish = vi.hoisted(() => vi.fn());
vi.mock("../../server", () => ({
  MediaVideo: 1,
  MediaPhoto: 0,
  ListRecapLinks: () => Promise.resolve([{ links: [] }, ""]),
  GetEventHighlights: (req: unknown) => loadHighlights(req),
  CreateRecapLink: (req: unknown) => publish(req),
}));
import { newRecapLinks, openRecapLinks, RecapLinks } from "./RecapLinks";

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
  highlightSets: [],
  highlightClipCount: 0,
  previewChoices: [],
  preview: null,
  routines: [
    { id: 1, name: "Act", descriptors: null, roster: null, summary: null, performances: [] },
  ],
};
const labels = {
  entry: "Routine",
  entryPlural: "Routines",
  event: "Show",
  eventPlural: "Shows",
  appearance: "Performance",
  appearancePlural: "Performances",
  roster: "Cast",
  entryTraits: false,
};
type State = ReturnType<typeof newRecapLinks>;
const render = (state: State, share = recap) =>
  nodes(RecapLinks({ state, recap: share, appearances: [], labels }));
const button = (state: State, label: string, share = recap) =>
  render(state, share).find(n => n.type === "button" && content(n).trim() === label)!;
const settle = () => new Promise(resolve => setTimeout(resolve, 0));

const clip = (id: number, title: string) =>
  ({
    id,
    title,
    sourceImageId: 9,
    thumbUrl: `/clip/${id}`,
    people: [],
  }) as unknown as server.VideoClip;
const set = (personId: number, name: string, clips: server.VideoClip[]) => ({
  personId,
  name,
  revision: clips.length ? 1 : 0,
  clips,
});
const song = clip(71, "Song");
const solo = clip(73, "Solo");
const curated: server.EventHighlightsResponse = {
  eventId: 1,
  show: set(0, "", [song]),
  people: [set(6, "Ada", []), set(5, "Clara", [solo, song])],
  clips: [song, solo],
};

const act = { id: 1, name: "Act" } as server.Entry;

/** The dialog's recap as the event page builds it from the panel's state. */
function shareFor(state: State, showsNames = true): CompetitionShare {
  return buildCompetitionShare(
    {
      event: {
        id: 1,
        name: "Show",
        startDate: "",
        endDate: "",
        location: "",
        host: "",
        noncompetitive: true,
      } as unknown as server.Event,
      seasonName: "",
      entries: [{ entry: act, personIds: [5, 6], roles: {} }],
      appearances: [
        {
          appearance: { id: 10, eventId: 1, entryId: 1, occurredAt: "", revision: 1 },
          entry: act,
          results: [],
          photoIds: [9],
          media: [],
        } as unknown as server.AppearanceDetail,
      ],
      eventMedia: [],
      people: [],
      highlights: state.highlights,
    },
    {
      omitted: new Set(),
      showsNames,
      isSnapshot: false,
      unpicked: state.unpicked,
      highlightSelections: state.highlightSelections,
      preview: state.preview,
    },
    "Nov 21, 2026"
  );
}
const withRoutine = (share: CompetitionShare): CompetitionShare => ({
  ...share,
  routines: recap.routines,
});
const checkbox = (state: State, label: string, share: CompetitionShare) =>
  render(state, share).find(n => n.type === "input" && n.props["aria-label"] === label);

describe("recap link highlights", () => {
  beforeEach(() => {
    loadHighlights.mockReset();
    publish.mockReset();
  });

  it("waits for the highlights before confirmation", async () => {
    let resolve!: (value: unknown) => void;
    loadHighlights.mockReturnValue(
      new Promise(done => {
        resolve = done;
      })
    );
    const state = newRecapLinks();
    await openRecapLinks(state, 1);
    expect(loadHighlights).toHaveBeenCalledWith({ eventId: 1 });
    const create = button(state, "Create recap link");
    expect(create.props.disabled).toBe(true);
    create.props.onClick();
    expect(state.confirming).toBe(false);
    resolve([curated, ""]);
    await settle();
    expect(state.highlights).toEqual(curated);
    button(state, "Create recap link").props.onClick();
    expect(state.confirming).toBe(true);
  });

  it("keeps creation blocked after a failed load and lets the sender retry", async () => {
    loadHighlights.mockResolvedValueOnce([null, "offline"]);
    const state = newRecapLinks();
    await openRecapLinks(state, 1);
    await settle();
    expect(button(state, "Create recap link").props.disabled).toBe(true);
    expect(render(state).some(n => n.props?.role === "alert")).toBe(true);
    loadHighlights.mockResolvedValueOnce([curated, ""]);
    button(state, "Try again").props.onClick();
    await settle();
    expect(state.highlightsError).toBe("");
    expect(button(state, "Create recap link").props.disabled).toBe(false);
  });

  it("ignores an older load when the same event is reopened", async () => {
    let resolve!: (value: unknown) => void;
    loadHighlights.mockReturnValueOnce(
      new Promise(done => {
        resolve = done;
      })
    );
    const state = newRecapLinks();
    await openRecapLinks(state, 1);
    loadHighlights.mockResolvedValueOnce([{ ...curated, people: [] }, ""]);
    await openRecapLinks(state, 1);
    await settle();
    resolve([curated, ""]);
    await settle();
    expect(state.highlights?.people).toEqual([]);
  });

  it("lists the show's and each cast member's highlights with counts, the ones with clips ticked", async () => {
    loadHighlights.mockResolvedValue([curated, ""]);
    const state = newRecapLinks();
    await openRecapLinks(state, 1);
    await settle();
    const share = shareFor(state);
    const rows = render(state, share).filter(n => n.props?.className === "recap-link-set");
    expect(rows.map(row => content(row))).toEqual([
      "The show's highlights1 clip",
      "Ada's highlightsNo clips yet",
      "Clara's highlights2 clips",
    ]);
    expect(
      ["The show's highlights", "Ada's highlights", "Clara's highlights"].map(label => {
        const box = checkbox(state, label, share)!;
        return [box.props.checked, !!box.props.disabled];
      })
    ).toEqual([
      [true, false],
      [false, true],
      [true, false],
    ]);
    expect(
      render(state, share).some(n => /^(Feature|Move) /.test(n.props?.["aria-label"] ?? ""))
    ).toBe(false);
  });

  it("hides the per-person choices when names are hidden", async () => {
    loadHighlights.mockResolvedValue([curated, ""]);
    const state = newRecapLinks();
    await openRecapLinks(state, 1);
    await settle();
    const share = shareFor(state, false);
    expect(checkbox(state, "The show's highlights", share)).toBeDefined();
    expect(checkbox(state, "Clara's highlights", share)).toBeUndefined();
  });

  it("sends the ticked highlights", async () => {
    loadHighlights.mockResolvedValue([curated, ""]);
    publish.mockResolvedValue([null, "nope"]);
    const state = newRecapLinks();
    await openRecapLinks(state, 1);
    await settle();
    checkbox(state, "The show's highlights", shareFor(state))!.props.onChange({
      target: { checked: false },
    });
    expect(state.highlightSelections).toEqual(new Map([[0, false]]));

    const share = withRoutine(shareFor(state));
    button(state, "Create recap link", share).props.onClick();
    button(state, "Publish link", share).props.onClick();
    await settle();
    expect(publish.mock.calls[0][0].recap).toMatchObject({
      includesShowHighlights: false,
      highlightPersonIds: [5],
    });
    expect(publish.mock.calls[0][0].recap).not.toHaveProperty("featuredClipId");
  });
});

import { beforeEach, describe, expect, it, vi } from "vitest";
import type { VNode } from "preact";
import type * as server from "../../server";

vi.mock("vlens/css", () => ({ block: () => {} }));
vi.mock("vlens", () => ({
  declareHook:
    <P extends any[], R>(make: (...p: P) => R) =>
    (...p: P) =>
      make(...p),
  cachePartial:
    (fn: (...args: any[]) => any, ...args: any[]) =>
    (...rest: any[]) =>
      fn(...args, ...rest),
  scheduleRedraw: () => {},
}));
const playback = vi.hoisted(() => vi.fn());
vi.mock("../../server", () => ({
  GetRecap: vi.fn(),
  GetRecapVideoPlayback: (req: unknown) => playback(req),
}));

import { view } from "./recap";

/** Expands function components so the test can read the page as the browser would. */
function expand(node: any): any {
  if (Array.isArray(node)) return node.map(expand);
  if (!node || typeof node !== "object") return node;
  if (typeof node.type === "function") return expand(node.type(node.props));
  const children = node.props?.children;
  return { ...node, props: { ...node.props, children: expand(children) } };
}

function findAll(node: any, match: (node: VNode<any>) => boolean, found: VNode<any>[] = []) {
  if (Array.isArray(node)) node.forEach(child => findAll(child, match, found));
  else if (node && typeof node === "object") {
    if (match(node)) found.push(node);
    findAll(node.props?.children, match, found);
  }
  return found;
}

const token = "0123456789abcdef0123456789abcdef";

const recap = (media: server.RecapMedia[]): server.PublishedRecap => ({
  eventName: "Recap Classic",
  seasonName: "",
  startDay: "0001-01-01T00:00:00Z",
  endDay: "0001-01-01T00:00:00Z",
  location: "",
  host: "",
  isSnapshot: false,
  media,
  routines: [
    {
      name: "Crew Battle",
      format: "",
      style: "",
      division: "",
      level: "",
      dancers: [],
      performances: [
        {
          day: "0001-01-01T00:00:00Z",
          round: "",
          opponent: "",
          outcome: "",
          scoreFor: null,
          scoreAgainst: null,
          results: [],
          media: [],
        },
      ],
    },
  ],
});

const result = (fields: Partial<server.PublishedResult>): server.PublishedResult => ({
  kind: "award",
  label: "",
  rank: null,
  outOf: null,
  category: "",
  score: null,
  dancerName: "",
  individual: false,
  ...fields,
});

const weekend: server.PublishedRecap = {
  eventName: "Starlight Regionals",
  seasonName: "2025-26",
  startDay: "2026-11-14T00:00:00Z",
  endDay: "2026-11-15T00:00:00Z",
  location: "Maple Hall, Riverton",
  host: "Starlight Dance",
  isSnapshot: true,
  media: [],
  routines: [
    {
      name: "Paper Wings",
      format: "Solo",
      style: "Contemporary",
      division: "Teen",
      level: "",
      dancers: ["Carol"],
      performances: [
        {
          day: "2026-11-15T00:00:00Z",
          round: "",
          opponent: "",
          outcome: "",
          scoreFor: null,
          scoreAgainst: null,
          results: [
            result({ kind: "placement", rank: 2, outOf: 22, category: "Teen Solo" }),
            result({ kind: "adjudication", label: "Elite" }),
            result({
              label: "Category Winner",
              category: "Open",
              dancerName: "Carol",
              individual: true,
            }),
            result({ label: "Spirit Award", individual: true }),
            result({ kind: "score", score: 287.5 }),
          ],
          media: [],
        },
      ],
    },
    {
      name: "Head to Head",
      format: "Duo",
      style: "",
      division: "",
      level: "",
      dancers: [],
      performances: [
        {
          day: "0001-01-01T00:00:00Z",
          round: "Semifinal",
          opponent: "The Comets",
          outcome: "win",
          scoreFor: 3,
          scoreAgainst: 1,
          results: [],
          media: [],
        },
        {
          day: "0001-01-01T00:00:00Z",
          round: "Final",
          opponent: "Night Owls",
          outcome: "loss",
          scoreFor: null,
          scoreAgainst: null,
          results: [],
          media: [],
        },
      ],
    },
  ],
};

/** The page's text, one string per element that holds text directly. */
function texts(node: any): string[] {
  const out: string[] = [];
  const walk = (n: any) => {
    if (Array.isArray(n)) return n.forEach(walk);
    if (!n || typeof n !== "object") return;
    const children = [n.props?.children].flat(Infinity);
    const own = children.filter((c: any) => typeof c === "string" || typeof c === "number");
    if (own.length) out.push(own.join(""));
    children.forEach(walk);
  };
  walk(node);
  return out;
}

describe("recap page", () => {
  beforeEach(() => {
    playback.mockReset();
    playback.mockResolvedValue([null, "This link isn't available"]);
  });

  it("shows each performance photo thumbnail at medium size", () => {
    const url = `/recap/${token}/media/0`;
    const shown = recap([]);
    shown.routines[0].performances[0].media = [{ kind: "photo", url, index: 0, status: "" }];
    const page = expand(
      view(`/recap/${token}`, "/recap", { createdAt: "2026-11-14T18:00:00Z", recap: shown })
    );
    const thumbs = findAll(page, node => node.type === "img");
    expect(thumbs.map(img => img.props.src)).toEqual([`${url}?size=medium`]);
  });

  it("asks for a video's playback by the page's token and the item's index", () => {
    expand(
      view(`/recap/${token}`, "/recap", {
        createdAt: "2026-11-14T18:00:00Z",
        recap: recap([{ kind: "video", url: "/somewhere/else.jpg", index: 4, status: "ready" }]),
      })
    );
    expect(playback).toHaveBeenCalledWith({ token, index: 4 });
  });

  it("writes the event, routine and result text from the snapshot's structure", () => {
    const page = texts(
      expand(
        view(`/recap/${token}`, "/recap", { recap: weekend, createdAt: "2026-11-14T18:00:00Z" })
      )
    );
    expect(page).toEqual(
      expect.arrayContaining([
        "Starlight Regionals",
        "2025-26",
        "Maple Hall, Riverton · Starlight Dance",
        `Results so far, as of ${new Date("2026-11-14T18:00:00Z").toLocaleDateString()}`,
        "Solo · Contemporary · Teen",
        "Carol",
        new Date("2026-11-15T00:00:00Z").toLocaleDateString(undefined, { timeZone: "UTC" }),
        "2nd of 22",
        " (Teen Solo)",
        "Elite",
        "Category Winner",
        " (Open · Carol)",
        "Spirit Award",
        " (Individual)",
        "287.5",
        "Went 1–1, lost in the Final",
        "Semifinal · vs The Comets · Won 3–1",
        "Final · vs Night Owls · Lost",
      ])
    );
  });

  it("leaves out the as-of line when the results were final", () => {
    const page = texts(
      expand(
        view(`/recap/${token}`, "/recap", {
          recap: { ...weekend, isSnapshot: false },
          createdAt: "2026-11-14T18:00:00Z",
        })
      )
    );
    expect(page.some(line => line.startsWith("Results so far"))).toBe(false);
  });
});

const page = (recap: server.PublishedRecap, createdAt = "2026-11-14T18:00:00Z") =>
  expand(view(`/recap/${token}`, "/recap", { recap, createdAt }));

/** ICU puts thin or plain spaces around the range dash depending on its version. */
const squeezed = (lines: string[]) => lines.map(line => line.replace(/\s/g, ""));

describe("recap cover", () => {
  it.each([
    ["one day", "2026-11-14", "2026-11-14", "Nov14,2026"],
    ["two days in one month", "2026-11-14", "2026-11-15", "Nov14–15,2026"],
    ["days across months", "2026-11-30", "2026-12-01", "Nov30–Dec1,2026"],
    ["days across years", "2026-12-31", "2027-01-01", "Dec31,2026–Jan1,2027"],
    ["a start day only", "2026-11-14", "0001-01-01", "Nov14,2026"],
  ])("writes the dates naturally for %s", (_, start, end, expected) => {
    const lines = squeezed(
      texts(page({ ...weekend, startDay: `${start}T00:00:00Z`, endDay: `${end}T00:00:00Z` }))
    );
    expect(lines).toContain(expected);
  });
});

describe("recap shell", () => {
  const footers = (node: any) => findAll(node, n => n.type === "footer").map(texts);

  it("ends with one quiet line about where it came from", () => {
    expect(footers(page(weekend))).toEqual([["Shared from Family Record"]]);
  });

  it("shows the unavailable message in the same shell", () => {
    const shown = expand(view(`/recap/${token}`, "/recap", { recap: null, createdAt: "" }));
    expect(texts(shown)).toEqual([
      "This link isn't available",
      "It may have expired or been turned off. Ask whoever sent it for a new one.",
      "Shared from Family Record",
    ]);
    expect(footers(shown)).toEqual([["Shared from Family Record"]]);
  });
});

describe("recap cover photo", () => {
  const media = (n: number): server.RecapMedia => ({
    kind: "photo",
    url: `/recap/${token}/media/${n}`,
    index: n,
    status: "",
  });
  const images = (node: any) =>
    findAll(node, n => n.type === "img").map(img => img.props.src as string);

  it("uses the first event photo as a full-size cover and the rest as thumbnails below it", () => {
    const shown = page({ ...weekend, media: [media(0), media(1)] });
    expect(images(shown)).toEqual([
      `/recap/${token}/media/0`,
      `/recap/${token}/media/1?size=medium`,
    ]);
    const cover = findAll(shown, n => n.type === "header")[0];
    expect(images(cover)).toEqual([`/recap/${token}/media/0`]);
    expect(texts(cover)).toContain("Starlight Regionals");
  });

  it("opens the cover photo full-screen when tapped", () => {
    const shown = page({ ...weekend, media: [media(0)] });
    const open = findAll(shown, n => n.props?.["aria-label"] === "Open photo 1")[0];
    expect(images(open)).toEqual([`/recap/${token}/media/0`]);
  });

  it("is type only when the sender picked no event photo", () => {
    expect(images(page(weekend))).toEqual([]);
  });
});

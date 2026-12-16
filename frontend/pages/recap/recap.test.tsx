import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as preact from "preact";
import type { VNode } from "preact";
import type * as server from "../../server";

vi.mock("lucide-preact", () => ({ Camera: () => null, Play: () => null }));
vi.mock("vlens/css", () => ({ block: () => {} }));
const hookStates = vi.hoisted(() => [] as Map<string, unknown>[]);
vi.mock("vlens", () => ({
  declareHook: <P extends any[], R>(make: (...p: P) => R) => {
    const states = new Map<string, R>();
    hookStates.push(states as Map<string, unknown>);
    return (...p: P): R => {
      const key = JSON.stringify(p);
      if (!states.has(key)) states.set(key, make(...p));
      return states.get(key)!;
    };
  },
  cachePartial:
    (fn: (...args: any[]) => any, ...args: any[]) =>
    (...rest: any[]) =>
      fn(...args, ...rest),
  scheduleRedraw: () => {},
}));
const playback = vi.hoisted(() => vi.fn());
const highlightPlayback = vi.hoisted(() => vi.fn());
vi.mock("../../server", () => ({
  GetRecap: vi.fn(),
  GetRecapVideoPlayback: (req: unknown) => playback(req),
  GetRecapHighlightPlayback: (req: unknown) => highlightPlayback(req),
}));

import { RecapPage, view } from "./recap";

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
  noncompetitive: false,
  introduction: "",
  seasonName: "",
  startDay: "0001-01-01T00:00:00Z",
  endDay: "0001-01-01T00:00:00Z",
  location: "",
  host: "",
  isSnapshot: false,
  groupBy: "",
  sortByPlacement: false,
  kind: "",
  cover: null,
  media,
  highlights: [],
  peopleHighlights: [],
  people: [],
  routines: [
    {
      name: "Crew Battle",
      format: "",
      style: "",
      division: "",
      level: "",
      cast: [],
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
  noncompetitive: false,
  introduction: "",
  seasonName: "2025-26",
  startDay: "2026-11-14T00:00:00Z",
  endDay: "2026-11-15T00:00:00Z",
  location: "Maple Hall, Riverton",
  host: "Starlight Dance",
  isSnapshot: true,
  groupBy: "",
  sortByPlacement: false,
  kind: "",
  cover: null,
  media: [],
  highlights: [],
  peopleHighlights: [],
  people: [],
  routines: [
    {
      name: "Paper Wings",
      format: "Solo",
      style: "Contemporary",
      division: "Teen",
      level: "",
      cast: [],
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
      cast: [],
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

beforeEach(() => hookStates.forEach(states => states.clear()));

describe("recap page", () => {
  beforeEach(() => {
    playback.mockReset();
    playback.mockResolvedValue([null, "This link isn't available"]);
  });

  it("shows each performance photo thumbnail at medium size", () => {
    const url = `/recap/${token}/media/0`;
    const shown = recap([]);
    shown.routines[0].performances[0].media = [
      {
        kind: "photo",
        url,
        downloadUrl: "",
        index: 0,
        status: "",
        width: 0,
        height: 0,
        focus: null,
      },
    ];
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
        recap: recap([
          {
            kind: "video",
            url: "/somewhere/else.jpg",
            downloadUrl: "",
            index: 4,
            status: "ready",
            width: 0,
            height: 0,
            focus: null,
          },
        ]),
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
        "2nd",
        "of 22",
        "Teen Solo",
        "Elite",
        "Category Winner",
        "Open · Carol",
        "Spirit Award",
        "Individual",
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

describe("performance recap", () => {
  it("shows cast and introduction once with no missing-results warning", () => {
    const template = weekend.routines[0];
    const shown = texts(
      page({
        ...weekend,
        eventName: "The Winter Show",
        noncompetitive: true,
        introduction: "Opening night.",
        isSnapshot: false,
        groupBy: "none",
        routines: [
          {
            ...template,
            name: "The Winter Show",
            dancers: ["Alice"],
            cast: [{ name: "Alice", role: "Narrator" }],
            performances: [{ ...template.performances[0], results: [] }],
          },
        ],
      })
    );
    expect(shown.filter(line => line === "The Winter Show")).toHaveLength(1);
    expect(shown).toEqual(
      expect.arrayContaining(["Opening night.", "Cast and crew", "Alice", "Narrator"])
    );
    expect(shown).not.toContain("No results recorded");
  });
});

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
    downloadUrl: "",
    index: n,
    status: "",
    width: 0,
    height: 0,
    focus: null,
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

  it("uses the selected performance photo and honors a link with no cover", () => {
    const shown = recap([media(0)]);
    const selected = media(1);
    shown.routines[0].performances[0].media = [selected];
    const coverImages = (recap: server.PublishedRecap) =>
      images(findAll(page(recap), n => n.type === "header")[0]);
    expect(coverImages({ ...shown, groupBy: "none", cover: selected })).toEqual([selected.url]);
    expect(coverImages({ ...shown, groupBy: "none" })).toEqual([]);
  });

  it("opens the cover photo full-screen when tapped", () => {
    const shown = page({ ...weekend, media: [media(0)] });
    const open = findAll(shown, n => n.props?.["aria-label"] === "Open cover image")[0];
    expect(images(open)).toEqual([`/recap/${token}/media/0`]);
  });

  it("is type only when the sender picked no event photo", () => {
    expect(images(page(weekend))).toEqual([]);
  });
});

describe("recap routine", () => {
  const routines = (node: any) => findAll(node, n => n.type === "section");
  /** An element's whole text, its children's included, as one string. */
  const text = (node: any): string =>
    [node.props?.children]
      .flat(Infinity)
      .map((c: any) => (typeof c === "string" || typeof c === "number" ? String(c) : text(c)))
      .join("");
  const lines = (node: any) =>
    findAll(node, n => n.type === "p" || n.type === "li" || /^h\d$/.test(n.type as string)).map(
      text
    );
  const solo = weekend.routines[0];
  const withRoutine = (routine: server.PublishedRoutine): server.PublishedRecap => ({
    ...weekend,
    routines: [routine],
  });
  const withResults = (results: server.PublishedResult[]) =>
    withRoutine({ ...solo, performances: [{ ...solo.performances[0], results }] });

  it("reads title, then dancers with the style, then adjudication and awards", () => {
    const shown = lines(routines(page(weekend))[0]);
    const order = [
      "Paper Wings",
      "Carol · Solo · Contemporary · Teen",
      "Elite",
      "Category WinnerOpen · Carol",
    ].map(line => shown.indexOf(line));
    expect(order.every(i => i >= 0)).toBe(true);
    expect(order).toEqual([...order].sort((a, b) => a - b));
  });

  it("puts the dancers' names first and strong", () => {
    const routine = withRoutine({ ...solo, dancers: ["Carol", "Dana"] });
    const strong = findAll(routines(page(routine))[0], n => n.type === "strong").map(text);
    expect(strong).toContain("Carol, Dana");
  });

  it("reads naturally with names hidden", () => {
    const shown = lines(routines(page(withRoutine({ ...solo, dancers: [] })))[0]);
    expect(shown).toContain("Solo · Contemporary · Teen");
    expect(shown.some(l => l.trimStart().startsWith("·"))).toBe(false);
  });

  const large = (node: any) => findAll(node, n => n.props?.className === "recap-place");

  it("sets the ranked placement's ordinal apart from its field size, with its category", () => {
    const place = large(page(weekend));
    expect(place).toHaveLength(1);
    expect(texts(place[0])).toEqual(["2nd", "of 22", "Teen Solo"]);
    expect(texts(page(weekend))).not.toContain("2nd of 22");
  });

  it("gives the first ranked placement the large treatment and lists the others as rows", () => {
    const shown = page(
      withResults([
        result({ kind: "placement", label: "Finalist" }),
        result({ kind: "placement", rank: 1, outOf: null, category: "Overall" }),
        result({ kind: "placement", rank: 3, outOf: 10, category: "Teen" }),
      ])
    );
    expect(large(shown).map(texts)).toEqual([["1st", "Overall"]]);
    expect(lines(routines(shown)[0])).toEqual(
      expect.arrayContaining(["Finalist", "3rd of 10Teen"])
    );
  });

  it("shows no large placement when no placement has a rank", () => {
    const shown = page(withResults([result({ kind: "placement", label: "Finalist" })]));
    expect(large(shown)).toEqual([]);
    expect(lines(routines(shown)[0])).toContain("Finalist");
  });

  it("gives an adjudication its category and dancer like other results", () => {
    const shown = lines(
      routines(
        page(
          withResults([
            result({
              kind: "adjudication",
              label: "Elite",
              category: "Teen Solo",
              individual: true,
            }),
          ])
        )
      )[0]
    );
    expect(shown).toContain("EliteTeen Solo · Individual");
  });

  it("has no run summary line when no round was decided", () => {
    const undecided = { ...weekend.routines[1].performances[0], outcome: "", scoreFor: null };
    const shown = page(
      withRoutine({ ...weekend.routines[1], performances: [undecided, { ...undecided }] })
    );
    expect(findAll(shown, n => n.props?.className === "recap-run")).toEqual([]);
  });

  it("puts each adjudication on its own line", () => {
    const shown = lines(
      routines(
        page(
          withResults([
            result({ kind: "adjudication", label: "Elite" }),
            result({ label: "Spirit Award" }),
          ])
        )
      )[0]
    );
    expect(shown).toContain("Elite");
    expect(shown).toContain("Spirit Award");
  });

  it("keeps a long award name whole, with its category and dancer beside it", () => {
    const name = "Outstanding Choreography and Musical Interpretation Award";
    const shown = lines(
      routines(
        page(withResults([result({ label: name, category: "Open", dancerName: "Carol" })]))
      )[0]
    );
    expect(shown).toContain(`${name}Open · Carol`);
  });

  it("marks a dancer's own result Individual when names are hidden", () => {
    const shown = lines(
      routines(page(withResults([result({ label: "Spirit Award", individual: true })])))[0]
    );
    expect(shown).toContain("Spirit AwardIndividual");
  });

  it("says quietly that a performance has no results", () => {
    const shown = lines(routines(page(withResults([])))[0]);
    expect(shown.slice(0, 2)).toEqual(["Paper Wings", "Carol · Solo · Contemporary · Teen"]);
    expect(shown[shown.length - 1]).toBe("No results recorded");
  });

  it("shows each round's opponent and outcome and the run summary for a matchup routine", () => {
    const shown = lines(routines(page(weekend))[1]);
    expect(shown).toEqual([
      "Head to Head",
      "Duo",
      "Went 1–1, lost in the Final",
      "Semifinal · vs The Comets · Won 3–1",
      "Final · vs Night Owls · Lost",
    ]);
  });

  it("gives each routine a stable anchor", () => {
    expect(routines(page(weekend)).map(r => r.props.id)).toEqual(["routine-1", "routine-2"]);
  });
});

describe("recap days", () => {
  const noDay = "0001-01-01T00:00:00Z";
  const on = (date: string) => `2026-11-${date}T00:00:00Z`;
  const performance = (day: string): server.PublishedPerformance => ({
    day,
    round: "",
    opponent: "",
    outcome: "",
    scoreFor: null,
    scoreAgainst: null,
    results: [result({ label: "Spirit Award" })],
    media: [],
  });
  const routine = (name: string, ...days: string[]): server.PublishedRoutine => ({
    name,
    format: "Solo",
    style: "",
    division: "",
    level: "",
    cast: [],
    dancers: [],
    performances: days.map(performance),
  });
  const program = (...routines: server.PublishedRoutine[]): server.PublishedRecap => ({
    ...weekend,
    startDay: on("14"),
    endDay: on("15"),
    routines,
  });
  const line = (node: any) => texts(node).join("");
  const dayHeaders = (node: any) =>
    findAll(node, n => n.props?.className === "recap-day").map(line);
  /** Day headers and routine titles in page order. */
  const outline = (node: any) =>
    findAll(
      node,
      n => n.props?.className === "recap-day" || n.props?.className === "recap-routine-title"
    ).map(line);
  const headings = (node: any) => findAll(node, n => n.type === "h3").map(line);

  it("has no day headers or dates for a one-day event", () => {
    const shown = page({
      ...program(routine("Paper Wings", on("14")), routine("Blue Hour", on("14"))),
      endDay: on("14"),
    });
    expect(dayHeaders(shown)).toEqual([]);
    expect(headings(shown)).toEqual([]);
  });

  it("dates each dated performance instead of grouping when any performance has no day", () => {
    const shown = page(
      program(routine("Paper Wings", on("14"), on("15")), routine("Blue Hour", noDay))
    );
    expect(dayHeaders(shown)).toEqual([]);
    expect(headings(shown)).toEqual(["Saturday, Nov 14", "Sunday, Nov 15"]);
  });

  it("dates nothing when an event's dates aren't known and grouping is off", () => {
    const shown = page({
      ...program(routine("Paper Wings", on("14"), on("15")), routine("Blue Hour", noDay)),
      startDay: noDay,
      endDay: noDay,
    });
    expect(headings(shown)).toEqual([]);
  });

  it("groups routines under their day, keeping their order within it", () => {
    const shown = page(
      program(
        routine("Paper Wings", on("14")),
        routine("Blue Hour", on("15")),
        routine("Lanterns", on("14")),
        routine("Undertow", on("15"))
      )
    );
    expect(outline(shown)).toEqual([
      "Saturday, Nov 14",
      "Paper Wings",
      "Lanterns",
      "Sunday, Nov 15",
      "Blue Hour",
      "Undertow",
    ]);
    expect(headings(shown)).toEqual([]);
  });

  it("keeps a two-day routine whole under its first day, with the later day on its performance", () => {
    const shown = page(
      program(routine("Paper Wings", on("14"), on("15")), routine("Blue Hour", on("15")))
    );
    expect(outline(shown)).toEqual([
      "Saturday, Nov 14",
      "Paper Wings",
      "Sunday, Nov 15",
      "Blue Hour",
    ]);
    const first = findAll(shown, n => n.props?.id === "routine-1")[0];
    expect(headings(first)).toEqual(["Sunday, Nov 15"]);
  });

  const indexLinks = (node: any) =>
    findAll(node, n => n.props?.className === "recap-index").flatMap(nav =>
      findAll(nav, n => n.type === "a").map(a => [
        a.props.href,
        texts(a).filter(Boolean).join(" · "),
      ])
    );

  it("has no jump index for five routines or fewer", () => {
    const five = ["A", "B", "C", "D", "E"].map(name => routine(name, on("14")));
    expect(indexLinks(page(program(...five)))).toEqual([]);
  });

  it("lists past five routines with their dancers right after the cover, linking to each", () => {
    const six = ["Paper Wings", "Blue Hour", "Lanterns", "Undertow", "Fable", "Ember"].map(
      (name, i) => ({ ...routine(name, on("14")), dancers: i === 0 ? ["Carol", "Dana"] : [] })
    );
    const shown = page(program(...six));
    expect(indexLinks(shown)).toEqual([
      ["#routine-1", "Paper Wings · Carol, Dana"],
      ["#routine-2", "Blue Hour"],
      ["#routine-3", "Lanterns"],
      ["#routine-4", "Undertow"],
      ["#routine-5", "Fable"],
      ["#routine-6", "Ember"],
    ]);
    const article = findAll(shown, n => n.type === "article")[0];
    const children = [article.props.children].flat(Infinity).filter(Boolean);
    expect(children[0].type).toBe("header");
    expect(children[1].props.className).toBe("recap-index");
  });
  it("groups dancers once, sorts placements within each group, and mirrors the body in the index", () => {
    const named = (name: string, dancers: string[], rank: number | null) => {
      const row = { ...routine(name, on("14")), dancers };
      row.performances[0].results =
        rank === null
          ? [result({ kind: "adjudication", label: "Gold" })]
          : [result({ kind: "placement", rank, outOf: 16 })];
      return row;
    };
    const conga = named("Conga", ["Maia"], 1);
    conga.performances[0].media = [
      {
        kind: "video",
        url: "/video",
        downloadUrl: "",
        index: 0,
        status: "ready",
        width: 0,
        height: 0,
        focus: null,
      },
    ];
    const shown = page({
      ...program(
        named("Blindfolded", ["Maia"], 2),
        named("On Broadway", ["Avlyn"], null),
        conga,
        named("Duet A", ["Maia", "Avlyn"], 3),
        named("Duet B", ["Avlyn", "Maia"], 2),
        named("Solo", ["Avlyn"], 1)
      ),
      groupBy: "dancer",
      sortByPlacement: true,
    });
    expect(outline(shown)).toEqual([
      "Maia",
      "Conga",
      "Blindfolded",
      "Avlyn",
      "Solo",
      "On Broadway",
      "Avlyn & Maia",
      "Duet B",
      "Duet A",
    ]);
    expect(indexLinks(shown)).toEqual([
      ["#routine-3", "Conga · 1st of 16 · Video"],
      ["#routine-1", "Blindfolded · 2nd of 16"],
      ["#routine-6", "Solo · 1st of 16"],
      ["#routine-2", "On Broadway · Gold"],
      ["#routine-5", "Duet B · 2nd of 16"],
      ["#routine-4", "Duet A · 3rd of 16"],
    ]);
  });

  it("keeps dated routines in day groups and lists undated routines last when Day is selected", () => {
    const shown = page({
      ...program(routine("Unknown", noDay), routine("First", on("14"))),
      groupBy: "day",
    });
    expect(outline(shown)).toEqual(["Saturday, Nov 14", "First", "Date not recorded", "Unknown"]);
  });
});

describe("recap video", () => {
  const poster = `/recap/${token}/media/2`;
  const ready = {
    status: "ready",
    playbackUrl: "https://media.example/clip.mp4?sig=1",
    expiresAt: "2099-01-01T00:00:00Z",
  };
  const withVideo = (status = "ready") => {
    const shown = structuredClone(weekend);
    shown.routines[0].performances[0].media = [
      {
        kind: "video",
        url: poster,
        downloadUrl: "",
        index: 2,
        status,
        width: 0,
        height: 0,
        focus: null,
      },
    ];
    return shown;
  };
  const settle = () => new Promise(resolve => setTimeout(resolve, 0));
  const byLabel = (node: any, label: string) =>
    findAll(node, n => n.props?.["aria-label"] === label);
  const videos = (node: any) =>
    findAll(node, n => n.type === "video" && n.props?.className !== "highlights-video");
  /** A tap on a control that sits in the same frame as this video element. */
  const tapBeside = (video: Partial<HTMLVideoElement>) => ({
    currentTarget: { parentElement: { querySelector: () => video } },
  });

  beforeEach(() => {
    playback.mockReset();
    playback.mockResolvedValue([ready, ""]);
  });

  it("starts playback on the first tap of its play button and hands off to native controls", async () => {
    page(withVideo());
    await settle();
    const before = page(withVideo());
    expect(videos(before)).toHaveLength(1);
    expect(videos(before)[0].props.poster).toBe(poster);
    expect(videos(before)[0].props.controls).toBeFalsy();

    const play = vi.fn(() => Promise.resolve());
    byLabel(before, "Play video 1")[0].props.onClick(tapBeside({ play }));
    expect(play).toHaveBeenCalledTimes(1);

    const after = page(withVideo());
    expect(byLabel(after, "Play video 1")).toEqual([]);
    expect(videos(after)[0].props.controls).toBe(true);
  });

  it("shows the poster with a waiting play button while its playback is still loading", () => {
    const shown = page(withVideo());
    expect(findAll(shown, n => n.type === "img").map(img => img.props.src)).toEqual([poster]);
    expect(byLabel(shown, "Play video 1").map(button => button.props.disabled)).toEqual([true]);
  });

  /** The poster frame each video's states share. */
  const frame = (node: any) =>
    findAll(
      node,
      n =>
        n.type === "div" &&
        String(n.props?.className ?? "")
          .split(" ")
          .includes("recap-video")
    );

  it("says a video that's still being prepared is coming soon, in the same frame", () => {
    const shown = page(withVideo("processing"));
    expect(frame(shown)).toHaveLength(1);
    expect(texts(frame(shown)[0])).toEqual([
      "Video coming soon",
      "It's still being prepared. Check back in a little while.",
    ]);
    expect(playback).not.toHaveBeenCalled();
  });

  it("offers Try again in the same frame when a video can't be loaded, and asks again", async () => {
    playback.mockResolvedValueOnce([null, "boom"]);
    page(withVideo());
    await settle();
    const failed = page(withVideo());
    expect(frame(failed)).toHaveLength(1);
    expect(texts(frame(failed)[0])).toEqual(["This video couldn't be loaded.", "Try again"]);
    expect(findAll(frame(failed)[0], n => n.type === "img").map(i => i.props.src)).toEqual([
      poster,
    ]);

    findAll(failed, n => n.type === "button" && texts(n)[0] === "Try again")[0].props.onClick();
    await settle();
    expect(playback).toHaveBeenCalledTimes(2);
    expect(videos(page(withVideo()))).toHaveLength(1);
  });

  it("renews an expired link and resumes where it was, still on native controls", async () => {
    playback.mockResolvedValueOnce([{ ...ready, expiresAt: "2000-01-01T00:00:00Z" }, ""]);
    page(withVideo());
    await settle();
    const first = page(withVideo());
    byLabel(first, "Play video 1")[0].props.onClick(
      tapBeside({ play: () => Promise.resolve(), pause: vi.fn() })
    );
    const playing = videos(page(withVideo()))[0];
    playing.props.onPlay({ currentTarget: { paused: false, pause: vi.fn() } });

    const renewed = { ...ready, playbackUrl: "https://media.example/clip.mp4?sig=2" };
    playback.mockResolvedValueOnce([renewed, ""]);
    playing.props.onError({ currentTarget: { error: { code: 4 }, currentTime: 42 } });
    await settle();

    const after = videos(page(withVideo()));
    expect(after.map(v => v.props.src)).toEqual([renewed.playbackUrl]);
    expect(after[0].props.controls).toBe(true);
    const element = { currentTime: 0, play: vi.fn(() => Promise.resolve()) };
    after[0].props.onLoadedMetadata({ currentTarget: element });
    expect(element.currentTime).toBe(42);
    expect(element.play).toHaveBeenCalledTimes(1);
  });

  it("drops a poster that fails to load, and tries it again with the video", async () => {
    playback.mockResolvedValueOnce([null, "boom"]);
    page(withVideo());
    await settle();
    const failed = page(withVideo());
    findAll(failed, n => n.type === "img")[0].props.onError();
    const broken = page(withVideo());
    expect(findAll(broken, n => n.type === "img")).toEqual([]);
    expect(texts(frame(broken)[0])).toEqual(["This video couldn't be loaded.", "Try again"]);

    playback.mockReturnValueOnce(new Promise(() => {}));
    findAll(broken, n => n.type === "button" && texts(n)[0] === "Try again")[0].props.onClick();
    expect(findAll(page(withVideo()), n => n.type === "img").map(i => i.props.src)).toEqual([
      poster,
    ]);
  });

  it("leaves no empty video space in a routine without video", () => {
    expect(frame(page(weekend))).toEqual([]);
    expect(findAll(page(weekend), n => n.props?.className === "recap-videos")).toEqual([]);
  });
});

/** Just enough of a browser for the viewers to lock the page, focus and listen for keys. */
function fakeBrowser() {
  const listeners = new Map<string, (event: any) => void>();
  const classes = new Set<string>();
  const scrolledTo: number[] = [];
  const browser = {
    listeners,
    classes,
    scrolledTo,
    scrollY: 300,
    document: {
      getElementById: () => ({ focus: () => {}, scrollIntoView: () => {} }),
      documentElement: {
        classList: {
          add: (name: string) => classes.add(name),
          remove: (name: string) => classes.delete(name),
        },
      },
      body: { style: { top: "" } },
      addEventListener: (type: string, fn: (event: any) => void) => listeners.set(type, fn),
      removeEventListener: (type: string) => listeners.delete(type),
    },
    window: {
      get scrollY() {
        return browser.scrollY;
      },
      scrollTo: ({ top }: { top: number }) => scrolledTo.push(top),
      setTimeout: () => 0,
      clearTimeout: () => {},
      matchMedia: () => ({ matches: false }),
    },
  };
  vi.stubGlobal("document", browser.document);
  vi.stubGlobal("window", browser.window);
  vi.stubGlobal("requestAnimationFrame", (fn: () => void) => fn());
  vi.stubGlobal("localStorage", undefined);
  return browser;
}

/** A stand-in for the player's one video element. */
function fakeVideo() {
  const attributes = new Map<string, string>();
  return {
    paused: true,
    currentTime: 0,
    duration: 2,
    seekable: { length: 1, start: () => 0, end: () => 2 },
    play: vi.fn(() => Promise.resolve()),
    pause: vi.fn(),
    requestVideoFrameCallback: vi.fn((_callback: () => void) => 1),
    cancelVideoFrameCallback: vi.fn(),
    getAttribute: (name: string) => attributes.get(name) ?? null,
    get src() {
      return attributes.get("src") ?? "";
    },
    set src(value: string) {
      attributes.set("src", value);
    },
  };
}

describe("recap highlights", () => {
  const poster = (i: number) => `/recap/${token}/media/highlights/${i}`;
  const render = (i: number) => `https://media.example/render-${i}.mp4?sig=1`;
  const highlight = (index: number, fields: Partial<server.RecapHighlight> = {}) => ({
    index,
    url: poster(index),
    downloadUrl: "",
    title: "",
    status: "ready",
    names: [],
    durationMs: 2000,
    width: 1080,
    height: 1920,
    focus: null,
    ...fields,
  });
  const withHighlights = (
    highlights: server.RecapHighlight[],
    fields: Partial<server.PublishedRecap> = {}
  ) => ({ ...weekend, highlights, ...fields });
  const settle = () => new Promise(resolve => setTimeout(resolve, 0));
  const byLabel = (node: any, label: string | RegExp) =>
    findAll(node, n =>
      typeof label === "string"
        ? n.props?.["aria-label"] === label
        : label.test(n.props?.["aria-label"] ?? "")
    );
  const gallery = (node: any) => findAll(node, n => n.props?.id === "recap-highlights");
  const tiles = (node: any) =>
    findAll(
      gallery(node)[0],
      n => n.type === "button" && /highlights-tile\b/.test(n.props?.className)
    );
  const watch = (node: any) => byLabel(node, /^Watch /).find(n => n.type === "button")!;
  const playerOf = (node: any) => findAll(node, n => n.props?.id === "recap-player")[0];
  const attach = (node: any) => {
    const video = fakeVideo();
    (findAll(playerOf(node), n => n.type === "video")[0] as any).ref(video);
    return video;
  };
  const tap = (node: any) => node.props.onClick({ currentTarget: { focus: () => {} } });
  let browser: ReturnType<typeof fakeBrowser>;

  beforeEach(() => {
    browser = fakeBrowser();
    playback.mockReset();
    highlightPlayback.mockReset();
    highlightPlayback.mockImplementation(({ index }: { index: number }) =>
      Promise.resolve([
        {
          status: "ready",
          playbackUrl: render(index),
          mimeType: "video/mp4",
          expiresAt: "2099-01-01T00:00:00Z",
        },
        "",
      ])
    );
  });

  afterEach(() => vi.unstubAllGlobals());

  it("has no Watch button, gallery or player controls when the link has no clips", () => {
    const shown = page(weekend);
    expect(gallery(shown)).toEqual([]);
    expect(byLabel(shown, /^Watch /)).toEqual([]);
    expect(texts(shown)).not.toContain("Highlights");
  });

  it("offers one Watch button with the clip count and running time, fronted by the first clip ready to play", () => {
    const shown = page(
      withHighlights([
        highlight(0, { status: "processing" }),
        highlight(1, { durationMs: 5000 }),
        highlight(2),
      ])
    );
    const button = watch(shown);
    expect(button.props["aria-label"]).toBe("Watch the highlights, 2 clips · 7 sec");
    expect(findAll(button, n => n.type === "img")[0].props.src).toBe(poster(1));
  });

  it("shows every clip as a tall tile with its length, and one still being prepared as a quiet disabled tile", () => {
    const shown = page(
      withHighlights([
        highlight(0, { title: "Overture", durationMs: 65_000 }),
        highlight(3, { names: ["Ava"] }),
        highlight(4, { status: "processing", title: "Finale" }),
      ])
    );
    expect(findAll(gallery(shown)[0], n => n.type === "ul")[0].props.className).toBe(
      "highlights-grid is-portrait"
    );
    expect(tiles(shown).map(t => [t.props["aria-label"], !!t.props.disabled])).toEqual([
      ["Play clip 1, Overture, 1:05", false],
      ["Play clip 2, Ava, 0:02", false],
      ["Clip 3, Finale, still being prepared", true],
    ]);
    expect(texts(tiles(shown)[2])).toContain("Preparing");
    expect(
      tiles(shown)
        .flatMap(tile => findAll(tile, n => n.type === "img"))
        .map(img => [img.props.src, img.props.loading])
    ).toEqual([
      [`${poster(0)}?size=medium`, "lazy"],
      [`${poster(3)}?size=medium`, "lazy"],
      [`${poster(4)}?size=medium`, "lazy"],
    ]);
    expect(highlightPlayback.mock.calls).toEqual([[{ token, index: 0 }]]);
  });

  const chips = (node: any) =>
    findAll(node, n => n.type === "button" && n.props?.className === "highlights-chip");
  const cast = (highlights: server.RecapPersonHighlights[]) => ({ peopleHighlights: highlights });

  it("plays the show's highlights by default and a person's on their chip, with the gallery following", async () => {
    const song = highlight(0, { names: ["Ava", "Theo"], title: "Song" });
    const shown = withHighlights(
      [song, highlight(3, { title: "Bows" })],
      cast([
        { name: "Ava", highlights: [highlight(4, { names: ["Ava"], title: "Solo" }), song] },
        { name: "Mila", highlights: [] },
        { name: "Theo", highlights: [highlight(2, { names: ["Theo"], durationMs: 4000 })] },
      ])
    );
    expect(chips(page(shown)).map(c => texts(c)[0])).toEqual(["The event", "Ava", "Theo"]);
    const highlights = gallery(page(shown))[0];
    const buttons = findAll(highlights, n => n.type === "button");
    expect(buttons.indexOf(chips(highlights)[1])).toBeLessThan(buttons.indexOf(watch(highlights)));
    expect(buttons.indexOf(watch(highlights))).toBeLessThan(
      buttons.findIndex(n => /highlights-tile\b/.test(n.props.className))
    );
    expect(chips(page(shown))[0].props["aria-pressed"]).toBe(true);
    expect(tiles(page(shown)).map(t => t.props["aria-label"])).toEqual([
      "Play clip 1, Song, 0:02",
      "Play clip 2, Bows, 0:02",
    ]);

    chips(page(shown))[1].props.onClick();
    expect(tiles(page(shown)).map(t => t.props["aria-label"])).toEqual([
      "Play clip 1, Solo, 0:02",
      "Play clip 2, Song, 0:02",
    ]);
    expect(watch(page(shown)).props["aria-label"]).toBe("Watch Ava's highlights, 2 clips · 4 sec");
    expect(findAll(watch(page(shown)), n => n.type === "img")[0].props.src).toBe(poster(4));
    expect(chips(page(shown))[1].props["aria-pressed"]).toBe(true);

    const video = attach(page(shown));
    tap(watch(page(shown)));
    await settle();
    expect(video.src).toBe(render(4));
    expect(texts(playerOf(page(shown)))).toContain("1 of 2");
    byLabel(playerOf(page(shown)), "Close player")[0].props.onClick();

    chips(page(shown))[1].props.onClick();
    expect(tiles(page(shown))).toHaveLength(2);
    expect(watch(page(shown)).props["aria-label"]).toBe("Watch the highlights, 2 clips · 4 sec");
  });

  it("keeps a solo with a failed render in its person's highlights", () => {
    const shown = withHighlights(
      [highlight(0, { title: "Song" })],
      cast([{ name: "Ava", highlights: [highlight(1, { title: "Solo", status: "unavailable" })] }])
    );
    chips(page(shown))[1].props.onClick();
    const recap = page(shown);
    const [solo] = tiles(recap);
    expect(solo.props["aria-label"]).toBe("Clip 1, Solo, unavailable");
    expect(solo.props.disabled).toBe(true);
    expect(texts(solo)).toContain("Unavailable");
    expect(watch(recap).props["aria-label"]).toBe(
      "Watch Ava's highlights, These clips couldn’t be prepared"
    );
  });

  it("offers no chips for people only named on clips", () => {
    const shown = page(withHighlights([highlight(0, { names: ["Ava"] }), highlight(1)]));
    expect(chips(shown)).toEqual([]);
    expect(tiles(shown)).toHaveLength(2);
  });

  it("starts on the first person's highlights when the link carries none of the show's", () => {
    const shown = page(
      withHighlights([], cast([{ name: "Theo", highlights: [highlight(2, { names: ["Theo"] })] }]))
    );
    expect(chips(shown).map(c => [texts(c)[0], c.props["aria-pressed"]])).toEqual([["Theo", true]]);
    expect(watch(shown).props["aria-label"]).toBe("Watch Theo's highlights, 1 clip · 2 sec");
  });

  it("asks for nothing to play in a preview, and has no player", () => {
    const shown = expand(
      <RecapPage recap={withHighlights([highlight(0)])} createdAt="" token="preview" preview />
    );
    expect(watch(shown).props.disabled).toBe(true);
    expect(tiles(shown)[0].props.disabled).toBe(true);
    expect(playerOf(shown)).toBeUndefined();
    expect(highlightPlayback).not.toHaveBeenCalled();
  });

  describe("player", () => {
    const showWithClips = () =>
      withHighlights([
        highlight(0, { title: "Overture" }),
        highlight(1, { status: "processing" }),
        highlight(2, { title: "The trial", names: ["Mila"] }),
        highlight(5, { title: "Bows" }),
      ]);

    it("opens over the page from one tap, starting the video inside the tap and preparing the next clip", async () => {
      const shown = showWithClips();
      const video = attach(page(shown));
      tap(watch(page(shown)));
      expect(video.play).toHaveBeenCalledTimes(1);
      expect(browser.classes.has("recap-viewer-open")).toBe(true);
      await settle();
      expect(video.src).toBe(render(0));
      expect(highlightPlayback.mock.calls.map(([req]) => req.index)).toEqual([0, 2]);

      const open = playerOf(page(shown));
      expect(open.props.className).toContain("is-open");
      expect(texts(open)).toEqual(expect.arrayContaining(["1 of 4", "Overture"]));
    });

    it("keeps the poster until a frame arrives and retries a missing first frame only once", async () => {
      const shown = showWithClips();
      const video = attach(page(shown));
      tap(watch(page(shown)));
      await settle();
      const open = () => playerOf(page(shown));
      const cover = () => findAll(open(), n => n.props?.className === "highlights-video-poster");
      const update = () =>
        findAll(open(), n => n.type === "video")[0].props.onTimeUpdate({ currentTarget: video });

      expect(cover()[0].props.src).toBe(poster(0));
      video.paused = false;
      video.currentTime = 0.6;
      update();
      expect(video.currentTime).toBeCloseTo(0.55);
      video.currentTime = 0.7;
      update();
      expect(video.currentTime).toBe(0.7);
      expect(cover()).toHaveLength(1);

      video.requestVideoFrameCallback.mock.calls[0][0]();
      expect(cover()).toEqual([]);
    });

    it("moves on by itself, stepping over a clip still being prepared, and ends with a way back", async () => {
      const shown = showWithClips();
      const video = attach(page(shown));
      tap(watch(page(shown)));
      await settle();
      const ended = () =>
        findAll(playerOf(page(shown)), n => n.type === "video")[0].props.onEnded();

      ended();
      expect(video.src).toBe(render(2));
      const second = texts(playerOf(page(shown)));
      expect(second).toEqual(expect.arrayContaining(["3 of 4", "The trial", "Mila"]));

      ended();
      await settle();
      expect(video.src).toBe(render(5));
      ended();
      expect(texts(playerOf(page(shown)))).toContain("That's all 4 clips.");

      findAll(
        playerOf(page(shown)),
        n => texts(n)[0] === "Back to the recap" && n.type === "button"
      )[0].props.onClick();
      expect(playerOf(page(shown)).props.className).not.toContain("is-open");
      expect(browser.classes.has("recap-viewer-open")).toBe(false);
      expect(browser.scrolledTo).toEqual([300]);
      expect(video.pause).toHaveBeenCalled();
      expect(tiles(page(shown)).map(t => t.props.className.includes("is-watched"))).toEqual([
        true,
        false,
        true,
        true,
      ]);
    });

    it("asks once more for a clip whose link fails, then skips it", async () => {
      const shown = showWithClips();
      const video = attach(page(shown));
      tap(watch(page(shown)));
      await settle();
      const fail = () => findAll(playerOf(page(shown)), n => n.type === "video")[0].props.onError();

      fail();
      await settle();
      expect(highlightPlayback.mock.calls.map(([req]) => req.index)).toEqual([0, 2, 0]);
      expect(video.src).toBe(render(0));

      fail();
      expect(video.src).toBe(render(2));
      expect(texts(playerOf(page(shown)))).toContain("3 of 4");
    });

    it("skips a clip whose playback can't be had", async () => {
      highlightPlayback.mockImplementation(({ index }: { index: number }) =>
        Promise.resolve(
          index === 0
            ? [null, "This link isn't available"]
            : [
                { status: "ready", playbackUrl: render(index), expiresAt: "2099-01-01T00:00:00Z" },
                "",
              ]
        )
      );
      const shown = showWithClips();
      const video = attach(page(shown));
      tap(watch(page(shown)));
      await settle();
      await settle();
      expect(video.src).toBe(render(2));
    });

    it("opens at the tapped tile, within the person chosen", async () => {
      const shown = withHighlights(
        [highlight(0, { names: ["Ava"] })],
        cast([
          {
            name: "Theo",
            highlights: [
              highlight(1, { names: ["Theo"] }),
              highlight(2, { names: ["Theo"], title: "Theo's tap break" }),
            ],
          },
        ])
      );
      const video = attach(page(shown));
      findAll(
        page(shown),
        n => n.props?.className === "highlights-chip" && texts(n)[0] === "Theo"
      )[0].props.onClick();
      tap(tiles(page(shown))[1]);
      await settle();
      expect(video.src).toBe(render(2));
      expect(texts(playerOf(page(shown)))).toEqual(
        expect.arrayContaining(["2 of 2", "Theo's tap break"])
      );
    });

    it("answers the arrow keys and Escape while open, and stops listening once closed", async () => {
      const shown = showWithClips();
      const video = attach(page(shown));
      tap(watch(page(shown)));
      await settle();
      const key = (name: string) =>
        browser.listeners.get("keydown")!({
          key: name,
          target: { tagName: "DIV" },
          preventDefault: () => {},
        });

      key("ArrowRight");
      expect(video.src).toBe(render(2));
      key("ArrowLeft");
      expect(video.src).toBe(render(0));
      key("Escape");
      expect(playerOf(page(shown)).props.className).not.toContain("is-open");
      expect(browser.listeners.has("keydown")).toBe(false);
    });
  });

  describe("cast", () => {
    const show = (people: server.RecapPerson[] = []) =>
      withHighlights(
        [highlight(0, { names: ["Ava Linwood"] }), highlight(5, { names: ["Theo Linwood"] })],
        {
          peopleHighlights: [
            { name: "Ava Linwood", highlights: [highlight(0, { names: ["Ava Linwood"] })] },
            {
              name: "Mila Linwood",
              highlights: [
                highlight(1, { names: ["Mila Linwood"] }),
                highlight(2, { names: ["Mila Linwood"], status: "processing" }),
              ],
            },
          ],
          noncompetitive: true,
          people,
          routines: [
            {
              ...weekend.routines[0],
              name: "The Lantern Thief",
              cast: [
                { name: "Ava Linwood", role: "Wren" },
                { name: "Mila Linwood", role: "Captain" },
                { name: "Theo Linwood", role: "Stage crew" },
              ],
              performances: [{ ...weekend.routines[0].performances[0], results: [] }],
            },
          ],
        }
      );
    const castItems = (node: any) =>
      findAll(node, n => n.type === "div" && /recap-cast\b/.test(n.props?.className)).flatMap(c =>
        findAll(c, n => n.type === "li")
      );

    it("makes a name with highlights a way to see them, and leaves the rest as plain names", () => {
      const shown = page(show());
      expect(castItems(shown).map(li => texts(li))).toEqual([
        ["Ava Linwood", "Wren", "Watch 1 clip"],
        ["Mila Linwood", "Captain", "Watch 1 clip"],
        ["Theo Linwood", "Stage crew"],
      ]);
      expect(byLabel(shown, "Show Mila Linwood's clip")).toHaveLength(1);
      expect(findAll(shown, n => /recap-portrait/.test(n.props?.className ?? ""))).toEqual([]);
    });

    it("switches the gallery to a cast member's highlights when their name is tapped", () => {
      const shown = show();
      byLabel(page(shown), "Show Mila Linwood's clip")[0].props.onClick();
      expect(tiles(page(shown))).toHaveLength(2);
      expect(byLabel(page(shown), "Show Mila Linwood's clip")[0].props["aria-pressed"]).toBe(true);
    });

    it("shows a portrait only for someone the link carries one for", () => {
      const shown = page(
        show([
          {
            name: "Ava Linwood",
            portrait: `/recap/${token}/media/people/0`,
            cropX: 40,
            cropY: 30,
            cropScale: 1.5,
          },
        ])
      );
      const portraits = castItems(shown).map(li =>
        findAll(li, n => n.type === "img").map(img => img.props.src)
      );
      expect(portraits).toEqual([[`/recap/${token}/media/people/0?size=medium`], [], []]);
    });
  });
});

describe("recap photos", () => {
  beforeEach(() => fakeBrowser());
  afterEach(() => vi.unstubAllGlobals());

  it("opens a performance thumbnail full size", () => {
    const url = `/recap/${token}/media/0`;
    const shown = structuredClone(weekend);
    shown.routines[0].performances[0].media = [
      {
        kind: "photo",
        url,
        downloadUrl: "",
        index: 0,
        status: "",
        width: 0,
        height: 0,
        focus: null,
      },
    ];
    const before = page(shown);
    findAll(before, n => n.props?.["aria-label"] === "Open photo 1")[0].props.onClick();
    const viewer = findAll(page(shown), n => n.props?.className === "recap-viewer");
    expect(viewer).toHaveLength(1);
    expect(findAll(viewer[0], n => n.type === "img").map(i => i.props.src)).toEqual([url]);
  });
});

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

  it("has no day headers or dates when every performance is on one day", () => {
    const shown = page(program(routine("Paper Wings", on("14")), routine("Blue Hour", on("14"))));
    expect(dayHeaders(shown)).toEqual([]);
    expect(headings(shown)).toEqual([]);
  });

  it("has no day headers or dates when any performance has no day", () => {
    const shown = page(
      program(routine("Paper Wings", on("14"), on("15")), routine("Blue Hour", noDay))
    );
    expect(dayHeaders(shown)).toEqual([]);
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
});

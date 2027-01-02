import { describe, expect, it } from "vitest";
import * as server from "../server";
import {
  Book,
  additionsSince,
  assembleBook,
  candidatesIn,
  categoryOf,
  sectionOf,
  chapterTitle,
  firstBirthday,
  groupMonths,
  itemDay,
  resolveSource,
  spreadPick,
  suggestItems,
} from "./book";
import { sampleBook, sampleSource } from "./bookFixtures";

const build = (
  name: "rich" | "sparse" | "uneven",
  density: "brief" | "balanced" | "detailed" = "balanced"
) => {
  const { source, selection } = sampleBook(name, density);
  return assembleBook(source, selection);
};

const photoIds = (book: Book) =>
  book.chapters.flatMap(c =>
    c.blocks.flatMap(block => {
      if (block.kind === "hero") return [block.photo.id];
      if (block.kind === "photos") return block.photos.map(p => p.id);
      if (block.kind === "artwork") return [block.photo.id];
      if (block.kind === "moment" && block.photo) return [block.photo.id];
      return [];
    })
  );

describe("the first year's range", () => {
  it("ends the day before the first birthday", () => {
    expect(firstBirthday("2024-03-14T00:00:00Z")).toBe("2025-03-14");
    expect(build("rich").dates).toBe("March 14, 2024 – March 13, 2025");
  });

  it("rolls a leap-day birthday to March 1", () => {
    expect(firstBirthday("2024-02-29T00:00:00Z")).toBe("2025-03-01");
  });

  it("keeps first-birthday records for a closing chapter", () => {
    const book = build("rich");
    const last = book.chapters[book.chapters.length - 1];
    expect(last.title).toBe("Turning one");
    expect(last.dates).toBe("March 14, 2025");
  });
});

describe("grouping quiet months", () => {
  it("folds quiet months into a neighbour and drops empty edges", () => {
    expect(groupMonths([9, 0, 0, 1, 8, 0, 0, 0, 0, 0, 9])).toEqual([[0], [3, 4], [10]]);
  });

  it("caps a chapter at three months", () => {
    expect(groupMonths([1, 1, 1, 1, 1, 1])).toEqual([
      [0, 1, 2],
      [3, 4, 5],
    ]);
  });

  it("names chapters by age", () => {
    expect(chapterTitle(1, 1)).toBe("One month");
    expect(chapterTitle(4, 6)).toBe("Four to six months");
  });
});

describe("suggesting a draft", () => {
  it("spreads picks across days instead of one busy day", () => {
    const items = [
      ...Array.from({ length: 10 }, () => ({ day: "2024-05-01" })),
      { day: "2024-05-10" },
      { day: "2024-05-20" },
    ];
    expect(spreadPick(items, 3).map(p => p.day)).toEqual([
      "2024-05-01",
      "2024-05-10",
      "2024-05-20",
    ]);
  });

  it("is deterministic and uses each photo at most once", () => {
    const a = build("rich");
    expect(a).toEqual(build("rich"));
    const ids = photoIds(a);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).not.toContain(a.cover?.id);
  });

  it("uses more photos as the length grows", () => {
    expect(build("rich", "detailed").notes.photosUsed).toBeGreaterThan(
      build("rich", "brief").notes.photosUsed
    );
  });

  it("keeps every recorded milestone", () => {
    for (const name of ["rich", "sparse", "uneven"] as const) {
      const notes = build(name).notes;
      expect(notes.milestonesUsed).toBe(notes.milestonesInRange);
    }
  });

  it("keeps pinned photos, leaves removed ones out, and keeps the order it already had", () => {
    const { source, selection } = sampleBook("rich", "detailed");
    const r = resolveSource(source, selection);
    const photos = selection.items.filter(i => i.kind === server.BookItemPhoto);
    const pinned = { ...photos[5], pinned: true };
    const removed = photos[6];
    const reordered = [pinned, ...selection.items.filter(i => i !== photos[5])];

    const next = suggestItems(r, {
      density: "brief",
      current: reordered,
      excluded: [removed],
      coverPhotoId: selection.coverPhotoId,
    });
    const keys = next.items.map(i => `${i.kind}:${i.sourceId}`);
    expect(next.items[0]).toEqual(pinned);
    expect(keys).not.toContain(`${removed.kind}:${removed.sourceId}`);
    expect(next.items.filter(i => i.kind === server.BookItemPhoto).length).toBeLessThan(
      photos.length
    );
    expect(next.coverPhotoId).toBe(selection.coverPhotoId);
  });
});

describe("reading a saved book", () => {
  it("only shows what was saved, so new uploads do not rearrange it", () => {
    const { source, selection } = sampleBook("rich");
    const before = assembleBook(source, selection);
    const added: server.Image = {
      ...source.photos[0],
      id: -999,
      photoDate: "2024-06-01T00:00:00Z",
    };
    const after = assembleBook({ ...source, photos: [...source.photos, added] }, selection);
    expect(photoIds(after)).toEqual(photoIds(before));
  });

  it("follows the saved order, so moving a photo first makes it the chapter's opening photo", () => {
    const { source, selection } = sampleBook("rich");
    const book = assembleBook(source, selection);
    const chapter = book.chapters.find(c => c.blocks[0].kind === "hero" && c.items.length > 4)!;
    const lastPhoto = [...chapter.items]
      .reverse()
      .find(i => selection.items[i].kind === server.BookItemPhoto)!;
    const moved = selection.items[lastPhoto];
    const items = selection.items.filter(i => i !== moved);
    items.splice(chapter.items[0], 0, moved);

    const reread = assembleBook(source, { ...selection, items });
    const same = reread.chapters.find(c => c.id === chapter.id)!;
    expect(same.blocks[0]).toMatchObject({ kind: "hero", photo: { id: moved.sourceId } });
  });

  it("drops deleted records and counts them for the editor", () => {
    const { source, selection } = sampleBook("rich");
    const gone = source.milestones[3].id;
    const book = assembleBook(
      { ...source, milestones: source.milestones.filter(m => m.id !== gone) },
      selection
    );
    expect(book.notes.missing).toBe(1);
  });

  it("uses a book-only caption over the photo's own", () => {
    const { source, selection } = sampleBook("rich");
    const items = selection.items.map(i =>
      i.kind === server.BookItemPhoto ? { ...i, caption: "Only in the book" } : i
    );
    const book = assembleBook(source, { ...selection, items });
    const hero = book.chapters.flatMap(c => c.blocks).find(b => b.kind === "hero");
    expect(hero).toMatchObject({ photo: { caption: "Only in the book" } });
    expect(sampleSource("rich").photos.every(p => p.description !== "Only in the book")).toBe(true);
  });

  it("says nothing about months with no records", () => {
    const book = build("uneven");
    expect(book.notes.hiddenMonths.length).toBeGreaterThan(0);
    expect(book.notes.hiddenMonths.every(m => /^\d+ months? old$/.test(m))).toBe(true);
    expect(book.chapters.every(c => c.blocks.length > 0)).toBe(true);
  });

  it("only labels a measurement as at birth when it was taken that day", () => {
    const facts = (name: "rich" | "sparse") =>
      build(name).chapters[0].blocks.find(b => b.kind === "facts");
    expect(facts("rich")).toMatchObject({
      lines: expect.arrayContaining(["Weighed 7 lb 4 oz at birth"]),
    });
    expect(facts("sparse")).toMatchObject({
      lines: expect.arrayContaining(["Weighed 6 lb 12.8 oz at 3 days old"]),
    });
  });

  it("leaves the growth chapter out when it is switched off", () => {
    const { source, selection } = sampleBook("rich");
    const book = assembleBook(source, { ...selection, showGrowth: false });
    expect(book.chapters.map(c => c.id)).not.toContain("growth");
  });
});

describe("books about a stretch of time", () => {
  const family = () => sampleBook("family");

  it("names calendar chapters by month", () => {
    const { source, selection } = family();
    const book = assembleBook(source, selection);
    const months = book.chapters.filter(c => c.id.startsWith("together-")).map(c => c.title);
    expect(months.length).toBeGreaterThan(1);
    expect(months.every(t => /^[A-Z][a-z]+( – [A-Z][a-z]+)? 2025$/.test(t))).toBe(true);
    expect(book.dates).toBe("January 1, 2025 – December 31, 2025");
  });

  it("puts a photo of both children in the shared chapters once, not in each child's section", () => {
    const { source, selection } = family();
    const book = assembleBook(source, selection);
    const r = resolveSource(source, selection);
    const both = new Set(
      Object.entries(source.photoPeople)
        .filter(([, people]) => people.length === 2)
        .map(([id]) => Number(id))
    );
    for (const chapter of book.chapters) {
      for (const index of chapter.items) {
        const item = selection.items[index];
        if (item.kind !== server.BookItemPhoto || !both.has(item.sourceId)) continue;
        expect(chapter.id.startsWith("together-")).toBe(true);
        expect(sectionOf(r, item)).toBe(0);
      }
    }
    const ids = photoIds(book);
    expect(new Set(ids).size).toBe(ids.length);
    expect(book.chapters.map(c => c.title)).toEqual(expect.arrayContaining(["Juniper", "Theo"]));
  });

  it("gives each child their own section with their milestones and photos", () => {
    const { source, selection } = family();
    const book = assembleBook(source, selection);
    const theo = book.chapters.find(c => c.title === "Theo")!;
    expect(theo.dates).toBe("Age 3 to 4");
    const people = theo.items.map(i =>
      sectionOf(resolveSource(source, selection), selection.items[i])
    );
    expect(new Set(people)).toEqual(new Set([2]));
  });

  it("charts growth across the book's own year, not the first year of life", () => {
    const { source, selection } = family();
    const growth = assembleBook(source, selection)
      .chapters.flatMap(c => c.blocks)
      .filter(b => b.kind === "growth");
    expect(growth.length).toBeGreaterThan(0);
    for (const block of growth) {
      expect(block.ticks).toEqual(["January 2025", "December 2025"]);
      expect(block.heightLabel).toBe("Height");
      const [from, to] = block.span;
      expect(to).toBeGreaterThan(12);
      expect(to - from).toBeCloseTo(12, 0);
      for (const p of [...block.height, ...block.weight]) {
        expect(p.months).toBeGreaterThanOrEqual(from);
        expect(p.months).toBeLessThanOrEqual(to);
      }
    }
  });

  it("leaves photos with nobody tagged for the editor to add by hand", () => {
    const { source, selection } = family();
    const untagged = new Set(source.untagged);
    expect(
      selection.items.some(i => i.kind === server.BookItemPhoto && untagged.has(i.sourceId))
    ).toBe(false);
  });

  it("can ask for only photos with everyone in them", () => {
    const { source, selection } = family();
    const r = resolveSource(source, { ...selection, match: "all" });
    const picked = suggestItems(r, { density: "detailed" }).items.filter(
      i => i.kind === server.BookItemPhoto
    );
    expect(picked.length).toBeGreaterThan(0);
    expect(picked.every(i => source.photoPeople[i.sourceId].length === 2)).toBe(true);
  });

  it("follows the chosen kinds of content", () => {
    const { source, selection } = family();
    const r = resolveSource(source, { ...selection, categories: ["quotes"] });
    const items = suggestItems(r, { density: "balanced" }).items;
    expect(items.length).toBe(2);
    expect(items.every(i => categoryOf(r, i) === "quotes")).toBe(true);
  });

  it("offers records added after the last review, and only those", () => {
    const { source, selection } = family();
    const r = resolveSource(source, selection);
    const reviewedAt = "2026-06-01T00:00:00-05:00";
    const fresh = additionsSince(r, reviewedAt, selection.items, []);
    expect(fresh.length).toBe(0);

    const late: server.Milestone = {
      ...source.milestones[0],
      id: 99,
      createdAt: "2026-06-02T00:00:00Z",
      milestoneDate: "2025-05-20T00:00:00Z",
    };
    const withLate = { ...source, milestones: [...source.milestones, late] };
    const r2 = resolveSource(withLate, selection);
    expect(additionsSince(r2, reviewedAt, selection.items, []).map(i => i.sourceId)).toEqual([99]);
    expect(
      additionsSince(r2, reviewedAt, selection.items, [
        { ...additionsSince(r2, reviewedAt, selection.items, [])[0] },
      ])
    ).toEqual([]);
  });

  it("ends a year book the day before its end date", () => {
    const { source, selection } = family();
    const r = resolveSource(source, selection);
    const nextYear = { ...source.photos[0], id: -500, photoDate: "2026-01-01T00:00:00Z" };
    const r2 = resolveSource({ ...source, photos: [...source.photos, nextYear] }, selection);
    expect(candidatesIn(r2).photos.length).toBe(candidatesIn(r).photos.length);
  });
});

describe("people whose dates aren't all known, or who have died", () => {
  const withTheo = (change: Partial<server.Person>) => {
    const { source, selection } = sampleBook("family");
    const people = source.people.map(p => (p.name === "Theo" ? { ...p, ...change } : p));
    return { source: { ...source, people }, selection };
  };
  const undated = (kind: string, value = "") => ({
    birthday: "0001-01-01T00:00:00Z",
    statedBirth: { kind, value },
  });
  const theoSection = (change: Partial<server.Person>) => {
    const { source, selection } = withTheo(change);
    return assembleBook(source, selection).chapters.find(c => c.title === "Theo")!;
  };

  it("heads their section with what is known", () => {
    expect(theoSection(undated("month", "1950-06")).dates).toBe("Age 74 to 75");
    expect(theoSection(undated("year", "1950")).dates).toBe("Born 1950");
    expect(theoSection(undated("around", "1950")).dates).toBe("Born 1950");
    expect(theoSection(undated("unknown")).dates).toBe("");
  });

  it("heads the section of someone who had died with their years", () => {
    const died = (value: string) => ({ died: true, statedDeath: { kind: "year", value } });
    expect(theoSection({ ...undated("year", "1931"), ...died("2004") }).dates).toBe("1931–2004");
    expect(theoSection({ ...undated("unknown"), ...died("2004") }).dates).toBe("Died 2004");
  });

  it("does not weigh someone like a baby for want of a birthday", () => {
    const { source, selection } = withTheo(undated("year", "1950"));
    const theo = source.people.find(p => p.name === "Theo")!;
    const weigh = (id: number, value: number, day: string): server.GrowthData => ({
      ...source.growthData[0],
      id,
      personId: theo.id,
      measurementType: server.Weight,
      unit: "lbs",
      value,
      measurementDate: `${day}T00:00:00Z`,
    });
    const growthData = [weigh(900, 150.5, "2025-02-01"), weigh(901, 148.5, "2025-08-01")];
    const labels = assembleBook({ ...source, growthData }, selection)
      .chapters.flatMap(c => c.blocks)
      .flatMap(b => (b.kind === "growth" ? b.weight.map(p => p.label) : []));
    expect(labels).toEqual(["150.5 lbs", "148.5 lbs"]);
  });

  it("does not give a present age to someone whose death isn't placed in time", () => {
    const full = {
      birthday: "1931-05-04T00:00:00Z",
      statedBirth: { kind: "day", value: "1931-05-04" },
    };
    const died = (kind: string, value = "") => ({ died: true, statedDeath: { kind, value } });
    expect(theoSection({ ...full, ...died("unknown") }).dates).toBe("Born 1931, has died");
    expect(theoSection({ ...undated("month", "1931-05"), ...died("unknown") }).dates).toBe(
      "Born 1931, has died"
    );
    expect(theoSection({ ...full, ...died("year", "2025") }).dates).toBe("1931–2025");
    expect(theoSection({ ...full, ...died("around", "2026") }).dates).toBe("Age 93 to 94");
    expect(theoSection({ ...full, ...died("day", "2025-03-01") }).dates).toBe("Age 93");
  });

  describe("a first-year book for a baby who died", () => {
    const bookOf = (kind: string, value = "") => {
      const { source, selection } = sampleBook("rich");
      const people = source.people.map(p => ({ ...p, died: true, statedDeath: { kind, value } }));
      return { book: assembleBook({ ...source, people }, selection), selection, source };
    };
    const daysIn = (b: ReturnType<typeof bookOf>, chapter: Book["chapters"][number]) => {
      const r = resolveSource(b.source, b.selection);
      return chapter.items.map(i => itemDay(r, b.selection.items[i])!);
    };
    const countsMonths = (title: string) => /\bmonths?$/.test(title);

    it("counts months only up to the death and gives later records their own dated chapters", () => {
      const b = bookOf("day", "2024-08-20");
      const counted = b.book.chapters.filter(c => countsMonths(c.title));
      expect(counted.length).toBeGreaterThan(0);
      for (const chapter of counted) {
        for (const day of daysIn(b, chapter)) expect(day <= "2024-08-20").toBe(true);
        expect(chapter.dates).not.toMatch(/September|October|November|December|2025/);
      }
      const later = b.book.chapters.filter(c => c.items.length && daysIn(b, c)[0] > "2024-08-20");
      expect(later.length).toBeGreaterThan(1);
      for (const chapter of later) expect(chapter.title).toMatch(/ 202[45]$/);
      expect(b.book.notes.hiddenMonths.filter(m => parseInt(m) > 5)).toEqual([]);
      const shown = b.book.chapters.flatMap(c => c.items).sort((x, y) => x - y);
      expect(shown).toEqual(b.selection.items.map((_, i) => i));
    });

    it.each([
      ["day", "2024-08-20"],
      ["month", "2025-03"],
      ["year", "2024"],
      ["around", "2025"],
      ["unknown", ""],
    ])("never says they turned one (%s %s)", (kind, value) => {
      const { book, selection } = bookOf(kind, value);
      expect(book.ending).toBe(selection.title);
      const titles = book.chapters.map(c => c.title);
      expect(titles).not.toContain("Turning one");
      expect(titles).toContain("March 14, 2025");
      const growth = book.chapters.flatMap(c => c.blocks).find(b => b.kind === "growth");
      expect(growth?.ticks).toEqual(["March 2024", "March 2025"]);
    });

    it("counts no months when nobody knows whether they lived that long", () => {
      for (const [kind, value] of [
        ["unknown", ""],
        ["year", "2024"],
      ]) {
        expect(bookOf(kind, value).book.chapters.filter(c => countsMonths(c.title))).toEqual([]);
      }
    });

    it("keeps records after a death in the first weeks out of the welcome", () => {
      const b = bookOf("day", "2024-03-15");
      const welcome = b.book.chapters.find(c => c.id === "welcome")!;
      expect(daysIn(b, welcome).every(day => day <= "2024-03-15")).toBe(true);
      expect(welcome.dates).toBe("March 2024");
    });

    it("still says one year old for someone known to have lived past it", () => {
      const { book } = bookOf("around", "2026");
      expect(book.ending).toBe("Juniper, one year old");
      expect(book.chapters.map(c => c.title)).toContain("Turning one");
    });
  });
});

describe("interviews in a book", () => {
  const person = {
    id: 1,
    name: "Clara Whitfield",
    birthday: "2018-05-10T00:00:00Z",
    statedBirth: { kind: "day", value: "2018-05-10" },
  } as server.Person;
  const interview: server.BookInterview = {
    interview: {
      id: 40,
      personId: 1,
      date: "2025-05-12T00:00:00Z",
      title: "",
      photoId: 0,
      createdAt: "2025-05-12T00:00:00Z",
    } as server.Interview,
    questions: [
      { id: 1, section: "Favorites", text: "What's your favorite food?" },
      { id: 2, section: "Favorites", text: "What's your favorite color?" },
      { id: 3, section: "People", text: "Who is your best friend?" },
    ] as server.InterviewQuestion[],
    answers: [
      {
        id: 7,
        questionId: 1,
        context: "What's your favorite food?",
        description: "tacos",
        note: "said while giggling",
      },
      { id: 8, questionId: 3, context: "Who is your best friend?", description: "Lily" },
    ] as server.Milestone[],
    changes: [{ questionId: 1, before: "pizza", after: "tacos" }],
  };
  const source = {
    people: [person],
    milestones: [],
    photos: [],
    growthData: [],
    photoPeople: {},
    untagged: [],
    interviews: [interview],
  } as server.BookSources;
  const selection = {
    preset: "year",
    title: "",
    startDate: "2025-01-01",
    endDate: "2026-01-01",
    coverPhotoId: 0,
    introduction: "",
    letter: "",
    signature: "",
    showGrowth: false,
    categories: [] as string[],
    match: "any",
    items: [] as server.BookItem[],
  };

  it("are suggested unless the category is off, and lay out as a Q&A spread", () => {
    const r = resolveSource(source, selection);
    const { items } = suggestItems(r, { density: "balanced" });
    expect(items.map(i => [i.kind, i.sourceId])).toEqual([[server.BookItemInterview, 40]]);
    expect(categoryOf(r, items[0])).toBe("interviews");

    const off = resolveSource(source, { ...selection, categories: ["milestones", "photos"] });
    expect(suggestItems(off, { density: "balanced" }).items).toEqual([]);

    const book = assembleBook(source, { ...selection, items });
    const spread = book.chapters.flatMap(c => c.blocks).find(b => b.kind === "interview");
    expect(spread?.kind === "interview" && spread.spread).toEqual({
      title: "Annual interview",
      day: "2025-05-12",
      detail: "7 years",
      photo: null,
      sections: [
        {
          name: "Favorites",
          rows: [
            {
              question: "What's your favorite food?",
              answer: "tacos",
              note: "said while giggling",
            },
          ],
        },
        {
          name: "People",
          rows: [{ question: "Who is your best friend?", answer: "Lily", note: "" }],
        },
      ],
      changes: [{ question: "What's your favorite food?", before: "pizza", after: "tacos" }],
    });
  });

  it("are offered as additions since the last review", () => {
    const r = resolveSource(source, selection);
    expect(additionsSince(r, "2025-01-01T00:00:00Z", [], []).map(i => i.kind)).toEqual([
      server.BookItemInterview,
    ]);
    expect(candidatesIn(r).interviews).toHaveLength(1);
  });
});

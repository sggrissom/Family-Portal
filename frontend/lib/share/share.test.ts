import { describe, expect, it } from "vitest";
import * as server from "../../server";
import {
  buildMeasurementShare,
  measurementShareText,
  omitRows,
  shareRowIds,
} from "./measurementShare";
import {
  buildCompetitionShare,
  CompetitionShareOptions,
  competitionShareText,
  looksUnfinished,
  recapCards,
  recapHighlightClipCount,
  recapLinkInput,
} from "./competitionShare";
import { paginate } from "./pagination";
import { layoutBlock, wrap } from "./cardLayout";
import { jpegPagesToPdf } from "./pdf";
import { competitionGroups, measurementBlocks } from "./render";
import { copy } from "../copy";

function person(id: number, name: string, birthday: string, gender = 1): server.Person {
  return {
    id,
    familyId: 7,
    name,
    gender,
    birthday,
    statedBirth: { kind: "day", value: birthday.slice(0, 10) },
    died: false,
    statedDeath: { kind: "unknown", value: "" },
    age: "",
    profilePhotoId: 0,
    profileCropX: 0,
    profileCropY: 0,
    profileCropScale: 0,
    isPregnancy: false,
    relationship: "",
    birthTime: "",
    birthPlace: "",
    extended: false,
  };
}

function growth(id: number, personId: number, value: number, date: string): server.GrowthData {
  return {
    id,
    personId,
    familyId: 7,
    measurementType: server.Height,
    value,
    unit: "in",
    measurementDate: `${date}T00:00:00Z`,
    createdAt: "",
    createdBy: 0,
    recordedBy: "",
  };
}

describe("measurement share", () => {
  const mia = person(1, "Mia", "2016-04-11T00:00:00Z");
  const ben = person(2, "Ben", "2019-08-01T00:00:00Z", 0);
  const latest = growth(10, 1, 30, "2017-04-11");
  const bens = growth(20, 2, 29.5, "2020-08-01");
  const build = () =>
    buildMeasurementShare({
      measurements: [latest],
      person: mia,
      familyMembers: [
        { person: mia, growthData: [latest] },
        { person: ben, growthData: [bens] },
      ],
      relationGroups: new Map([[2, "sibling"]]),
    })!;

  it("carries the value, percentile and family rows in the page's order", () => {
    const share = build();
    const section = share.sections[0];
    expect(share.personName).toBe("Mia");
    expect(share.dateText).toBe("April 11, 2017");
    expect(section.label).toBe("Height");
    expect(section.value).toBe("30 in");
    expect(section.rows.map(row => row.heading)).toEqual(["Percentile", "Ben"]);
    const benRow = section.rows[1];
    expect(benRow.group).toBe("Siblings");
    expect(benRow.lines[0]).toEqual({
      title: "At 12 mo old: 29.5 in",
      detail: "Mia was 0.5 in taller at this age",
    });
  });

  it("names the person instead of “you”, so the card reads on its own", () => {
    expect(measurementShareText(build())).not.toMatch(/\byou\b/);
  });

  it("leaves out birth dates", () => {
    expect(measurementShareText(build())).not.toContain("2016");
  });

  it("drops omitted rows from the card and the text alike", () => {
    const share = build();
    const benId = share.sections[0].rows[1].id;
    const shown = omitRows(share, new Set([benId]));
    expect(shareRowIds(shown)).toEqual([`10-percentile`]);
    expect(measurementShareText(shown)).not.toContain("Ben");
    expect(measurementShareText(shown)).not.toContain("Siblings");
    const blocks = measurementBlocks(shown).flatMap(block => block.lines.map(line => line.text));
    expect(blocks.join("\n")).not.toContain("Ben");

    const bare = omitRows(share, new Set(shareRowIds(share)));
    expect(measurementShareText(bare)).toBe("Mia · April 11, 2017 · Age 12 mo\n\nHeight: 30 in");
  });
});

describe("competition share", () => {
  const event: server.Event = {
    noncompetitive: false,
    id: 3,
    seasonId: 1,
    familyId: 7,
    name: "Nuvo Nashville",
    host: "Nuvo",
    location: "Nashville, TN",
    startDate: "2025-11-08T00:00:00Z",
    endDate: "2025-11-08T00:00:00Z",
    notes: "Hotel is the Marriott",
    createdAt: "",
  };
  const summary: server.EventSummary = {
    noncompetitive: false,
    id: 3,
    name: event.name,
    host: event.host,
    location: event.location,
    startDate: event.startDate,
    endDate: event.endDate,
  };
  const entry = (id: number, name: string, format: string): server.Entry => ({
    id,
    seasonId: 1,
    familyId: 7,
    name,
    format,
    style: "Jazz",
    division: "Junior",
    level: "",
    notes: "",
    createdAt: "",
  });
  const group = entry(1, "Rise Up", "group");
  const solo = entry(2, "Firework", "solo");
  const unrecorded = entry(4, "Tap Trio", "trio");
  const result = (
    id: number,
    kind: string,
    label: string,
    fields: Partial<server.Result> = {}
  ): server.Result => ({
    id,
    appearanceId: 0,
    familyId: 7,
    kind,
    label,
    rank: null,
    outOf: null,
    category: "",
    score: null,
    personId: null,
    notes: "",
    sortOrder: 0,
    createdAt: "",
    ...fields,
  });
  const appearance = (id: number, entryId: number, notes = ""): server.Appearance => ({
    id,
    eventId: 3,
    entryId,
    familyId: 7,
    occurredAt: "0001-01-01T00:00:00Z",
    notes,
    createdAt: "",
    round: "",
    opponent: "",
    outcome: "",
    scoreFor: null,
    scoreAgainst: null,
    revision: 1,
  });
  const appearances = (soloResults?: server.Result[]): server.AppearanceDetail[] => [
    {
      appearance: appearance(11, 2, "Fell on the turn"),
      results: soloResults ?? [
        result(22, "adjudication", "Platinum", { notes: "Judge 2 loved it" }),
        result(21, "placement", "", { rank: 1, outOf: 14 }),
      ],
      photoIds: [],
      media: [],
      entry: solo,
      event: summary,
    },
    {
      appearance: appearance(10, 1),
      results: [
        result(20, "adjudication", "High Gold"),
        result(23, "award", "Judges' Choice", { category: "Technique", personId: 5 }),
      ],
      photoIds: [],
      media: [],
      entry: group,
      event: summary,
    },
  ];
  const input = (details = appearances()) => ({
    event,
    seasonName: "2025-26 Season",
    entries: [
      { entry: group, roles: {}, personIds: [5, 6] },
      { entry: solo, roles: {}, personIds: [5] },
      { entry: unrecorded, roles: {}, personIds: [] },
    ],
    appearances: details,
    eventMedia: [] as server.MediaRef[],
    people: [person(5, "Clara", ""), person(6, "Ada", "")],
  });
  const options = {
    omitted: new Set<number>(),
    showsNames: false,
    isSnapshot: false,
    unpicked: new Set<string>(),
  };
  const build = (overrides: Partial<typeof options> = {}) =>
    buildCompetitionShare(input(), { ...options, ...overrides }, "Nov 21, 2026");

  it("keeps the page's routine order and leaves out routines with nothing recorded", () => {
    expect(recapCards(input()).map(card => card.entry.name)).toEqual(["Firework", "Rise Up"]);
    const share = build();
    expect(share.routines.map(r => r.name)).toEqual(["Firework", "Rise Up"]);
    expect(share.routines[0].performances[0].results.map(r => r.text)).toEqual([
      "1st of 14",
      "Platinum",
    ]);
    expect(share.place).toBe("Nashville, TN · Nuvo");
  });

  it("drops an omitted routine from the recap, its text and its blocks", () => {
    const share = build({ omitted: new Set([2]) });
    expect(share.routines.map(r => r.name)).toEqual(["Rise Up"]);
    expect(competitionShareText(share)).not.toContain("Firework");
    expect(competitionGroups(share)).toHaveLength(2);
  });

  it("keeps names out unless asked, while a dancer's own award still reads as one", () => {
    const hidden = build();
    const award = hidden.routines[1].performances[0].results[1];
    expect(award.detail).toBe(`Technique · ${copy.share.individual}`);
    expect(hidden.routines[1].roster).toBeNull();
    expect(competitionShareText(hidden)).not.toContain("Clara");

    const shown = build({ showsNames: true });
    expect(shown.routines[1].roster).toBe("Clara, Ada");
    expect(shown.routines[1].performances[0].results[1].detail).toBe("Technique · Clara");
  });

  it("never includes notes", () => {
    const text = competitionShareText(build({ showsNames: true }));
    expect(text).not.toContain("Marriott");
    expect(text).not.toContain("Fell on the turn");
    expect(text).not.toContain("Judge 2");
  });

  it("labels a snapshot with the day it was shared", () => {
    expect(build({ isSnapshot: true }).snapshotLabel).toBe(copy.share.asOf("Nov 21, 2026"));
    expect(build().snapshotLabel).toBeNull();
  });

  it("starts as a snapshot while the event is on or a performance is blank", () => {
    expect(looksUnfinished(event, appearances(), "2025-12-01")).toBe(false);
    expect(looksUnfinished(event, appearances(), "2025-11-08")).toBe(true);
    expect(looksUnfinished(event, appearances([]), "2025-12-01")).toBe(true);
    expect(looksUnfinished({ ...event, noncompetitive: true }, appearances([]), "2025-12-01")).toBe(
      false
    );
  });

  it("puts every included result in the attachment's blocks, the last routine's award too", () => {
    const text = competitionGroups(build())
      .flat()
      .flatMap(block => block.lines.map(line => line.text))
      .join("\n");
    expect(text).toContain("• Judges' Choice");
    expect(text).toContain("• 1st of 14");
  });

  it("sends a recap link only the sender's choices and ids, with each performance's revision", () => {
    const details = appearances();
    details[1].appearance.revision = 4;
    const choose = (overrides: Partial<CompetitionShareOptions>) =>
      recapLinkInput(
        buildCompetitionShare(
          input(details),
          { ...options, omitted: new Set([2]), ...overrides },
          "Nov 21, 2026"
        ),
        details
      );
    expect(choose({})).toEqual({
      introduction: "",
      showsNames: false,
      isSnapshot: false,
      routines: [
        {
          entryId: 1,
          performances: [{ appearanceId: 10, revision: 4, mediaIds: [] }],
        },
      ],
      mediaIds: [],
      previewMediaId: 0,
      previewClipId: 0,
      groupBy: "",
      sortByPlacement: false,
      coverFocus: null,
      includesShowHighlights: false,
      highlightPersonIds: [],
      showsPortraits: false,
      allowsDownloads: false,
    });
    const shown = choose({ showsNames: true, isSnapshot: true });
    expect([shown.showsNames, shown.isSnapshot]).toEqual([true, true]);
    expect(JSON.stringify(shown)).not.toContain("Clara");
  });

  const media = (id: number, mediaKind: number, status = 0): server.MediaRef => ({
    id,
    mediaKind,
    status,
  });
  const withMedia = () => {
    const details = appearances();
    details[0].media = [
      media(31, server.MediaPhoto),
      media(32, server.MediaVideo),
      media(33, server.MediaPhoto, 1),
      media(34, server.MediaPhoto, 2),
      media(35, server.MediaVideo, 1),
      media(36, server.MediaVideo, 2),
    ];
    details[0].photoIds = [31, 32, 33, 34, 35, 36];
    return details;
  };

  it("ticks every photo and video on each included performance by default, leaving failed ones out", () => {
    const share = buildCompetitionShare(input(withMedia()), options, "Nov 21, 2026");
    expect(share.routines[0].performances[0].media).toEqual([
      { key: "11:31", id: 31, kind: "photo", included: true },
      { key: "11:32", id: 32, kind: "video", included: true },
      { key: "11:33", id: 33, kind: "photo", included: true },
      { key: "11:35", id: 35, kind: "video", included: true },
    ]);
    expect(share.routines[1].performances[0].media).toEqual([]);
    const sent = recapLinkInput(share, withMedia());
    expect(sent.routines.map(r => r.performances[0].mediaIds)).toEqual([[31, 32, 33, 35], []]);
  });

  it("keeps unticked media listed but leaves it out of the link", () => {
    const share = buildCompetitionShare(
      input(withMedia()),
      { ...options, unpicked: new Set(["11:31", "11:35"]) },
      "Nov 21, 2026"
    );
    expect(share.routines[0].performances[0].media).toEqual([
      { key: "11:31", id: 31, kind: "photo", included: false },
      { key: "11:32", id: 32, kind: "video", included: true },
      { key: "11:33", id: 33, kind: "photo", included: true },
      { key: "11:35", id: 35, kind: "video", included: false },
    ]);
    expect(recapLinkInput(share, withMedia()).routines[0].performances[0].mediaIds).toEqual([
      32, 33,
    ]);
  });

  const clip = (
    id: number,
    videoId: number,
    fields: Partial<server.VideoClip> = {}
  ): server.VideoClip => ({
    id,
    familyId: 7,
    sourceImageId: videoId,
    startMs: 1000,
    endMs: 4000,
    posterMs: 2000,
    title: "",
    createdBy: 1,
    createdAt: "",
    updatedAt: "",
    revision: 1,
    personIds: [],
    people: [],
    createdByName: "",
    thumbUrl: `/api/photo/${videoId}/clip/${id}/2000`,
    unplayable: false,
    posterFocus: null,
    ...fields,
  });
  const set = (personId: number, name: string, clips: server.VideoClip[]) => ({
    personId,
    name,
    revision: clips.length ? 1 : 0,
    clips,
  });
  const highlights = (
    show: server.VideoClip[],
    people: server.EventHighlightSet[] = []
  ): server.EventHighlightsResponse => ({
    eventId: 3,
    show: set(0, "", show),
    people,
    clips: [],
  });
  const song = clip(71, 32, { title: "Song" });
  const soloClip = clip(73, 35, { title: "Solo" });
  const bows = clip(74, 32, { title: "Bows", thumbUrl: "" });
  const curated = highlights([song, bows], [set(6, "Ada", []), set(5, "Clara", [soloClip, song])]);
  const shareOf = (
    overrides: Partial<CompetitionShareOptions> = {},
    sets: server.EventHighlightsResponse | null = curated
  ) =>
    buildCompetitionShare(
      { ...input(withMedia()), highlights: sets },
      { ...options, showsNames: true, ...overrides },
      "Nov 21, 2026"
    );

  it("lists the show's and each cast member's highlights with their clip counts, ticking the ones with clips", () => {
    expect(shareOf().highlightSets).toEqual([
      { personId: 0, name: "", count: 2, included: true },
      { personId: 6, name: "Ada", count: 0, included: false },
      { personId: 5, name: "Clara", count: 2, included: true },
    ]);
    expect(
      shareOf({ highlightSelections: new Map([[0, false]]) }).highlightSets.map(s => s.included)
    ).toEqual([false, false, true]);
    expect(recapHighlightClipCount(shareOf())).toBe(3);
    expect(recapHighlightClipCount(shareOf({ highlightSelections: new Map([[5, false]]) }))).toBe(
      2
    );
  });

  it("shares the whole personal set when opted in to clips from omitted routines", () => {
    expect(shareOf({ omitted: new Set([1]) }).highlightSets).toEqual([
      { personId: 0, name: "", count: 2, included: true },
      { personId: 5, name: "Clara", count: 2, included: true },
    ]);
    const omitted = new Set([2]);
    const groupOnly = shareOf({ omitted });
    expect(groupOnly.highlightSets).toEqual([
      { personId: 0, name: "", count: 0, included: false },
      { personId: 6, name: "Ada", count: 0, included: false },
      {
        personId: 5,
        name: "Clara",
        count: 2,
        included: false,
        hasClipsFromOmittedRoutines: true,
      },
    ]);
    expect(recapHighlightClipCount(groupOnly)).toBe(0);
    const withClara = shareOf({ omitted, highlightSelections: new Map([[5, true]]) });
    expect(recapHighlightClipCount(withClara)).toBe(2);
    expect(recapLinkInput(withClara, withMedia())).toMatchObject({
      includesShowHighlights: false,
      highlightPersonIds: [5],
    });
  });

  it("offers only the show's highlights when names are hidden", () => {
    expect(shareOf({ showsNames: false }).highlightSets).toEqual([
      { personId: 0, name: "", count: 2, included: true },
    ]);
    expect(shareOf({}, null).highlightSets).toEqual([
      { personId: 0, name: "", count: 0, included: false },
    ]);
  });

  it("sends which highlights to include instead of clips", () => {
    const sent = (overrides: Partial<CompetitionShareOptions> = {}) =>
      recapLinkInput(shareOf(overrides), withMedia());
    expect(sent()).toMatchObject({ includesShowHighlights: true, highlightPersonIds: [5] });
    expect(
      sent({
        highlightSelections: new Map([
          [0, false],
          [5, false],
        ]),
      })
    ).toMatchObject({
      includesShowHighlights: false,
      highlightPersonIds: [],
    });
    expect(sent({ showsNames: false })).toMatchObject({
      includesShowHighlights: true,
      highlightPersonIds: [],
    });
    expect(sent()).not.toHaveProperty("featuredClipId");
    expect(sent()).not.toHaveProperty("clipOrder");
  });

  it("sends portraits and cover framing only within what the link shares", () => {
    const share = shareOf();
    const presentation = {
      showsPortraits: true,
      allowsDownloads: true,
      coverFocus: { x: 0.2, y: 0.1 },
    };
    const sent = recapLinkInput(share, withMedia(), undefined, presentation);
    expect(sent.showsPortraits).toBe(true);
    expect(sent.allowsDownloads).toBe(true);
    expect(sent.coverFocus).toBe(share.preview ? presentation.coverFocus : null);

    const nameless = recapLinkInput(
      { ...share, showsNames: false },
      withMedia(),
      undefined,
      presentation
    );
    expect(nameless.showsPortraits).toBe(false);
    expect(nameless.allowsDownloads).toBe(true);
    const coverless = recapLinkInput(
      { ...share, preview: null },
      withMedia(),
      undefined,
      presentation
    );
    expect(coverless.coverFocus).toBeNull();
  });
  const eventMedia = [
    media(41, server.MediaPhoto),
    media(42, server.MediaVideo),
    media(43, server.MediaPhoto, 2),
    media(44, server.MediaPhoto),
  ];

  it("ticks the event's own photos and videos by default and sends them with the link", () => {
    const share = buildCompetitionShare({ ...input(), eventMedia }, options, "Nov 21, 2026");
    expect(share.media).toEqual([
      { key: "event:41", id: 41, kind: "photo", included: true },
      { key: "event:42", id: 42, kind: "video", included: true },
      { key: "event:44", id: 44, kind: "photo", included: true },
    ]);
    expect(recapLinkInput(share, appearances()).mediaIds).toEqual([41, 42, 44]);
  });

  it("keeps unticked event media listed but leaves it out of the link", () => {
    const share = buildCompetitionShare(
      { ...input(), eventMedia },
      { ...options, unpicked: new Set(["event:41", "event:42"]) },
      "Nov 21, 2026"
    );
    expect(share.media).toEqual([
      { key: "event:41", id: 41, kind: "photo", included: false },
      { key: "event:42", id: 42, kind: "video", included: false },
      { key: "event:44", id: 44, kind: "photo", included: true },
    ]);
    expect(recapLinkInput(share, appearances()).mediaIds).toEqual([44]);
  });

  const previewOf = (
    eventItems: server.MediaRef[],
    details: server.AppearanceDetail[],
    overrides: Partial<CompetitionShareOptions> = {}
  ) => {
    const share = buildCompetitionShare(
      { ...input(details), eventMedia: eventItems },
      { ...options, ...overrides },
      "Nov 21, 2026"
    );
    return recapLinkInput(share, details).previewMediaId;
  };

  it("previews the first included photo, the event's before the performances'", () => {
    expect(previewOf([], withMedia())).toBe(31);
    expect(previewOf(eventMedia, withMedia())).toBe(41);
    expect(
      previewOf(eventMedia, withMedia(), { unpicked: new Set(["event:41", "event:44"]) })
    ).toBe(31);
    expect(previewOf([], withMedia(), { unpicked: new Set(["11:31"]) })).toBe(33);
  });

  it("falls back to the first included ready video when no photo is included", () => {
    const details = appearances();
    details[0].media = [media(35, server.MediaVideo, 1), media(32, server.MediaVideo)];
    expect(previewOf([media(42, server.MediaVideo, 1)], details)).toBe(32);
    expect(previewOf([], withMedia(), { unpicked: new Set(["11:31", "11:33"]) })).toBe(32);
  });

  it("has no preview picture when nothing included could be one", () => {
    const details = appearances();
    details[0].media = [media(35, server.MediaVideo, 1), media(34, server.MediaPhoto, 2)];
    expect(previewOf([], details)).toBe(0);
    expect(previewOf([], appearances())).toBe(0);
    expect(previewOf([], withMedia(), { unpicked: new Set(["11:31", "11:32", "11:33"]) })).toBe(0);
  });

  it("previews the chosen picture, or none when the sender picks No image", () => {
    expect(previewOf(eventMedia, withMedia(), { preview: "11:32" })).toBe(32);
    expect(previewOf(eventMedia, withMedia(), { preview: "none" })).toBe(0);
  });

  it("goes back to the default when the chosen picture can't be the preview", () => {
    expect(
      previewOf(eventMedia, withMedia(), { preview: "11:32", unpicked: new Set(["11:32"]) })
    ).toBe(41);
    expect(previewOf(eventMedia, withMedia(), { preview: "11:35" })).toBe(41);
  });

  it("offers every included photo and ready video as a preview picture, in link order", () => {
    const share = buildCompetitionShare(
      { ...input(withMedia()), eventMedia },
      { ...options, unpicked: new Set(["event:44"]) },
      "Nov 21, 2026"
    );
    expect(share.previewChoices.map(item => item.id)).toEqual([41, 42, 31, 32, 33]);
  });

  it("ticks the same picture on the event and a performance separately", () => {
    const details = appearances();
    details[0].media = [media(41, server.MediaPhoto)];
    const share = buildCompetitionShare(
      { ...input(details), eventMedia: [media(41, server.MediaPhoto)] },
      { ...options, unpicked: new Set(["event:41"]) },
      "Nov 21, 2026"
    );
    expect(share.media.map(item => item.included)).toEqual([false]);
    expect(share.routines[0].performances[0].media.map(item => item.included)).toEqual([true]);
    const sent = recapLinkInput(share, details);
    expect(sent.mediaIds).toEqual([]);
    expect(sent.routines[0].performances[0].mediaIds).toEqual([41]);
  });

  it("offers a picture on the event and a performance as two preview choices, one chosen", () => {
    const details = appearances();
    details[0].media = [media(41, server.MediaPhoto)];
    const share = buildCompetitionShare(
      { ...input(details), eventMedia: [media(41, server.MediaPhoto)] },
      { ...options, preview: "11:41" },
      "Nov 21, 2026"
    );
    expect(share.previewChoices.map(item => item.key)).toEqual(["event:41", "11:41"]);
    expect(share.preview?.key).toBe("11:41");
    expect(recapLinkInput(share, details).previewMediaId).toBe(41);
  });

  it("offers poster clips of the ticked highlights as cover choices, after the photos and videos", () => {
    const choicesOf = (overrides: Partial<CompetitionShareOptions> = {}) =>
      shareOf(overrides).previewChoices.map(item => [item.key, item.thumbUrl]);
    expect(choicesOf()).toEqual([
      ["11:31", "/api/photo/31/thumb"],
      ["11:32", "/api/photo/32/thumb"],
      ["11:33", "/api/photo/33/thumb"],
      ["clip:71", "/api/photo/32/clip/71/2000"],
    ]);
    expect(
      choicesOf({
        highlightSelections: new Map([
          [0, false],
          [5, false],
        ]),
      }).map(([key]) => key)
    ).not.toContain("clip:71");
  });

  it("offers a clip of a ready video from a cast member's highlights as a cover", () => {
    const ready = withMedia();
    ready[0].media = [
      ...(ready[0].media ?? []).filter(m => m.id !== 35),
      media(35, server.MediaVideo),
    ];
    const share = buildCompetitionShare(
      { ...input(ready), highlights: curated },
      { ...options, showsNames: true },
      "Nov 21, 2026"
    );
    expect(share.previewChoices.map(item => item.key)).toContain("clip:73");
    const nameless = buildCompetitionShare(
      { ...input(ready), highlights: curated },
      { ...options, showsNames: false },
      "Nov 21, 2026"
    );
    expect(nameless.previewChoices.map(item => item.key)).not.toContain("clip:73");
  });

  it("sends a chosen clip poster as the cover instead of a photo or video", () => {
    const choose = (preview: string, unpicked: string[] = [], excluded: number[] = []) =>
      recapLinkInput(
        shareOf({
          preview,
          unpicked: new Set(unpicked),
          highlightSelections: new Map(excluded.map(id => [id, false])),
        }),
        withMedia()
      );
    expect(choose("clip:71")).toMatchObject({ previewMediaId: 0, previewClipId: 71 });
    expect(choose("11:31")).toMatchObject({ previewMediaId: 31, previewClipId: 0 });
    expect(choose("none")).toMatchObject({ previewMediaId: 0, previewClipId: 0 });
    expect(choose("clip:71", [], [0, 5])).toMatchObject({ previewMediaId: 31, previewClipId: 0 });
    expect(choose("default", ["11:31", "11:32", "11:33", "11:35"])).toMatchObject({
      previewMediaId: 0,
      previewClipId: 71,
    });
  });
});

describe("pagination", () => {
  it("keeps routines that fit together", () => {
    expect(paginate([[100], [200], [200]], 700, 10)).toEqual([
      [
        { group: 0, item: 0 },
        { group: 1, item: 0 },
        { group: 2, item: 0 },
      ],
    ]);
  });

  it("starts a routine that would straddle a break on the next page", () => {
    expect(paginate([[100], [300, 200], [150, 150]], 700, 10)).toEqual([
      [
        { group: 0, item: 0 },
        { group: 1, item: 0 },
        { group: 1, item: 1 },
      ],
      [
        { group: 2, item: 0 },
        { group: 2, item: 1 },
      ],
    ]);
  });

  it("runs a routine taller than a page on, a performance at a time", () => {
    expect(paginate([[100], [400, 400, 400]], 700, 10)).toEqual([
      [
        { group: 0, item: 0 },
        { group: 1, item: 0 },
      ],
      [{ group: 1, item: 1 }],
      [{ group: 1, item: 2 }],
    ]);
  });

  it("places every block exactly once, in order", () => {
    const groups = [[80], [900], [120, 60], [700], [10, 10, 10]];
    const placed = paginate(groups, 700, 16).flat();
    const expected = groups.flatMap((items, group) => items.map((_, item) => ({ group, item })));
    expect(placed).toEqual(expected);
  });
});

describe("card layout", () => {
  const measure = (text: string) => text.length * 10;

  it("wraps on words, and breaks a word only when it is wider than a row", () => {
    expect(wrap("one two three", 70, "", measure)).toEqual(["one two", "three"]);
    expect(wrap("abcdefghij", 40, "", measure)).toEqual(["abcd", "efgh", "ij"]);
    expect(wrap("", 40, "", measure)).toEqual([""]);
  });

  it("measures a block's height from its wrapped rows and padding", () => {
    const laid = layoutBlock(
      { padding: 10, lines: [{ text: "one two three", size: 10 }] },
      90,
      measure
    );
    expect(laid.lines[0].rows).toEqual(["one two", "three"]);
    expect(laid.height).toBe(10 * 2 + 13 * 2);
  });
});

describe("pdf", () => {
  it("writes an xref whose offsets point at each object", () => {
    const jpeg = new Uint8Array([0xff, 0xd8, 0x00, 0x01, 0xff, 0xd9]);
    const bytes = jpegPagesToPdf([
      { jpeg, widthPx: 10, heightPx: 12 },
      { jpeg, widthPx: 10, heightPx: 12 },
    ]);
    const text = new TextDecoder("latin1").decode(bytes);
    expect(text.startsWith("%PDF-1.4")).toBe(true);
    expect(text).toContain("/Count 2");

    const startxref = Number(text.match(/startxref\n(\d+)/)![1]);
    expect(text.slice(startxref, startxref + 4)).toBe("xref");
    const entries = text
      .slice(startxref)
      .split("\n")
      .slice(3)
      .filter(line => / n $/.test(line));
    expect(entries).toHaveLength(8);
    entries.forEach((line, i) => {
      const offset = Number(line.slice(0, 10));
      expect(text.slice(offset, offset + `${i + 1} 0 obj`.length)).toBe(`${i + 1} 0 obj`);
    });
  });
});

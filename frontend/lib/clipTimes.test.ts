import { describe, expect, it } from "vitest";
import {
  choosePoster,
  clipLabel,
  clipTime,
  clipLastSeconds,
  clipLengthMs,
  defaultPosterMs,
  keepPosterInside,
  nudge,
  seedClip,
  setBoundary,
  toClipMs,
  toVideoMs,
  videoDeleteWarning,
  thumbPending,
  clipPeopleText,
  toggleClipPerson,
} from "./clipTimes";

describe("seedClip", () => {
  it("starts at the playhead and runs ten seconds ahead", () => {
    expect(seedClip(24_000, 120_000)).toEqual({ startMs: 24_000, endMs: 34_000 });
  });

  it("runs only to the end when fewer than ten seconds remain", () => {
    expect(seedClip(115_000, 120_000)).toEqual({ startMs: 115_000, endMs: 120_000 });
  });

  it("takes the last ten seconds when the playhead is at the end", () => {
    expect(seedClip(120_000, 120_000)).toEqual({ startMs: 110_000, endMs: 120_000 });
    expect(seedClip(119_800, 120_000)).toEqual({ startMs: 110_000, endMs: 120_000 });
  });

  it("covers a whole video shorter than ten seconds", () => {
    expect(seedClip(0, 6_000)).toEqual({ startMs: 0, endMs: 6_000 });
    expect(seedClip(6_000, 6_000)).toEqual({ startMs: 0, endMs: 6_000 });
  });

  it("starts at zero from the start of a video", () => {
    expect(seedClip(0, 120_000)).toEqual({ startMs: 0, endMs: 10_000 });
  });

  it("rounds a fractional playhead to whole milliseconds", () => {
    expect(seedClip(24_000.6, 120_000)).toEqual({ startMs: 24_001, endMs: 34_001 });
  });

  it("offers nothing for a video shorter than the minimum clip", () => {
    expect(seedClip(0, 400)).toBeNull();
  });
});

describe("clipLastSeconds", () => {
  it("ends at the playhead and starts ten seconds before", () => {
    expect(clipLastSeconds(30_000)).toEqual({ startMs: 20_000, endMs: 30_000 });
  });

  it("starts at zero when fewer than ten seconds have played", () => {
    expect(clipLastSeconds(4_000)).toEqual({ startMs: 0, endMs: 4_000 });
  });

  it("is unavailable at zero and while too little has played for a clip", () => {
    expect(clipLastSeconds(0)).toBeNull();
    expect(clipLastSeconds(499)).toBeNull();
    expect(clipLastSeconds(500)).toEqual({ startMs: 0, endMs: 500 });
  });
});

describe("clip time and video time", () => {
  const clip = { startMs: 24_000, endMs: 29_000 };

  it("shows a five-second clip as 0:00 to 0:05", () => {
    expect(clipLengthMs(clip)).toBe(5_000);
    expect(toClipMs(clip, 24_000)).toBe(0);
    expect(toClipMs(clip, 29_000)).toBe(5_000);
  });

  it("adds the start offset to reach video time", () => {
    expect(toVideoMs(clip, 0)).toBe(24_000);
    expect(toVideoMs(clip, 2_500)).toBe(26_500);
  });

  it("keeps both directions inside the clip", () => {
    expect(toVideoMs(clip, -1_000)).toBe(24_000);
    expect(toVideoMs(clip, 9_000)).toBe(29_000);
    expect(toClipMs(clip, 10_000)).toBe(0);
    expect(toClipMs(clip, 60_000)).toBe(5_000);
  });
});

describe("clipLabel", () => {
  it("uses the title when there is one", () => {
    expect(clipLabel({ title: "  The joke ", startMs: 24_000, endMs: 29_000 })).toBe("The joke");
  });

  it("falls back to the clip's time range", () => {
    expect(clipLabel({ title: "", startMs: 24_000, endMs: 29_000 })).toBe("0:24–0:29");
    expect(clipLabel({ title: "   ", startMs: 65_000, endMs: 3_725_000 })).toBe("1:05–1:02:05");
  });
});

describe("poster frame", () => {
  it("defaults to the middle of the clip", () => {
    expect(defaultPosterMs({ startMs: 24_000, endMs: 29_000 })).toBe(26_500);
    expect(defaultPosterMs({ startMs: 0, endMs: 501 })).toBe(250);
  });

  it("stays put while it is inside the clip", () => {
    const clip = { startMs: 24_000, endMs: 29_000 };
    expect(keepPosterInside(clip, 24_000)).toBe(24_000);
    expect(keepPosterInside(clip, 28_999)).toBe(28_999);
  });

  it("resets to the new middle when a trim leaves it outside", () => {
    expect(keepPosterInside({ startMs: 25_000, endMs: 29_000 }, 24_500)).toBe(27_000);
    expect(keepPosterInside({ startMs: 24_000, endMs: 26_000 }, 26_000)).toBe(25_000);
  });
});

describe("moving a boundary", () => {
  const clip = { startMs: 24_000, endMs: 29_000 };
  const duration = 120_000;

  it("nudges either boundary by a tenth of a second", () => {
    expect(nudge(clip, "start", -1, duration)).toEqual({ startMs: 23_900, endMs: 29_000 });
    expect(nudge(clip, "start", 1, duration)).toEqual({ startMs: 24_100, endMs: 29_000 });
    expect(nudge(clip, "end", 1, duration)).toEqual({ startMs: 24_000, endMs: 29_100 });
    expect(nudge(clip, "end", -1, duration)).toEqual({ startMs: 24_000, endMs: 28_900 });
  });

  it("stops at half a second long", () => {
    const short = { startMs: 24_000, endMs: 24_550 };
    expect(nudge(short, "start", 1, duration)).toEqual({ startMs: 24_050, endMs: 24_550 });
    expect(nudge(short, "end", -1, duration)).toEqual({ startMs: 24_000, endMs: 24_500 });
    const atMinimum = { startMs: 24_000, endMs: 24_500 };
    expect(nudge(atMinimum, "start", 1, duration)).toEqual(atMinimum);
    expect(nudge(atMinimum, "end", -1, duration)).toEqual(atMinimum);
  });

  it("stops at both ends of the video", () => {
    expect(nudge({ startMs: 50, endMs: 5_000 }, "start", -1, duration)).toEqual({
      startMs: 0,
      endMs: 5_000,
    });
    expect(nudge({ startMs: 110_000, endMs: 119_950 }, "end", 1, duration)).toEqual({
      startMs: 110_000,
      endMs: 120_000,
    });
  });

  it("sets a boundary at the playhead, held inside the video and the minimum", () => {
    expect(setBoundary(clip, "start", 20_000.4, duration)).toEqual({
      startMs: 20_000,
      endMs: 29_000,
    });
    expect(setBoundary(clip, "end", 40_000, duration)).toEqual({ startMs: 24_000, endMs: 40_000 });
    expect(setBoundary(clip, "start", 35_000, duration)).toEqual({
      startMs: 28_500,
      endMs: 29_000,
    });
    expect(setBoundary(clip, "end", 1_000, duration)).toEqual({ startMs: 24_000, endMs: 24_500 });
    expect(setBoundary(clip, "end", 500_000, duration)).toEqual({
      startMs: 24_000,
      endMs: 120_000,
    });
  });
});

describe("choosing the poster frame", () => {
  const clip = { startMs: 4_000, endMs: 6_000 };

  it("takes the chosen moment inside the clip", () => {
    expect(choosePoster(clip, 5_250.4)).toBe(5_250);
  });

  it("keeps a choice before the start or at the end inside the clip", () => {
    expect(choosePoster(clip, 1_000)).toBe(4_000);
    expect(choosePoster(clip, 6_000)).toBe(5_999);
    expect(choosePoster(clip, 9_000)).toBe(5_999);
  });
});

describe("clipTime", () => {
  it("shows tenths of a second so a nudge is visible", () => {
    expect(clipTime(0)).toBe("0:00.0");
    expect(clipTime(24_300)).toBe("0:24.3");
    expect(clipTime(24_400)).toBe("0:24.4");
    expect(clipTime(65_000)).toBe("1:05.0");
  });

  it("rounds to the nearest tenth without showing 60 seconds", () => {
    expect(clipTime(24_349)).toBe("0:24.3");
    expect(clipTime(24_350)).toBe("0:24.4");
    expect(clipTime(59_960)).toBe("1:00.0");
  });

  it("adds hours for long videos", () => {
    expect(clipTime(3_725_100)).toBe("1:02:05.1");
  });
});

describe("deleting a video", () => {
  it("says nothing extra when it has no clips", () => {
    expect(videoDeleteWarning("Party", 0)).toBe(
      'Are you sure you want to delete "Party"? This action cannot be undone.'
    );
  });

  it("counts the clips that go with it", () => {
    expect(videoDeleteWarning("Party", 1)).toBe(
      'Are you sure you want to delete "Party"? Its 1 clip will be deleted too. This action cannot be undone.'
    );
    expect(videoDeleteWarning("Party", 3)).toBe(
      'Are you sure you want to delete "Party"? Its 3 clips will be deleted too. This action cannot be undone.'
    );
  });
});

describe("thumbPending", () => {
  const clip = { posterMs: 4200, unplayable: false };

  it("waits for a thumbnail that hasn't been made", () => {
    expect(thumbPending({ ...clip, thumbUrl: "" })).toBe(true);
  });

  it("waits for a thumbnail made at an old poster time", () => {
    expect(thumbPending({ ...clip, thumbUrl: "/api/photo/9/clip/4/5000" })).toBe(true);
  });

  it("is done once the thumbnail matches the poster", () => {
    expect(thumbPending({ ...clip, thumbUrl: "/api/photo/9/clip/4/4200" })).toBe(false);
  });

  it("doesn't wait on an unplayable clip", () => {
    expect(thumbPending({ ...clip, thumbUrl: "", unplayable: true })).toBe(false);
  });
});

describe("clipPeopleText", () => {
  it("names everyone in the clip in the order they were tagged", () => {
    expect(
      clipPeopleText({
        people: [
          { id: 2, name: "Ben" },
          { id: 1, name: "Ava" },
        ],
      })
    ).toBe("Ben, Ava");
  });

  it("is empty for an untagged clip", () => {
    expect(clipPeopleText({ people: [] })).toBe("");
    expect(clipPeopleText({ people: null })).toBe("");
  });
});

describe("toggleClipPerson", () => {
  it("adds a person who isn't tagged and removes one who is", () => {
    expect(toggleClipPerson([3], 5)).toEqual([3, 5]);
    expect(toggleClipPerson([3, 5], 3)).toEqual([5]);
  });
});

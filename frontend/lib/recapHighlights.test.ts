import { describe, expect, it } from "vitest";
import type * as server from "../server";
import {
  cropWindow,
  defaultFocus,
  featuredHighlight,
  focusPosition,
  highlightPeople,
  readWatched,
  runningTime,
  saveWatched,
  stepPlayable,
  swipeOf,
  tileShape,
  totalMs,
  watchedKey,
  withPerson,
} from "./recapHighlights";

const clip = (
  index: number,
  fields: Partial<server.RecapHighlight> = {}
): server.RecapHighlight => ({
  index,
  url: `/recap/t/media/highlights/${index}`,
  title: "",
  status: "ready",
  names: [],
  durationMs: 0,
  width: 0,
  height: 0,
  focus: null,
  featured: false,
  ...fields,
});

describe("focusPosition", () => {
  it("uses the sender's focus, clamped to the picture", () => {
    expect(focusPosition({ focus: { x: 0.25, y: 0.8 } })).toBe("25% 80%");
    expect(focusPosition({ focus: { x: -1, y: 2 } })).toBe("0% 100%");
  });

  it("anchors portrait shots high and others near the middle when nobody chose", () => {
    expect(focusPosition({ width: 1080, height: 1920 })).toBe("50% 30%");
    expect(focusPosition({ width: 1920, height: 1080 })).toBe("50% 45%");
    expect(focusPosition({})).toBe("50% 45%");
    expect(defaultFocus({ width: 1080, height: 1920 })).toEqual({ x: 0.5, y: 0.3 });
  });
});

describe("featuredHighlight", () => {
  it("fronts the sender's featured clip when it can play", () => {
    expect(featuredHighlight([clip(0), clip(1, { featured: true })])?.index).toBe(1);
  });

  it("falls back to the first clip ready to play, then to the first clip", () => {
    expect(
      featuredHighlight([
        clip(0, { status: "processing" }),
        clip(1, { featured: true, status: "failed" }),
        clip(2),
      ])?.index
    ).toBe(2);
    expect(featuredHighlight([clip(4, { status: "processing" })])?.index).toBe(4);
    expect(featuredHighlight([])).toBeUndefined();
  });

  it("falls back when the person filter leaves the featured clip out", () => {
    const shown = withPerson(
      [clip(0, { featured: true, names: ["Ava"] }), clip(1, { names: ["Theo"] })],
      "Theo"
    );
    expect(featuredHighlight(shown)?.index).toBe(1);
  });
});

describe("people", () => {
  it("lists each named person once, in the order they first appear", () => {
    expect(
      highlightPeople([clip(0, { names: ["Mila"] }), clip(1, { names: ["Ava", "Mila"] }), clip(2)])
    ).toEqual(["Mila", "Ava"]);
  });

  it("keeps a clip under each person in it, and everything with no one chosen", () => {
    const clips = [clip(0, { names: ["Mila"] }), clip(1, { names: ["Ava", "Mila"] }), clip(2)];
    expect(withPerson(clips, "Ava").map(c => c.index)).toEqual([1]);
    expect(withPerson(clips, "Mila").map(c => c.index)).toEqual([0, 1]);
    expect(withPerson(clips, "")).toBe(clips);
  });
});

describe("running time", () => {
  it("adds up clip lengths and reads them in the largest sensible unit", () => {
    expect(totalMs([clip(0, { durationMs: 2500 }), clip(1, { durationMs: 1500 })])).toBe(4000);
    expect(runningTime(4000)).toBe("4 sec");
    expect(runningTime(28 * 9000)).toBe("4 min");
    expect(runningTime(60 * 60_000)).toBe("1 hr");
    expect(runningTime(95 * 60_000)).toBe("1 hr 35 min");
  });
});

describe("tileShape", () => {
  it("goes tall when at least half the clips are portrait", () => {
    const tall = { width: 1080, height: 1920 };
    const wide = { width: 1920, height: 1080 };
    expect(tileShape([tall, tall, wide])).toBe("portrait");
    expect(tileShape([tall, wide])).toBe("portrait");
    expect(tileShape([tall, wide, wide])).toBe("landscape");
    expect(tileShape([{}, {}])).toBe("landscape");
  });
});

describe("stepPlayable", () => {
  const queue = [clip(0), clip(1, { status: "processing" }), clip(2), clip(3)];

  it("steps over clips that aren't ready or were skipped, either way", () => {
    expect(stepPlayable(queue, 1, 1)).toBe(2);
    expect(stepPlayable(queue, 1, -1)).toBe(0);
    expect(stepPlayable(queue, 2, 1, c => c.index === 2)).toBe(3);
  });

  it("says -1 past either end", () => {
    expect(stepPlayable(queue, 4, 1)).toBe(-1);
    expect(stepPlayable(queue, -1, -1)).toBe(-1);
    expect(stepPlayable(queue, 3, 1, () => true)).toBe(-1);
  });
});

describe("watched clips", () => {
  const memory = () => {
    const items = new Map<string, string>();
    return {
      items,
      getItem: (key: string) => items.get(key) ?? null,
      setItem: (key: string, value: string) => void items.set(key, value),
    };
  };
  const token = "0123456789abcdef0123456789abcdef";

  it("remembers watched clips without keeping the link's token", () => {
    const store = memory();
    saveWatched(store, token, new Set([0, 3]));
    expect([...store.items.keys()].join()).not.toContain(token);
    expect([...readWatched(store, token)]).toEqual([0, 3]);
    expect([...readWatched(store, "another-token")]).toEqual([]);
    expect(watchedKey(token)).toBe(watchedKey(token));
  });

  it("reads nothing from missing, broken or unavailable storage", () => {
    const store = memory();
    store.setItem(watchedKey(token), "{not json");
    expect(readWatched(store, token).size).toBe(0);
    store.setItem(watchedKey(token), '[1,"x",2.5,4]');
    expect([...readWatched(store, token)]).toEqual([1, 4]);
    expect(readWatched(null, token).size).toBe(0);
    const throwing = {
      getItem: () => {
        throw new Error("denied");
      },
      setItem: () => {
        throw new Error("denied");
      },
    };
    expect(readWatched(throwing, token).size).toBe(0);
    expect(() => saveWatched(throwing, token, new Set([1]))).not.toThrow();
  });
});

describe("swipeOf", () => {
  it("reads a clear sideways swipe as next or previous and a clear downward one as close", () => {
    expect(swipeOf(-120, 10)).toBe("next");
    expect(swipeOf(120, -10)).toBe("previous");
    expect(swipeOf(10, 160)).toBe("close");
  });

  it("ignores short or diagonal movement and upward swipes", () => {
    expect(swipeOf(-40, 0)).toBeNull();
    expect(swipeOf(-100, 90)).toBeNull();
    expect(swipeOf(0, -200)).toBeNull();
  });
});

describe("cropWindow", () => {
  it("keeps a column of a wide picture in a tall frame, slid by the focus", () => {
    const crop = cropWindow(16 / 9, 4 / 5, { x: 0, y: 0.5 });
    expect(crop.width).toBeCloseTo(0.45);
    expect(crop.left).toBe(0);
    expect(cropWindow(16 / 9, 4 / 5, { x: 1, y: 0.5 }).left).toBeCloseTo(0.55);
  });

  it("keeps a band of a tall picture in a wide frame, slid by the focus", () => {
    const crop = cropWindow(9 / 16, 16 / 10, { x: 0.5, y: 0.3 });
    expect(crop.width).toBe(1);
    expect(crop.height).toBeCloseTo(0.3516, 3);
    expect(crop.top).toBeCloseTo((1 - crop.height) * 0.3);
  });

  it("keeps everything when it can't tell the shapes", () => {
    expect(cropWindow(0, 1, { x: 0.5, y: 0.5 })).toEqual({ left: 0, top: 0, width: 1, height: 1 });
  });
});

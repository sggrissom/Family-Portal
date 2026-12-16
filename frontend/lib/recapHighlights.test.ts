import { describe, expect, it } from "vitest";
import type * as server from "../server";
import {
  cropWindow,
  defaultFocus,
  firstPlayable,
  focusPosition,
  highlightPeople,
  selectedHighlights,
  readWatched,
  runningTime,
  saveWatched,
  stepPlayable,
  swipeOf,
  tileShape,
  totalMs,
  watchedKey,
} from "./recapHighlights";

const clip = (
  index: number,
  fields: Partial<server.RecapHighlight> = {}
): server.RecapHighlight => ({
  index,
  url: `/recap/t/media/highlights/${index}`,
  title: "",
  downloadUrl: "",
  status: "ready",
  names: [],
  durationMs: 0,
  width: 0,
  height: 0,
  focus: null,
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

describe("firstPlayable", () => {
  it("fronts the first clip ready to play, then the first clip", () => {
    expect(
      firstPlayable([clip(0, { status: "processing" }), clip(1, { status: "failed" }), clip(2)])
        ?.index
    ).toBe(2);
    expect(firstPlayable([clip(4, { status: "processing" })])?.index).toBe(4);
    expect(firstPlayable([])).toBeUndefined();
  });
});

describe("selected highlights", () => {
  const show = [clip(0, { names: ["Mila", "Ava"] }), clip(1)];
  const recap = {
    highlights: show,
    peopleHighlights: [
      {
        name: "Ava",
        highlights: [clip(2, { names: ["Ava"] }), clip(0, { names: ["Mila", "Ava"] })],
      },
      { name: "Mila", highlights: [] },
      { name: "Theo", highlights: [clip(3, { names: [] })] },
    ],
  };

  it("lists the people whose highlights the link carries, not who is named on clips", () => {
    expect(highlightPeople(recap)).toEqual(["Ava", "Theo"]);
    expect(highlightPeople({ highlights: show, peopleHighlights: [] })).toEqual([]);
  });

  it("plays the show's highlights unless a person is chosen, then that person's", () => {
    expect(selectedHighlights(recap, "")).toEqual({ person: "", highlights: show });
    expect(selectedHighlights(recap, "Ava").highlights.map(c => c.index)).toEqual([2, 0]);
    expect(selectedHighlights(recap, "Theo").highlights.map(c => c.index)).toEqual([3]);
    expect(selectedHighlights(recap, "Mila")).toEqual({ person: "", highlights: show });
  });

  it("starts with the first person's highlights when the link has none of the show's", () => {
    const peopleOnly = { ...recap, highlights: [] };
    expect(selectedHighlights(peopleOnly, "")).toEqual({
      person: "Ava",
      highlights: recap.peopleHighlights[0].highlights,
    });
    expect(selectedHighlights({ highlights: [], peopleHighlights: [] }, "")).toEqual({
      person: "",
      highlights: [],
    });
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

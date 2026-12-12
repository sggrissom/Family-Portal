import { describe, expect, it } from "vitest";
import {
  loadSequence,
  routeHasSequence,
  saveSequence,
  sequencePosition,
  swipeDirection,
  viewPhotoRoute,
  routeStartSeconds,
  clipRoute,
  routeClipId,
  linkedClipMissing,
} from "./photoSequence";

describe("sequencePosition", () => {
  it("finds neighbours in the middle of the list", () => {
    expect(sequencePosition([5, 9, 3], 9)).toEqual({ index: 1, total: 3, prevId: 5, nextId: 3 });
  });

  it("has no previous at the start and no next at the end", () => {
    expect(sequencePosition([5, 9, 3], 5)).toMatchObject({ prevId: 0, nextId: 9 });
    expect(sequencePosition([5, 9, 3], 3)).toMatchObject({ prevId: 9, nextId: 0 });
  });

  it("is null when the photo isn't in the list", () => {
    expect(sequencePosition([5, 9, 3], 4)).toBeNull();
  });
});

describe("saved sequence", () => {
  it("round-trips through session storage", () => {
    saveSequence({ ids: [1, 2, 3], backRoute: "/photos?people=4" });
    expect(loadSequence()).toEqual({ ids: [1, 2, 3], backRoute: "/photos?people=4" });
  });

  it("ignores a malformed entry", () => {
    sessionStorage.setItem("photoSequence", "{not json");
    expect(loadSequence()).toBeNull();
    sessionStorage.setItem("photoSequence", JSON.stringify({ ids: "1,2" }));
    expect(loadSequence()).toBeNull();
  });
});

describe("viewer route", () => {
  it("marks routes opened from a grid", () => {
    expect(viewPhotoRoute(7, true)).toBe("/view-photo/7?seq=1");
    expect(routeHasSequence("/view-photo/7?seq=1")).toBe(true);
    expect(routeHasSequence(viewPhotoRoute(7, false))).toBe(false);
  });

  it("opens a video at a matched moment", () => {
    expect(viewPhotoRoute(7, true, 42500)).toBe("/view-photo/7?seq=1&t=42");
    expect(viewPhotoRoute(7, false, 0)).toBe("/view-photo/7");
    expect(routeStartSeconds("/view-photo/7?seq=1&t=42")).toBe(42);
    expect(routeStartSeconds("/view-photo/7?t=-3")).toBe(0);
    expect(routeStartSeconds("/view-photo/7?t=abc")).toBe(0);
  });

  it("links straight to a clip", () => {
    expect(clipRoute(7, 31)).toBe("/view-photo/7?clip=31");
    expect(routeClipId(clipRoute(7, 31))).toBe(31);
    expect(routeClipId("/view-photo/7?seq=1&clip=31")).toBe(31);
    expect(routeClipId("/view-photo/7")).toBe(0);
    expect(routeClipId("/view-photo/7?clip=abc")).toBe(0);
    expect(routeClipId("/view-photo/7?clip=-2")).toBe(0);
    expect(routeClipId("/view-photo/7?clip=2.5")).toBe(0);
  });
});

describe("swipeDirection", () => {
  it("swiping right goes back, left goes forward", () => {
    expect(swipeDirection(120, 10)).toBe("prev");
    expect(swipeDirection(-120, 10)).toBe("next");
  });

  it("ignores short or mostly vertical movement", () => {
    expect(swipeDirection(30, 0)).toBeNull();
    expect(swipeDirection(80, 70)).toBeNull();
  });
});

describe("linkedClipMissing", () => {
  it("is missing only when the clip list loaded without the linked clip", () => {
    expect(linkedClipMissing(7, [{ id: 3 }])).toBe(true);
    expect(linkedClipMissing(7, [{ id: 3 }, { id: 7 }])).toBe(false);
    expect(linkedClipMissing(0, [])).toBe(false);
  });

  it("isn't missing when the clip list couldn't be loaded", () => {
    expect(linkedClipMissing(7, null)).toBe(false);
  });
});

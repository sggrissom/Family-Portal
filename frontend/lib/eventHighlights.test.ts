import { describe, expect, it } from "vitest";
import type * as server from "../server";
import { addableClips, moveClip, setName, setTitle, shownSets, showOffer } from "./eventHighlights";

const clip = (id: number, personIds: number[] = []): server.VideoClip => ({
  id,
  familyId: 1,
  sourceImageId: 10,
  startMs: id * 1000,
  endMs: id * 1000 + 500,
  posterMs: 0,
  title: "",
  createdBy: 1,
  createdAt: "",
  updatedAt: "",
  revision: 1,
  personIds,
  posterFocus: null,
  people: [],
  createdByName: "",
  thumbUrl: "",
  unplayable: false,
});

const set = (personId: number, name: string, clips: server.VideoClip[], revision = 0) => ({
  personId,
  name,
  revision,
  clips,
});

const song = clip(1, [2, 3, 4]);
const solo = clip(2, [2]);
const duet = clip(3, [3, 4]);
const bows = clip(4);

const response = (
  show: server.EventHighlightSet,
  people: server.EventHighlightSet[]
): server.EventHighlightsResponse => ({
  eventId: 9,
  show,
  people,
  clips: [song, solo, duet, bows],
});

describe("showOffer", () => {
  it("offers every cast member's clips once, in the order they happened", () => {
    const offer = showOffer(
      response(set(0, "", []), [
        set(2, "Ava", [solo, song], 1),
        set(3, "Bo", [duet, song], 1),
        set(4, "Cy", []),
      ])
    );
    expect(offer.map(c => c.id)).toEqual([1, 2, 3]);
  });

  it("offers nothing when no one has highlights", () => {
    expect(showOffer(response(set(0, "", []), [set(2, "Ava", [])]))).toEqual([]);
  });
});

describe("addableClips", () => {
  it("offers clips naming the person first, then the rest, each in the order they happened", () => {
    const ava = set(2, "Ava", [solo], 1);
    expect(addableClips(ava, [song, solo, duet, bows]).map(c => c.id)).toEqual([1, 3, 4]);
    const cy = set(4, "Cy", []);
    expect(addableClips(cy, [song, solo, duet, bows]).map(c => c.id)).toEqual([1, 3, 2, 4]);
  });

  it("offers the show's set every clip it doesn't hold, in the order they happened", () => {
    expect(addableClips(set(0, "", [duet], 1), [song, solo, duet, bows]).map(c => c.id)).toEqual([
      1, 2, 4,
    ]);
  });
});

describe("moveClip", () => {
  it("swaps a clip with its neighbour", () => {
    expect(moveClip([1, 2, 3], 2, -1)).toEqual([1, 3, 2]);
    expect(moveClip([1, 2, 3], 0, 1)).toEqual([2, 1, 3]);
  });

  it("leaves the order alone at either end", () => {
    expect(moveClip([1, 2, 3], 0, -1)).toEqual([1, 2, 3]);
    expect(moveClip([1, 2, 3], 2, 1)).toEqual([1, 2, 3]);
  });
});

describe("shownSets", () => {
  const people = [set(2, "Ava", [solo], 1), set(3, "Bo", [])];

  it("shows editors the show's set and every cast member's, empty or not", () => {
    const sets = shownSets(response(set(0, "", []), people), true);
    expect(sets.map(s => s.personId)).toEqual([0, 2, 3]);
  });

  it("shows editors nothing while the event has no clips to curate", () => {
    const none = {
      ...response(
        set(0, "", []),
        people.map(p => ({ ...p, clips: [] }))
      ),
      clips: [],
    };
    expect(shownSets(none, true)).toEqual([]);
  });

  it("shows view-only members only sets with clips", () => {
    const sets = shownSets(response(set(0, "", []), people), false);
    expect(sets.map(s => s.personId)).toEqual([2]);
    expect(shownSets(response(set(0, "", []), [set(3, "Bo", [])]), false)).toEqual([]);
  });
});

describe("setTitle", () => {
  it("names the show's set by the activity's word for the event", () => {
    expect(setTitle(set(0, "", []), "Competition")).toBe("The competition's highlights");
    expect(setTitle(set(2, "Ava", []), "Competition")).toBe("Ava's highlights");
    expect(setName(set(0, "", []), "Event")).toBe("the event's highlights");
    expect(setName(set(2, "ava", []), "Event")).toBe("ava's highlights");
  });
});

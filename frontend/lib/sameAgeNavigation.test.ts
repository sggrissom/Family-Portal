import { describe, expect, it, vi } from "vitest";
import type { GetSameAgeResponse, Person } from "../server";
import { nearbyRecordedAge } from "./sameAge";
import { notCompared, sameAgeNavigation, selectFamily, selectSameAge } from "./sameAgeNavigation";

const response = (ageMonths: number): GetSameAgeResponse => ({
  ageMonths,
  fromPersonId: 7,
  maxAgeMonths: 400,
  peopleCount: 2,
  moreFamilyCount: 1,
  rows: [],
  portraitAges: [],
  availableAges: [6, 12, 18].map(ageMonths => ({ ageMonths, peopleCount: 2 })),
});

function deferred() {
  let resolve!: (value: [GetSameAgeResponse | null, string]) => void;
  const promise = new Promise<[GetSameAgeResponse | null, string]>(done => {
    resolve = done;
  });
  return { promise, resolve };
}

describe("Same Age navigation", () => {
  it("advances from the latest selection during fast taps and ignores stale responses", async () => {
    const state = sameAgeNavigation(response(6));
    const first = deferred();
    const second = deferred();
    const load = vi.fn().mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    const url = vi.fn();
    const redraw = vi.fn();
    const ages = [6, 12, 18];

    const one = selectSameAge(
      state,
      nearbyRecordedAge(ages, state.selectedAge, 1)!,
      load,
      url,
      redraw
    );
    const two = selectSameAge(
      state,
      nearbyRecordedAge(ages, state.selectedAge, 1)!,
      load,
      url,
      redraw
    );
    expect(load.mock.calls).toEqual([
      [12, false],
      [18, false],
    ]);
    expect(state.selectedAge).toBe(18);
    expect(state.loading).toBe(true);
    second.resolve([{ ...response(18), availableAges: [] }, ""]);
    await two;
    first.resolve([response(12), ""]);
    await one;
    expect(state.data.ageMonths).toBe(18);
    expect(state.data.availableAges.map(a => a.ageMonths)).toEqual(ages);
    expect(state.loading).toBe(false);
    expect(url.mock.calls).toEqual([[12], [18]]);
  });

  it("does not let a stale failure interrupt the latest request", async () => {
    const state = sameAgeNavigation(response(6));
    const first = deferred();
    const second = deferred();
    const one = selectSameAge(state, 12, () => first.promise, vi.fn(), vi.fn());
    const two = selectSameAge(state, 18, () => second.promise, vi.fn(), vi.fn());
    first.resolve([null, "Old error"]);
    await one;
    expect(state.error).toBe("");
    expect(state.loading).toBe(true);
    second.resolve([response(18), ""]);
    await two;
    expect(state.data.ageMonths).toBe(18);
  });

  it("shows a failed load and permits retrying the selected age", async () => {
    const state = sameAgeNavigation(response(6));
    await selectSameAge(
      state,
      12,
      async () => {
        throw new Error("offline");
      },
      vi.fn(),
      vi.fn()
    );
    expect(state.loading).toBe(false);
    expect(state.error).toContain("try again");
    expect(state.data.ageMonths).toBe(6);
    await selectSameAge(state, 12, async () => [response(12), ""], vi.fn(), vi.fn());
    expect(state.error).toBe("");
    expect(state.data.ageMonths).toBe(12);
  });

  it("adds more family at the same age and replaces the ages on offer", async () => {
    const state = sameAgeNavigation(response(6));
    const everyone = { ...response(6), availableAges: [{ ageMonths: 24, peopleCount: 3 }] };
    const load = vi.fn().mockResolvedValue([everyone, ""]);
    await selectFamily(state, true, load, vi.fn(), vi.fn());
    expect(load.mock.calls).toEqual([[6, true]]);
    expect(state.everyone).toBe(true);
    expect(state.data.availableAges).toEqual(everyone.availableAges);

    await selectSameAge(state, 24, load, vi.fn(), vi.fn());
    expect(load).toHaveBeenLastCalledWith(24, false);
  });

  it("still loads the new ages when the age changes before more family arrives", async () => {
    const state = sameAgeNavigation(response(6));
    const first = deferred();
    const everyone = { ...response(12), availableAges: [{ ageMonths: 24, peopleCount: 3 }] };
    const load = vi.fn().mockReturnValueOnce(first.promise).mockResolvedValueOnce([everyone, ""]);
    const one = selectFamily(state, true, load, vi.fn(), vi.fn());
    await selectSameAge(state, 12, load, vi.fn(), vi.fn());
    first.resolve([response(6), ""]);
    await one;
    expect(load.mock.calls).toEqual([
      [6, true],
      [12, true],
    ]);
    expect(state.data).toEqual(everyone);
  });
});

describe("who Same Age can't compare", () => {
  const person = (name: string, more: Partial<Person> = {}) =>
    ({
      id: name.length,
      name,
      isPregnancy: false,
      extended: false,
      birthday: "0001-01-01T00:00:00Z",
      statedBirth: { kind: "year", value: "1950" },
      ...more,
    }) as Person;
  const people = [
    person("Ada", {
      birthday: "2020-06-15T00:00:00Z",
      statedBirth: { kind: "day", value: "2020-06-15" },
    }),
    person("Gran"),
    person("Cousin", { extended: true }),
  ];
  const names = (everyone: boolean, moreFamilyCount: number, fromPersonId = 0) =>
    notCompared(
      people,
      sameAgeNavigation({ ...response(6), moreFamilyCount }, "portraits", fromPersonId, everyone)
    ).map(p => p.name);

  it("names extended people only once the page shows them", () => {
    expect(names(false, 2)).toEqual(["Gran"]);
    expect(names(true, 2)).toEqual(["Gran", "Cousin"]);
  });

  it("names everyone when there is no more family to ask for", () => {
    expect(names(false, 0)).toEqual(["Gran", "Cousin"]);
  });

  it("names the person the page was opened for", () => {
    expect(names(false, 2, 6)).toEqual(["Gran", "Cousin"]);
  });
});

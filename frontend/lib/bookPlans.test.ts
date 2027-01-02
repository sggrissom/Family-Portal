import { describe, expect, it } from "vitest";
import * as server from "../server";
import { bookDates } from "./book";
import {
  ageNow,
  bookPeople,
  bornBy,
  calendarYear,
  defaultTitle,
  goesByExactAge,
  pastYear,
  yearOfAge,
  yearbookPeople,
  yearsToOffer,
  youngestOf,
} from "./bookPlans";

const person = (name: string, birthday: string) => ({ name, birthday }) as server.Person;

const born = (name: string, kind: string, value = "", more: Partial<server.Person> = {}) =>
  ({
    name,
    birthday: kind === "day" ? `${value}T00:00:00Z` : "0001-01-01T00:00:00Z",
    statedBirth: { kind, value },
    died: false,
    statedDeath: { kind: "unknown", value: "" },
    isPregnancy: false,
    ...more,
  }) as server.Person;

describe("who a book can be about", () => {
  const today = "2026-10-01";
  const june = born("June", "day", "2024-03-14");
  const gran = born("Gran", "year", "1950");
  const pearl = born("Pearl", "around", "1931", {
    died: true,
    statedDeath: { kind: "year", value: "2004" },
  });
  const ada = born("Ada", "unknown");
  const baby = born("Baby", "day", "2026-09-20", { isPregnancy: true });
  const everyone = [june, gran, pearl, ada, baby];
  const names = (people: server.Person[]) => people.map(p => p.name);

  it("needs a full birthday only for a first year or a year of age", () => {
    expect(goesByExactAge("first-year", "calendar")).toBe(true);
    expect(goesByExactAge("year", "age")).toBe(true);
    expect(goesByExactAge("year", "calendar")).toBe(false);
    expect(goesByExactAge("year", "past")).toBe(false);
    expect(goesByExactAge("family-year", "calendar")).toBe(false);
    expect(goesByExactAge("custom", "calendar")).toBe(false);
  });

  it("takes everyone but an expected baby, however well their birth date is known", () => {
    expect(names(bookPeople(everyone, today, false))).toEqual(["June", "Gran", "Pearl", "Ada"]);
    expect(names(bookPeople(everyone, today, true))).toEqual(["June"]);
  });

  it("says someone was not born yet only when their birth date rules it out", () => {
    expect(bornBy(gran, "1950-01-01")).toBe(false);
    expect(bornBy(gran, "1951-01-01")).toBe(true);
    expect(bornBy(ada, "1900-01-01")).toBe(true);
  });

  it("offers years back to the earliest birth, and a century for an unknown one", () => {
    const last = (people: server.Person[]) => yearsToOffer(people, today).slice(-1)[0];
    expect(yearsToOffer([june], today)).toEqual([2026, 2025, 2024]);
    expect(last([june, gran])).toBe(1950);
    expect(last([june, ada])).toBe(1926);
    expect(last([ada, born("Old", "year", "1890")])).toBe(1890);
    expect(yearsToOffer([], today)).toEqual([2026]);
  });

  it("starts on the youngest person whose birth date is known", () => {
    expect(youngestOf([ada, gran, june])?.name).toBe("June");
    expect(youngestOf([ada, pearl, gran])?.name).toBe("Gran");
    expect(youngestOf([ada])?.name).toBe("Ada");
    expect(youngestOf([])).toBeUndefined();
  });
});

describe("who starts ticked in a family yearbook", () => {
  let nextId = 1;
  const member = (name: string, year: number, more: Partial<server.Person> = {}) =>
    born(name, "year", String(year), { id: nextId++, extended: false, ...more });
  const died = (kind: string, value = "") => ({ died: true, statedDeath: { kind, value } });
  const kid = member("Kid", 2015);
  const mom = member("Mom", 1985);
  const aunt = member("Aunt", 1980, { extended: true });
  const grandpa = member("Grandpa", 1931, died("year", "2004"));
  const pearl = member("Pearl", 1935, died("unknown"));
  const family = [kid, mom, aunt, grandpa, pearl];
  const ticked = (year: number, choices = new Map<number, boolean>(), people = family) => {
    const ids = yearbookPeople(people, year, choices);
    return people.filter(p => ids.includes(p.id)).map(p => p.name);
  };

  it("is immediate people who could have been alive that year", () => {
    expect(ticked(2025)).toEqual(["Kid", "Mom", "Pearl"]);
    expect(ticked(2004)).toEqual(["Mom", "Grandpa", "Pearl"]);
    expect(ticked(2005)).toEqual(["Mom", "Pearl"]);
  });

  it("keeps what the user ticked and unticked when the year changes", () => {
    const choices = new Map([
      [grandpa.id, true],
      [aunt.id, true],
      [mom.id, false],
    ]);
    expect(ticked(2025, choices)).toEqual(["Kid", "Aunt", "Grandpa", "Pearl"]);
    expect(ticked(2004, choices)).toEqual(["Aunt", "Grandpa", "Pearl"]);
  });

  it("is never more than twelve, and leaves a gap where someone was unticked", () => {
    const many = Array.from({ length: 15 }, (_, i) => member(`P${i}`, 1950 + i));
    expect(ticked(2025, new Map(), many)).toEqual(many.slice(3).map(p => p.name));
    expect(ticked(2025, new Map([[many[14].id, false]]), many)).toHaveLength(11);
    const chosen = ticked(2025, new Map([[many[0].id, true]]), many);
    expect(chosen).toHaveLength(12);
    expect(chosen).toContain("P0");
  });
});

describe("what a year means", () => {
  it("shows each kind of year as the inclusive dates it covers", () => {
    const show = (p: { start: string; end: string }) => bookDates(p.start, p.end);
    expect(show(calendarYear(2025))).toBe("January 1, 2025 – December 31, 2025");
    expect(show(pastYear("2026-10-01"))).toBe("October 2, 2025 – October 1, 2026");
    expect(show(yearOfAge("2021-06-01T00:00:00Z", 4))).toBe("June 1, 2025 – May 31, 2026");
  });

  it("rolls a leap-day birthday to March 1 in other years", () => {
    expect(yearOfAge("2020-02-29T00:00:00Z", 1)).toEqual({
      start: "2021-03-01",
      end: "2022-03-01",
    });
  });

  it("counts whole years of age", () => {
    expect(ageNow("2021-06-01T00:00:00Z", "2026-05-31")).toBe(4);
    expect(ageNow("2021-06-01T00:00:00Z", "2026-06-01")).toBe(5);
  });
});

describe("default titles", () => {
  const theo = person("Theo", "2021-06-01T00:00:00Z");
  const june = person("Juniper", "2024-03-14T00:00:00Z");

  it("says which year a personal book is", () => {
    expect(defaultTitle("year", [theo], calendarYear(2025), "calendar", 0)).toBe("Theo's 2025");
    expect(defaultTitle("year", [theo], yearOfAge(theo.birthday, 4), "age", 4)).toBe(
      "Theo at four"
    );
    expect(defaultTitle("year", [theo], pastYear("2026-10-01"), "past", 0)).toBe("Theo's year");
  });

  it("names everyone in a custom book", () => {
    expect(
      defaultTitle(
        "custom",
        [june, theo],
        { start: "2025-06-01", end: "2025-09-01" },
        "calendar",
        0
      )
    ).toBe("Juniper and Theo, June – August 2025");
  });

  it("calls a family year ours", () => {
    expect(defaultTitle("family-year", [june, theo], calendarYear(2025), "calendar", 0)).toBe(
      "Our 2025"
    );
  });
});

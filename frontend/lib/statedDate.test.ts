import { describe, expect, it } from "vitest";
import * as server from "../server";
import fixtures from "./statedDateFixtures.json";
import { lifeDetails } from "./lifeDates";
import {
  archivedBirthNote,
  deathFormFrom,
  deathRequest,
  diedBefore,
  isValidStatedDate,
  lastAgedDay,
  mayBeAdult,
  newStatedForm,
  personAgeNote,
  setStatedKind,
  statedAgeAt,
  statedDays,
  statedFormFrom,
  statedFromForm,
  statedLabel,
} from "./statedDate";

describe("stated date fixtures", () => {
  for (const f of fixtures.valid) {
    it(`${f.date.kind} ${f.date.value}`, () => {
      expect(isValidStatedDate(f.date)).toBe(true);
      expect(statedLabel(f.date)).toBe(f.label);
      expect(statedDays(f.date)).toEqual(f.first ? { first: f.first, last: f.last } : null);
      for (const a of f.ages) {
        expect(statedAgeAt(f.date, a.at), a.at).toEqual(
          a.months === null ? null : { months: a.months, about: a.about }
        );
      }
    });
  }

  it("refuses dates that don't match their kind", () => {
    for (const d of fixtures.invalid) expect(isValidStatedDate(d), JSON.stringify(d)).toBe(false);
  });
});

describe("archivedBirthNote", () => {
  const note = (Birthday: string, StatedBirth?: server.StatedDate) =>
    archivedBirthNote({ Birthday, StatedBirth } as server.ImportPerson);

  it("says the birth date as the archive states it", () => {
    const empty = "0001-01-01T00:00:00Z";
    expect(note("1985-01-01T00:00:00Z")).toBe("1985");
    expect(note(empty, { kind: "month", value: "1950-03" })).toBe("March 1950");
    expect(note(empty, { kind: "around", value: "1931" })).toBe("Around 1931");
    expect(note(empty, { kind: "unknown", value: "" })).toBe("");
  });
});

describe("personAgeNote", () => {
  const today = new Date(2026, 8, 27);
  const note = (kind: string, value: string) =>
    personAgeNote({ isPregnancy: false, statedBirth: { kind, value } } as server.Person, today);

  it("says what the family knows and no more", () => {
    expect(note("day", "2019-09-27")).toBe("7y");
    expect(note("month", "2023-05")).toBe("3y 4m");
    expect(note("month", "1950-05")).toBe("76y");
    expect(note("month", "2026-01")).toBe("about 8m");
    expect(note("month", "2026-09")).toBe("< 1m");
    expect(note("year", "1950")).toBe("Born 1950");
    expect(note("around", "1950")).toBe("Born 1950");
    expect(note("unknown", "")).toBe("");
  });

  it("counts down to a due date", () => {
    const due = {
      isPregnancy: true,
      birthday: "2026-11-01T00:00:00Z",
      statedBirth: { kind: "day", value: "2026-11-01" },
    } as server.Person;
    expect(personAgeNote(due, today)).toBe("Due in 5w");
  });
});

describe("someone who has died", () => {
  const person = (born: string, died: string, extra: Partial<server.Person> = {}) =>
    ({
      isPregnancy: false,
      birthTime: "",
      birthPlace: "",
      age: "",
      died: true,
      statedBirth: stated(born),
      statedDeath: stated(died),
      ...extra,
    }) as server.Person;
  const details = (p: server.Person) => lifeDetails(p).join(" · ");
  const stated = (value: string) =>
    value.startsWith("~")
      ? { kind: "around", value: value.slice(1) }
      : { kind: ["unknown", "year", "month", "day"][value ? value.split("-").length : 0], value };
  const today = new Date(2026, 8, 27);

  it("shows the years known in place of an age", () => {
    expect(personAgeNote(person("1931-03-04", "2004-06"), today)).toBe("1931–2004");
    expect(personAgeNote(person("~1931", "2004"), today)).toBe("1931–2004");
    expect(personAgeNote(person("2001-03-04", "2001-08-20"), today)).toBe("2001");
    expect(personAgeNote(person("1931", ""), today)).toBe("Born 1931, has died");
    expect(personAgeNote(person("", "2004"), today)).toBe("Died 2004");
    expect(personAgeNote(person("", ""), today)).toBe("Has died");
  });

  it("gives the dates only where they add to the years", () => {
    expect(details(person("1931", "2004", { age: "about 73 years" }))).toBe("");
    expect(
      details(
        person("1931-03-04", "2004-06", {
          age: "73 years",
          birthPlace: "Leeds",
          birthTime: "04:12",
        })
      )
    ).toBe("Born Mar 4, 1931 at 4:12 AM in Leeds · Died June 2004, aged 73");
    expect(details(person("1931", "~2004", { age: "about 73 years" }))).toBe(
      "Died around 2004, aged about 73"
    );
    expect(details(person("2001-03-04", "2001-08-20", { age: "5 months" }))).toBe(
      "Born Mar 4, 2001 · Died Aug 20, 2001, aged 5 months"
    );
    expect(details(person("", ""))).toBe("");
  });

  it("stops ages only on days certainly after the death", () => {
    expect(diedBefore(person("1931", "2004-06"), "2004-06-30T12:00:00Z")).toBe(false);
    expect(diedBefore(person("1931", "2004-06"), "2004-07-01")).toBe(true);
    expect(diedBefore(person("1931", ""), "2026-01-01")).toBe(false);
    expect(lastAgedDay(person("1931", "2004"), "2026-09-27")).toBe("2004-12-31");
  });

  it("keeps the mark and date through the form", () => {
    for (const died of ["", "2004", "~2004", "2004-06", "2004-06-09"]) {
      const saved = person("1931", died);
      expect(deathRequest(deathFormFrom(saved), false)).toEqual({
        died: true,
        statedDeath: saved.statedDeath,
      });
    }
    const removed = { ...deathFormFrom(person("1931", "2004")), died: false };
    expect(deathRequest(removed, false)).toEqual({ died: false, statedDeath: null });
    expect(deathRequest({ ...removed, died: true }, true).died).toBe(false);
  });

  it("is only asked about someone who could be an adult", () => {
    expect(mayBeAdult(stated("2008-09-27"), today)).toBe(true);
    expect(mayBeAdult(stated("2008-09-28"), today)).toBe(false);
    expect(mayBeAdult(stated("~1950"), today)).toBe(true);
    expect(mayBeAdult(stated(""), today)).toBe(true);
    expect(mayBeAdult({ kind: "year", value: "" }, today)).toBe(true);
    expect(mayBeAdult({ kind: "day", value: "" }, today)).toBe(false);
  });
});

describe("stated date form", () => {
  it("opens on a full date", () => {
    expect(statedFromForm({ ...newStatedForm(), day: "1950-05-03" })).toEqual({
      kind: "day",
      value: "1950-05-03",
    });
  });

  it("reopens every form as it was saved", () => {
    for (const { date } of fixtures.valid) {
      expect(statedFromForm(statedFormFrom(date))).toEqual(date);
    }
  });

  it("carries a full date's month and year over when made less exact", () => {
    const form = statedFormFrom({ kind: "day", value: "1950-05-03" });
    setStatedKind(form, "month");
    expect(statedFromForm(form)).toEqual({ kind: "month", value: "1950-05" });
    setStatedKind(form, "around");
    expect(statedFromForm(form)).toEqual({ kind: "around", value: "1950" });
    setStatedKind(form, "unknown");
    expect(statedFromForm(form)).toEqual({ kind: "unknown", value: "" });
  });
});

import { describe, expect, it } from "vitest";
import * as server from "../server";
import fixtures from "./statedDateFixtures.json";
import {
  archivedBirthNote,
  isValidStatedDate,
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

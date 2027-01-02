import { describe, expect, it } from "vitest";
import * as server from "../server";
import { recordAge } from "./recordAge";
import { exactRecordTime } from "./recordTime";

const born = (kind: string, value: string, isPregnancy = false) =>
  ({ statedBirth: { kind, value }, isPregnancy }) as server.Person;
const on = (date: string) => [exactRecordTime(date), `${date}T10:00:00Z`] as const;

describe("recordAge", () => {
  it("is exact for a full birthday", () => {
    const person = born("day", "2014-03-02");
    expect(recordAge(person, ...on("2019-05-20"))).toBe("5 yr 2 mo");
    expect(recordAge(person, ...on("2019-05-20"), "long")).toBe("5 years 2 months");
    expect(recordAge(person, ...on("2014-09-10"), "long")).toBe("6 months, 8 days");
    expect(recordAge(person, ...on("2019-05-20"), "years")).toBe("5 yr");
    expect(recordAge(person, ...on("2015-05-20"), "years")).toBe("14 mo");
  });

  it("is about a number of years when only a year is known", () => {
    for (const person of [born("year", "1950"), born("around", "1950")]) {
      for (const style of ["short", "long", "years"] as const) {
        expect(recordAge(person, ...on("1957-07-04"), style)).toBe("about 7");
      }
      expect(recordAge(person, ...on("1950-07-04"))).toBe("under 1");
    }
  });

  it("is about for a month of birth only below two years", () => {
    const person = born("month", "2020-02");
    expect(recordAge(person, ...on("2020-02-20"))).toBe("under 1 mo");
    expect(recordAge(person, ...on("2021-05-20"))).toBe("about 15 mo");
    expect(recordAge(person, ...on("2021-05-20"), "long")).toBe("about 1 year 3 months");
    expect(recordAge(person, ...on("2022-05-20"))).toBe("2 yr 3 mo");
    expect(recordAge(person, ...on("2022-05-20"), "long")).toBe("2 years 3 months");
  });

  it("is nothing when it can't be known", () => {
    expect(recordAge(born("unknown", ""), ...on("1957-07-04"))).toBe("");
    expect(recordAge(born("year", "1950"), ...on("1949-07-04"))).toBe("");
    expect(recordAge(born("day", "2026-01-01", true), ...on("2026-02-01"))).toBe("");
  });

  it("stops at death", () => {
    const died = (kind: string, value: string) =>
      ({ ...born("day", "1931-03-04"), died: true, statedDeath: { kind, value } }) as server.Person;
    expect(recordAge(died("month", "2004-06"), ...on("2004-06-30"), "years")).toBe("73 yr");
    expect(recordAge(died("month", "2004-06"), ...on("2004-07-01"), "years")).toBe("");
    expect(recordAge(died("unknown", ""), ...on("2004-07-01"), "years")).toBe("73 yr");
  });

  it("leaves an approximate record to its own wording", () => {
    const sometime = { ...exactRecordTime("1957-01-01"), precision: "year", from: "1957" };
    expect(recordAge(born("year", "1950"), sometime, "1957-01-01T00:00:00Z")).toBe("");
  });
});

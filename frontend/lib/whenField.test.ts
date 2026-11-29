import { describe, expect, it } from "vitest";
import * as server from "../server";
import { newWhenField, setWhenAnchors, whenAgeDay, whenFieldFrom, whenSubmit } from "./whenField";

const now = new Date(2026, 10, 2, 12);
const person = (id: number, birthday: string, isPregnancy = false) =>
  ({ id, name: `P${id}`, birthday: `${birthday}T00:00:00Z`, isPregnancy }) as server.Person;
const alice = person(1, "2020-06-15");
const bob = person(2, "2023-01-10");

const atAge = (years: string) => ({
  mode: "age" as const,
  ageYears: years,
  meaning: "occurrence" as const,
});
const sent = (result: ReturnType<typeof whenSubmit>) =>
  "recordTime" in result ? result.recordTime : result.problem;

describe("whenSubmit", () => {
  it("dates a measurement by the measured person's own age", () => {
    const field = newWhenField("measurement", [alice]);
    Object.assign(field, { mode: "age", ageYears: "2", ageMonths: "3" });
    expect(whenSubmit(field, now)).toEqual({
      recordTime: expect.objectContaining({
        basis: "age",
        precision: "month",
        anchorPersonId: 1,
        ageYears: 2,
        ageMonths: 3,
      }),
    });
  });

  it("moves a moment's age to whoever the moment is now about", () => {
    const field = newWhenField("moment", [alice]);
    Object.assign(field, atAge("2"));
    setWhenAnchors(field, [bob]);
    expect(sent(whenSubmit(field, now))).toMatchObject({ anchorPersonId: 2 });
  });

  it("dates an edited moment by its own person when its stored anchor is someone else", () => {
    const stored = {
      ...(sent(
        whenSubmit(Object.assign(newWhenField("moment", [bob]), atAge("1")), now)
      ) as server.RecordTime),
    };
    const field = whenFieldFrom("moment", stored, "", [alice]);
    expect(sent(whenSubmit(field, now))).toMatchObject({ anchorPersonId: 1, ageYears: 1 });
  });

  it("asks whose age a photo of two people is, and keeps the choice while they're tagged", () => {
    const field = newWhenField("photo", [alice, bob]);
    Object.assign(field, atAge("3"));
    expect(sent(whenSubmit(field, now))).toBe("Choose whose age this is");
    field.anchorPersonId = 1;
    setWhenAnchors(field, [bob, alice]);
    expect(sent(whenSubmit(field, now))).toMatchObject({ anchorPersonId: 1 });
    setWhenAnchors(field, [bob]);
    expect(sent(whenSubmit(field, now))).toMatchObject({ anchorPersonId: 2 });
  });

  it("checks a photo's age against the tagged person's birthday", () => {
    const field = newWhenField("photo", [bob]);
    Object.assign(field, atAge("5"));
    expect(sent(whenSubmit(field, now))).toBe("That age hasn't happened yet");
  });

  it("can't place an age on someone with no birthday yet", () => {
    const due = person(3, "2027-01-01", true);
    const photo = Object.assign(newWhenField("photo", [due]), atAge("1"));
    expect(sent(whenSubmit(photo, now))).toMatchObject({ basis: "age", anchorPersonId: 3 });
    const measurement = Object.assign(newWhenField("measurement", [due]), atAge("1"));
    expect(sent(whenSubmit(measurement, now))).toBe("Add a birthday to date this by age");
  });

  it("sends a measurement or interview as one plain day or age", () => {
    for (const kind of ["measurement", "interview"] as const) {
      const field = newWhenField(kind, [alice]);
      Object.assign(field, {
        ...atAge("4"),
        meaning: "period",
        estimated: true,
        around: "4",
        ageToYears: "5",
      });
      expect(sent(whenSubmit(field, now))).toMatchObject({
        meaning: "occurrence",
        precision: "year",
        estimated: false,
        around: "",
        ageToYears: 0,
      });
      field.mode = "year";
      expect(sent(whenSubmit(field, now))).toBe("Choose a day or an age");
    }
  });

  it("sends today as the family's local day", () => {
    const late = new Date(2026, 10, 2, 23, 30);
    expect(sent(whenSubmit(newWhenField("measurement", [alice]), late))).toMatchObject({
      basis: "calendar",
      precision: "day",
      from: "2026-11-02",
    });
  });
});

describe("whenAgeDay", () => {
  it("shows the day an age lands on, clamped like the server", () => {
    const leap = person(4, "2020-01-31");
    const field = Object.assign(newWhenField("measurement", [leap]), {
      mode: "age" as const,
      ageYears: "0",
      ageMonths: "1",
    });
    expect(whenAgeDay(field, now)).toBe("2020-02-29");
    field.ageMonths = "";
    field.ageYears = 3 as unknown as string;
    expect(whenAgeDay(field, now)).toBe("2023-01-31");
  });
});

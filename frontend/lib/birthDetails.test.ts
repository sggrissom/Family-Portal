import { describe, expect, it } from "vitest";
import * as server from "../server";
import {
  birthDetailsRequest,
  birthFormFor,
  formatBirthTime,
  newBirthForm,
  personBirthRequest,
} from "./birthDetails";

const person = {
  birthday: "2024-03-02T00:00:00Z",
  statedBirth: { kind: "day", value: "2024-03-02" },
  birthTime: "04:12",
  birthPlace: "Home",
} as server.Person;

const record = (type: server.MeasurementType, value: number, unit: string, date: string) =>
  ({ measurementType: type, value, unit, measurementDate: date }) as server.GrowthData;

describe("birth details", () => {
  it("loads the records on the birthday", () => {
    const form = birthFormFor(person, [
      record(server.Weight, 7.25, "lbs", "2024-03-02T00:00:00Z"),
      record(server.Height, 50, "cm", "2024-03-02T00:00:00Z"),
      record(server.Weight, 9, "lbs", "2024-04-02T00:00:00Z"),
    ]);
    expect(form.open).toBe(true);
    expect(form.entry).toMatchObject({ weightUnit: "lb-oz", pounds: "7", ounces: "4" });
    expect(form.entry).toMatchObject({ heightUnit: "cm", height: "50" });
  });

  it("sends blanks as clears", () => {
    const form = birthFormFor({ ...person, birthTime: "", birthPlace: "" }, []);
    expect(form.open).toBe(false);
    expect(birthDetailsRequest(form)).toEqual({
      details: {
        birthTime: "",
        birthPlace: "",
        birthLength: { value: 0, unit: "" },
        birthWeight: { value: 0, unit: "" },
      },
      error: "",
    });
  });

  it("removes no measurement that was never loaded", () => {
    const undated = {
      ...person,
      birthday: "0001-01-01T00:00:00Z",
      statedBirth: { kind: "unknown", value: "" },
    };
    const form = birthFormFor(undated, [
      record(server.Weight, 7.25, "lbs", "2024-03-02T00:00:00Z"),
    ]);
    const born = { kind: "day" as const, day: "2024-03-02", month: "", year: "" };
    const { details } = personBirthRequest(born, form, false);
    expect([details.birthWeight, details.birthLength]).toEqual([null, null]);
  });

  it("sends only a place without a full birthday", () => {
    const form = birthFormFor(person, []);
    const born = { kind: "year" as const, day: "2024-03-02", month: "03", year: "2024" };
    expect(personBirthRequest(born, form, false)).toEqual({
      statedBirth: { kind: "year", value: "2024" },
      birthdate: "",
      details: { birthTime: null, birthPlace: "Home", birthWeight: null, birthLength: null },
      error: "",
    });
  });

  it("sends an expected baby's due date whatever was chosen before", () => {
    const born = { kind: "unknown" as const, day: "2027-03-02", month: "", year: "" };
    expect(personBirthRequest(born, newBirthForm(), true).statedBirth).toEqual({
      kind: "day",
      value: "2027-03-02",
    });
  });

  it("reports a bad measurement", () => {
    const form = newBirthForm();
    form.entry.ounces = "20";
    expect(birthDetailsRequest(form).error).toMatch(/^Birth weight:/);
  });

  it("formats the time of birth", () => {
    expect(formatBirthTime("04:12")).toBe("4:12 AM");
    expect(formatBirthTime("16:05")).toBe("4:05 PM");
    expect(formatBirthTime("")).toBe("");
  });
});

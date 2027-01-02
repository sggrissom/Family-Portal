import { describe, expect, it } from "vitest";
import * as server from "@app/server";
import { summarizeDays } from "./daySummary";
import { storyChapters } from "./story";

const growth = (
  id: number,
  type: server.MeasurementType,
  value: number,
  unit: string,
  date: string
): server.GrowthData => ({
  id,
  personId: 1,
  familyId: 1,
  measurementType: type,
  value,
  unit,
  measurementDate: date,
  createdAt: date,
  createdBy: 0,
  recordedBy: "",
});

const clara = { birthday: "2023-05-02T00:00:00Z" } as server.Person;

describe("storyChapters", () => {
  const days = summarizeDays(
    {
      photos: [
        {
          image: { id: 1, photoDate: "2023-04-20T00:00:00Z" } as server.Image,
          people: [],
          similar: [],
          match: null,
          clipCount: 0,
        },
      ],
      milestones: [],
      growth: [
        growth(1, server.Height, 35, "in", "2026-05-10T00:00:00Z"),
        growth(2, server.Weight, 28, "lbs", "2026-05-10T00:00:00Z"),
        growth(3, server.Height, 38, "in", "2026-09-20T00:00:00Z"),
        growth(4, server.Weight, 32, "lbs", "2026-09-20T00:00:00Z"),
        growth(5, server.Height, 33, "in", "2025-12-01T00:00:00Z"),
      ],
    },
    []
  );

  it("groups days by age, newest first", () => {
    const chapters = storyChapters(days, clara);
    expect(chapters.map(c => c.age)).toEqual([3, 2, null]);
    expect(chapters.map(c => c.title)).toEqual(["Age 3", "Age 2", "Before birth"]);
  });

  it("counts no ages after a death", () => {
    const died = { ...clara, died: true, statedDeath: { kind: "month", value: "2026-05" } };
    const chapters = storyChapters(days, died);
    expect(chapters.map(c => c.title)).toEqual(["Later", "Age 3", "Age 2", "Before birth"]);
    expect(chapters[0].age).toBe(null);
  });

  it("has no chapters to name without a birthday", () => {
    const undated = { birthday: "0001-01-01T00:00:00Z" } as server.Person;
    expect(storyChapters(days, undated).map(c => c.title)).toEqual([""]);
  });

  it("says how much they grew within an age", () => {
    const [age3, age2] = storyChapters(days, clara);
    expect(age3.grew).toBe("Grew 3 in and 4 lb");
    expect(age2.grew).toBe("");
  });

  it("names the first year", () => {
    const newborn = { birthday: "2026-01-01T00:00:00Z" } as server.Person;
    expect(storyChapters(days, newborn)[0].title).toBe("First year");
  });
});

import { describe, expect, it } from "vitest";
import * as server from "../server";
import {
  WhenField,
  WhenKind,
  needsFullBirthday,
  newWhenField,
  setWhenAnchors,
  whenAgeDay,
  whenControls,
  whenFieldFrom,
  whenLookup,
  whenPreview,
  whenSubmit,
} from "./whenField";
import { setRecordWhenMode } from "./recordWhen";
import { recordTimeLabel, resolveRecordTime } from "./recordTime";

const now = new Date(2026, 10, 2, 12);
const person = (id: number, birthday: string, isPregnancy = false) =>
  ({
    id,
    name: `P${id}`,
    birthday: `${birthday}T00:00:00Z`,
    statedBirth: { kind: "day", value: birthday },
    isPregnancy,
  }) as server.Person;
const alice = person(1, "2020-06-15");
const bob = person(2, "2023-01-10");

const atAge = (years: string) => ({
  mode: "age" as const,
  ageYears: years,
  meaning: "occurrence" as const,
});
const sent = (result: ReturnType<typeof whenSubmit>) =>
  "recordTime" in result ? result.recordTime : result.problem;

describe("the age of someone without a full birthday", () => {
  const bornIn = (kind: string, value: string) => ({
    ...alice,
    birthday: "0001-01-01T00:00:00Z",
    statedBirth: { kind, value },
  });
  const undated = bornIn("unknown", "");

  it("can't date a measurement or interview, and says what is missing", () => {
    for (const person of [undated, bornIn("month", "1950-05"), bornIn("around", "1950")]) {
      for (const kind of ["measurement", "interview"] as const) {
        const field = newWhenField(kind, [person]);
        expect(needsFullBirthday(field)).toBe(false);
        Object.assign(field, atAge("99"));
        expect(needsFullBirthday(field)).toBe(true);
        expect(whenAgeDay(field, now)).toBeNull();
        expect(sent(whenSubmit(field, now))).toBe("Add a full birthday to date this by age");
      }
    }
    expect(needsFullBirthday(Object.assign(newWhenField("measurement", []), atAge("7")))).toBe(
      false
    );
  });

  it("previews every day a photo or moment could mean", () => {
    const bounds = (kind: string, value: string) =>
      whenPreview(Object.assign(newWhenField("photo", [bornIn(kind, value)]), atAge("7")), now)
        .bounds;
    expect(bounds("month", "1950-05")).toBe(
      "Based on birth in May 1950: May 1, 1957 – May 30, 1958"
    );
    expect(bounds("year", "1950")).toBe(
      "Based on birth in 1950: January 1, 1957 – December 30, 1958"
    );
    expect(bounds("around", "1950")).toBe(
      "An estimate, based on birth around 1950: January 1, 1957 – December 30, 1958"
    );
  });

  it("refuses an age the birth year can't have reached", () => {
    const moment = Object.assign(newWhenField("moment", [bornIn("year", "2020")]), atAge("7"));
    expect(sent(whenSubmit(moment, now))).toBe("That age hasn't happened yet");
    moment.ageYears = "6";
    expect(sent(whenSubmit(moment, now))).toMatchObject({ basis: "age", ageYears: 6 });
  });

  it("can't date a measurement, and previews no made-up year", () => {
    const measured = Object.assign(newWhenField("measurement", [undated]), atAge("7"));
    expect(sent(whenSubmit(measured, now))).toBe("Add a full birthday to date this by age");
    const photo = Object.assign(newWhenField("photo", [undated]), atAge("7"));
    expect(JSON.stringify(whenPreview(photo, now))).not.toMatch(/0007|Matches|Based on/);
  });
});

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

  it("keeps an edited record's stored anchor even when that person isn't allowed now", () => {
    const stored = {
      ...(sent(
        whenSubmit(Object.assign(newWhenField("moment", [bob]), atAge("1")), now)
      ) as server.RecordTime),
    };
    const field = whenFieldFrom("moment", stored, "", [alice]);
    expect(sent(whenSubmit(field, now))).toMatchObject({ anchorPersonId: 2, ageYears: 1 });
    expect(sent(whenSubmit(whenFieldFrom("photo", stored, "", []), now))).toMatchObject({
      anchorPersonId: 2,
    });
    setWhenAnchors(field, [bob, alice]);
    expect(sent(whenSubmit(field, now))).toMatchObject({ anchorPersonId: 2 });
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
    expect(sent(whenSubmit(measurement, now))).toBe("Add a full birthday to date this by age");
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

const seven = person(7, "2020-06-15");
const field = (kind: WhenKind, fields: Partial<WhenField>, anchors = [seven]): WhenField =>
  Object.assign(newWhenField(kind, anchors), fields);
const time = (f: WhenField): server.RecordTime => {
  const result = whenSubmit(f, now);
  if ("problem" in result) throw new Error(result.problem);
  return result.recordTime;
};
const problem = (f: WhenField) => {
  const result = whenSubmit(f, now);
  return "problem" in result ? result.problem : "";
};

describe("what a field sends", () => {
  it.each(["today", "yesterday", "unknown"] as const)(
    "%s ignores hidden period and estimate fields even without a mode-change event",
    mode => {
      const rt = time(field("moment", { mode, meaning: "period", estimated: true, around: "x" }));
      expect([rt.meaning, rt.estimated, rt.around]).toEqual(["occurrence", false, ""]);
    }
  );

  it("blank months is a whole year of age, typed zero is month precision", () => {
    const year = time(field("moment", { mode: "age", ageYears: "4", meaning: "period" }));
    expect([year.precision, year.anchorPersonId, recordTimeLabel(year)]).toEqual([
      "year",
      7,
      "At age 4",
    ]);
    expect(time(field("photo", { mode: "age", ageYears: "4", ageMonths: "0" })).precision).toBe(
      "month"
    );
  });

  it("builds the plan's examples", () => {
    const cases: [WhenKind, Partial<WhenField>, string][] = [
      ["moment", { mode: "month", month: "2022-10" }, "October 2022"],
      ["photo", { mode: "year", year: "1970" }, "1970"],
      [
        "photo",
        { mode: "range", from: "1968", to: "1972", estimated: true, around: "1970" },
        "Around 1970 (1968–1972)",
      ],
      ["moment", { mode: "age", ageYears: "4", meaning: "occurrence" }, "Sometime at age 4"],
      [
        "photo",
        { mode: "age", ageYears: "6", ageToYears: "9", estimated: true, around: "8" },
        "Around age 8 (ages 6–9)",
      ],
      ["moment", { mode: "unknown", estimated: true }, "Date unknown"],
    ];
    for (const [kind, fields, label] of cases) {
      expect(recordTimeLabel(time(field(kind, fields)))).toBe(label);
    }
  });

  it("never lets a photo describe a period", () => {
    expect(time(field("photo", { mode: "age", ageYears: "4", meaning: "period" })).meaning).toBe(
      "occurrence"
    );
  });

  it("round-trips through the edit form", () => {
    for (const fields of [
      { mode: "month", month: "2022-10" },
      { mode: "range", from: "1968", to: "1972-06", estimated: true, around: "1970" },
      { mode: "age", ageYears: "4", ageMonths: "3", meaning: "period" },
      { mode: "age", ageYears: "6", ageToYears: "9", meaning: "occurrence" },
      { mode: "unknown" },
    ] as Partial<WhenField>[]) {
      const rt = time(field("moment", fields));
      expect(time(whenFieldFrom("moment", rt, "", [seven]))).toEqual(rt);
    }
  });

  it("sends the assertion without derived bounds", () => {
    const rt = time(field("photo", { mode: "year", year: "1970" }));
    expect([rt.from, rt.resolved]).toEqual(["1970", false]);
    expect(resolveRecordTime(rt, null).start).toBe("1970-01-01");
  });
});

describe("date mode transitions", () => {
  it.each(["today", "yesterday", "unknown"] as const)(
    "clears incompatible choices when switching an estimated age period to %s",
    mode => {
      const f = field("moment", {
        mode: "age",
        ageYears: "6",
        ageToYears: "9",
        meaning: "period",
        estimated: true,
        around: "8",
      });
      setRecordWhenMode(f, mode);
      expect([f.meaning, f.estimated, f.around]).toEqual(["", false, ""]);
      const rt = time(f);
      expect([rt.meaning, rt.estimated]).toEqual(["occurrence", false]);
      expect(rt.basis).toBe(mode === "unknown" ? "unknown" : "calendar");
      if (mode !== "unknown") {
        expect(rt.from).toBe(mode === "today" ? "2026-11-02" : "2026-11-01");
        expect(whenLookup(f, now)).not.toBeNull();
      }
    }
  );

  it("doesn't carry a central age into an estimated calendar range", () => {
    const f = field("moment", {
      mode: "age",
      ageYears: "6",
      ageToYears: "9",
      meaning: "period",
      estimated: true,
      around: "8",
    });
    setRecordWhenMode(f, "range");
    Object.assign(f, { from: "1968", to: "1972" });
    expect(f.around).toBe("");
    expect(recordTimeLabel(time(f))).toBe("Around 1968–1972");
    f.around = "1970";
    expect(time(f).around).toBe("1970");
    setRecordWhenMode(f, "age");
    expect(f.around).toBe("");
  });

  it("hides and ignores a best guess when an age range becomes a single age", () => {
    const f = field("photo", {
      mode: "age",
      ageYears: "4",
      ageToYears: "6",
      estimated: true,
      around: "5",
    });
    f.ageToYears = "";
    expect(whenControls(f).bestGuess).toBe(false);
    expect(recordTimeLabel(time(f))).toBe("Around age 4");
  });

  it("doesn't expose a stale age range's best guess in calendar date entry", () => {
    const f = field("photo", {
      mode: "age",
      ageYears: "4",
      ageToYears: "6",
      estimated: true,
      around: "5",
    });
    setRecordWhenMode(f, "date");
    f.date = "2022-10-31";
    expect(whenControls(f).bestGuess).toBe(false);
    expect(recordTimeLabel(time(f))).toBe("Around Oct 31, 2022");
  });

  it("treats a period on a calendar day as approximate for photo suggestions", () => {
    const f = field("moment", { mode: "date", date: "2022-10-31", meaning: "period" });
    expect(whenLookup(f, now)).toBeNull();
    expect(time(f).meaning).toBe("period");
    setRecordWhenMode(f, "today");
    expect(whenLookup(f, now)).not.toBeNull();
  });
});

describe("what a field refuses", () => {
  it("requires the moment meaning for an age", () => {
    expect(problem(field("moment", { mode: "age", ageYears: "4" }))).toMatch(/happened then/);
    expect(problem(field("photo", { mode: "age", ageYears: "4" }))).toBe("");
  });

  it("checks ranges and ages", () => {
    const moment = (fields: Partial<WhenField>, anchors = [seven]) =>
      problem(field("moment", { meaning: "occurrence", ...fields }, anchors));
    expect(moment({ mode: "range", from: "1972", to: "1968" })).toMatch(/ends before/);
    expect(moment({ mode: "range", from: "1968", to: "" })).toMatch(/both ends/);
    expect(moment({ mode: "year", year: "70" })).toMatch(/year/);
    expect(moment({ mode: "age", ageYears: "4", ageMonths: "12" })).toMatch(/0 to 11/);
    expect(moment({ mode: "age", ageYears: "9", ageToYears: "6" })).toMatch(/ends before/);
    expect(moment({ mode: "age", ageYears: "7" })).toMatch(/hasn't happened/);
    expect(moment({ mode: "age", ageYears: "6" })).toBe("");
    expect(moment({ mode: "age", ageYears: "4" }, [])).toMatch(/whose age/);
  });

  it("keeps the best guess inside the range", () => {
    const guess = (fields: Partial<WhenField>) =>
      problem(field("moment", { meaning: "occurrence", estimated: true, ...fields }));
    const range = { mode: "range", from: "2026-01", to: "2026-03" } as const;
    expect(guess({ ...range, around: "2025-01" })).toMatch(/inside the range/);
    expect(guess({ ...range, around: "2026-04" })).toMatch(/inside the range/);
    expect(guess({ ...range, around: "2026" })).toMatch(/inside the range/);
    expect(guess({ ...range, around: "2026-03-31" })).toBe("");
    expect(guess({ ...range, around: "2026-02" })).toBe("");
    const ages = { mode: "age", ageYears: "2", ageToYears: "4" } as const;
    expect(guess({ ...ages, around: "5" })).toMatch(/inside the age range/);
    expect(guess({ ...ages, around: "1" })).toMatch(/inside the age range/);
    expect(guess({ ...ages, around: "4" })).toBe("");
  });

  it("needs a date or an age on a measurement", () => {
    const measurement = (fields: Partial<WhenField>) => problem(field("measurement", fields));
    expect(measurement({ mode: "today" })).toBe("");
    expect(measurement({ mode: "date" })).toBe("Pick a date");
    expect(measurement({ mode: "age" })).toBe("Enter an age in years");
    expect(measurement({ mode: "age", ageYears: "2", ageMonths: "12" })).toBe(
      "Months should be 0 to 11"
    );
    expect(measurement({ mode: "age", ageYears: "9" })).toBe("That age hasn't happened yet");
  });

  it("sends yesterday as the local day before, across a month end", () => {
    const march = new Date(2026, 2, 1, 9, 30);
    const result = whenSubmit(field("measurement", { mode: "yesterday" }), march);
    expect(result).toMatchObject({ recordTime: { from: "2026-02-28" } });
  });
});

describe("whenPreview", () => {
  it("shows the age window from the birthday", () => {
    const preview = whenPreview(
      field("moment", { mode: "age", ageYears: "4", meaning: "period" }),
      now
    );
    expect(preview.label).toBe("At age 4");
    expect(preview.bounds).toMatch(/^Based on birthday: .*2024.* – .*2025/);
  });

  it("has no preview for half-typed input and never throws", () => {
    for (const fields of [
      { mode: "age", ageYears: "" },
      { mode: "range", from: "19", to: "" },
      { mode: "month", month: "" },
      { mode: "year", year: "abc" },
    ] as Partial<WhenField>[]) {
      expect(whenPreview(field("moment", fields), now)).toEqual({ label: "", bounds: "" });
    }
  });
});

describe("whenLookup", () => {
  it("searches around an exact day only", () => {
    expect(whenLookup(field("moment", { mode: "date", date: "2022-10-31" }), now)).toMatchObject({
      basis: "calendar",
      precision: "day",
      estimated: false,
      from: "2022-10-31",
    });
    expect(whenLookup(field("photo", { mode: "year", year: "1970" }), now)).toBeNull();
    expect(whenLookup(field("photo", { mode: "date", date: "" }), now)).toBeNull();
    expect(whenLookup(field("photo", { mode: "age", ageYears: "2" }), now)).toBeNull();
  });
});

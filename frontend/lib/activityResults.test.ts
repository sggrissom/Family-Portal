import { describe, expect, it } from "vitest";
import {
  ResultKindAdjudication,
  ResultKindAward,
  ResultKindPlacement,
  ResultKindScore,
  ResultLike,
  adjudicationCounts,
  bestFinish,
  cellHeadline,
  eventStatus,
  headlineText,
  ordinal,
  performanceOrder,
  quickLabels,
  resultText,
  sortResults,
} from "./activityResults";

function result(kind: string, fields: Partial<ResultLike> = {}): ResultLike {
  return { kind, label: "", rank: null, outOf: null, score: null, ...fields };
}

describe("ordinal", () => {
  it("handles the teens", () => {
    expect([1, 2, 3, 4, 11, 12, 13, 21, 22, 111].map(ordinal)).toEqual([
      "1st",
      "2nd",
      "3rd",
      "4th",
      "11th",
      "12th",
      "13th",
      "21st",
      "22nd",
      "111th",
    ]);
  });
});

describe("resultText", () => {
  it("writes a placement with its field", () => {
    expect(resultText(result(ResultKindPlacement, { rank: 3, outOf: 18 }))).toBe("3rd of 18");
    expect(resultText(result(ResultKindPlacement, { rank: 1 }))).toBe("1st");
  });

  it("does not repeat a score whose label is the score", () => {
    expect(resultText(result(ResultKindScore, { score: 285.4, label: "285.4" }))).toBe("285.4");
    expect(resultText(result(ResultKindScore, { score: 2, label: "goals" }))).toBe("2 goals");
    expect(resultText(result(ResultKindScore, { score: 1, label: "1 goal(s)" }))).toBe("1 goal(s)");
    expect(resultText(result(ResultKindScore, { label: "3–1 W" }))).toBe("3–1 W");
  });
});

describe("eventStatus", () => {
  it("places today against a one-day or multi-day event", () => {
    expect(eventStatus("2026-08-28", "2026-08-30", "2026-08-27")).toBe("upcoming");
    expect(eventStatus("2026-08-28", "2026-08-30", "2026-08-29")).toBe("now");
    expect(eventStatus("2026-08-28", "", "2026-08-28")).toBe("now");
    expect(eventStatus("2026-08-28", "", "2026-08-29")).toBe("done");
    expect(eventStatus("2026-08-28", "2026-08-01", "2026-08-29")).toBe("done");
  });
});

describe("quickLabels", () => {
  it("prefers what the family has used, and falls back for dance", () => {
    expect(quickLabels("dance", ["Diamond", "Elite"])).toEqual(["Diamond", "Elite"]);
    expect(quickLabels("dance", [])).toEqual(["Platinum", "High Gold", "Gold"]);
    expect(quickLabels("sport", null)).toEqual([]);
  });
});

describe("headlineText", () => {
  it("leads with the best placement and the adjudication", () => {
    expect(
      headlineText([
        result(ResultKindPlacement, { rank: 4, outOf: 20 }),
        result(ResultKindAdjudication, { label: "Platinum" }),
        result(ResultKindPlacement, { rank: 1, outOf: 6 }),
      ])
    ).toBe("1st · Platinum");
  });

  it("falls back to an award, then to whatever came first", () => {
    expect(headlineText([result(ResultKindAward, { label: "Studio Choice" })])).toBe(
      "Studio Choice"
    );
    expect(headlineText([result(ResultKindScore, { label: "3–1 W" })])).toBe("3–1 W");
    expect(headlineText([])).toBe("");
  });
});

describe("cellHeadline", () => {
  const appearance = (
    outcome = "",
    scoreFor: number | null = null,
    scoreAgainst: number | null = null
  ) => ({
    outcome,
    round: "",
    opponent: "",
    scoreFor,
    scoreAgainst,
  });

  it("is empty when nothing was performed", () => {
    expect(cellHeadline([])).toBe("");
  });

  it("sums a performance's results", () => {
    expect(
      cellHeadline([
        {
          appearance: appearance(),
          results: [
            result(ResultKindAdjudication, { label: "High Gold" }),
            result(ResultKindPlacement, { rank: 3, outOf: 18 }),
          ],
        },
      ])
    ).toBe("3rd · High Gold");
    expect(cellHeadline([{ appearance: appearance(), results: [] }])).toBe("Recorded");
  });

  it("reads a game as its outcome and a bracket as its record", () => {
    expect(cellHeadline([{ appearance: appearance("win", 3, 1), results: [] }])).toBe("W 3–1");
    expect(cellHeadline([{ appearance: appearance("loss"), results: [] }])).toBe("L");
    expect(
      cellHeadline([
        { appearance: appearance("win"), results: [] },
        { appearance: appearance("win"), results: [] },
        { appearance: appearance("loss"), results: [] },
      ])
    ).toBe("2–1");
  });
});

describe("adjudicationCounts", () => {
  it("counts each adjudication, most first", () => {
    expect(
      adjudicationCounts([
        result(ResultKindAdjudication, { label: "High Gold" }),
        result(ResultKindAdjudication, { label: "Platinum" }),
        result(ResultKindAdjudication, { label: " Platinum " }),
        result(ResultKindAward, { label: "Platinum" }),
        result(ResultKindAdjudication, { label: "" }),
      ])
    ).toEqual([
      { label: "Platinum", count: 2 },
      { label: "High Gold", count: 1 },
    ]);
  });
});

describe("bestFinish", () => {
  it("finds the best placement across performances", () => {
    const views = [
      { name: "autumn", results: [result(ResultKindPlacement, { rank: 3, outOf: 18 })] },
      { name: "winter", results: [result(ResultKindAward, { label: "Studio Choice" })] },
      { name: "spring", results: [result(ResultKindPlacement, { rank: 1, outOf: 24 })] },
    ];
    const best = bestFinish(views);
    expect(best?.view.name).toBe("spring");
    expect(best?.result.rank).toBe(1);
    expect(bestFinish([views[1]])).toBeNull();
  });
});

describe("sortResults", () => {
  it("puts kinds it doesn't know after the known ones, keeping their order", () => {
    const sorted = sortResults([
      { kind: "medal" },
      { kind: ResultKindScore },
      { kind: "ribbon" },
      { kind: ResultKindPlacement },
    ]);
    expect(sorted.map(r => r.kind)).toEqual([
      ResultKindPlacement,
      ResultKindScore,
      "medal",
      "ribbon",
    ]);
  });
});

describe("performanceOrder", () => {
  const row = (id: number, occurredAt: string) => ({ appearance: { id, occurredAt } });
  const eventStart = "2026-03-14T00:00:00Z";

  it("orders by time within a day, falls back to the event start, then id", () => {
    const rows = [
      row(1, "2026-03-14T15:30:00Z"),
      row(2, "2026-03-14T09:00:00Z"),
      row(4, "0001-01-01T00:00:00Z"),
      row(3, "2026-03-14T00:00:00Z"),
      row(5, "2026-03-15T08:00:00Z"),
    ];
    rows.sort((a, b) => performanceOrder(a, b, eventStart));
    expect(rows.map(r => r.appearance.id)).toEqual([3, 4, 2, 1, 5]);
  });
});

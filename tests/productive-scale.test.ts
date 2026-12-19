// RR-472 · the calibrated Writing and Speaking estimate, and the rows stored before it.
import { describe, expect, it } from "vitest";
import { estimateFor, meanEstimate, shownEstimate } from "@/lib/oet/productive-scale";
import { aggregateSession } from "@/lib/oet/session";
import { toAttemptScore } from "@/lib/oet/pool";
import { fractionToEstimate } from "@/lib/oet/scale";

const old = (subTest: "WRITING" | "SPEAKING" | "READING", pointsEarned: number, pointsMax: number, feedback: unknown = null) => ({
  subTest, pointsEarned, pointsMax, feedback, gradeEstimate: fractionToEstimate(pointsEarned / pointsMax) as unknown, status: "SCORED", submittedAt: new Date(0),
});

describe("the calibrated estimate", () => {
  it("adequate on every criterion is a B, as OET grades it; Listening and Reading are untouched", () => {
    expect(estimateFor("WRITING", 0.6, { language: "adequate" })).toMatchObject({ lo: 320, hi: 440, grade: "B" });
    expect(estimateFor("SPEAKING", 0.6, {})).toMatchObject({ grade: "B" });
    expect(estimateFor("READING", 0.6, null)).toEqual(fractionToEstimate(0.6));
  });

  it("one limited criterion gives one range, whichever criterion it was", () => {
    const sum = (v: number[]) => v.reduce((a, b) => a + b, 0) / 6;
    const first = sum([0.3, 0.6, 0.6, 0.6, 0.6, 0.6]), last = sum([0.6, 0.6, 0.6, 0.6, 0.6, 0.3]);
    expect(estimateFor("SPEAKING", first, null)).toEqual(estimateFor("SPEAKING", last, null));
  });

  it("limited Language holds a letter at C, and never lifts a lower one", () => {
    expect(estimateFor("WRITING", 0.7, { language: "limited" })).toMatchObject({ lo: 220, hi: 340, grade: "C" });
    expect(estimateFor("WRITING", 0.2, { language: "limited" })).toMatchObject({ lo: 0, hi: 120, grade: null });
  });
});

describe("results stored before the calibration", () => {
  it("a Writing row is worked out again from its own marks, the same in every place", () => {
    const row = old("WRITING", 11, 18, { language: "adequate" });
    expect(row.gradeEstimate).toMatchObject({ grade: "C" });
    expect(shownEstimate(row)).toEqual({ lo: 320, hi: 440, grade: "B" });
    expect(toAttemptScore(row)).toMatchObject({ lo: 320, hi: 440, grade: "B" });
    expect(aggregateSession([row]).WRITING).toEqual({ lo: 320, hi: 440, grade: "B" });
  });

  it("a new row is shown as it was stored, and a Reading row is never recomputed", () => {
    const fresh = { ...old("WRITING", 11, 18), gradeEstimate: estimateFor("WRITING", 0.425, { language: "limited" }) };
    expect(shownEstimate(fresh)).toEqual({ lo: 220, hi: 340, grade: "C" });
    expect(shownEstimate({ ...old("READING", 3, 10), gradeEstimate: { lo: 350, hi: 450 } })).toMatchObject({ lo: 350, hi: 450 });
  });

  it("a blank letter closed by the clock stays at the bottom", () => {
    expect(shownEstimate(old("WRITING", 0, 18))).toEqual({ lo: 0, hi: 120, grade: null });
  });
});

it("two role-plays in a mock are averaged as estimates", () => {
  expect(meanEstimate([{ lo: 320, hi: 440, grade: "B" }, { lo: 220, hi: 340, grade: "C" }])).toEqual({ lo: 270, hi: 390, grade: "C+" });
});

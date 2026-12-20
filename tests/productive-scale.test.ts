// RR-472b · the Writing and Speaking estimate: the band between C+ and B, the marks behind it, and the rows stored before it.
import { beforeEach, describe, expect, it, vi } from "vitest";

const create = vi.fn();
vi.mock("@/lib/ai/anthropic-client", () => ({ getAnthropicClient: () => ({ messages: { create } }), recordCost: async () => 1 }));

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { GradeEstimate } from "@/components/oet/GradeEstimate";
import { levelOf, speakingFraction, writingFraction, type WritingMarks } from "@/lib/oet/criteria";
import { estimateFor, meanEstimate, shownEstimate } from "@/lib/oet/productive-scale";
import { aggregateSession } from "@/lib/oet/session";
import { toAttemptScore } from "@/lib/oet/pool";
import { fractionToEstimate, gradeText, readinessForRange } from "@/lib/oet/scale";
import { evaluateWritingLetter } from "@/lib/oet/tasks/writing-letter";
import { evaluateSpeakingRoleplay, shortRoleplay } from "@/lib/oet/tasks/speaking-roleplay";

const BAND = { lo: 300, hi: 440, grade: "C+" as const };
const old = (subTest: "WRITING" | "SPEAKING" | "READING", pointsEarned: number, pointsMax: number, feedback: unknown = null) => ({
  subTest, pointsEarned, pointsMax, feedback, gradeEstimate: fractionToEstimate(pointsEarned / pointsMax) as unknown, status: "SCORED", submittedAt: new Date(0),
});
const letter: WritingMarks = { purpose: 2, content: 3, concisenessAndClarity: 4, genreAndStyle: 4, organisationAndLayout: 4, language: 4 };

describe("the marks", () => {
  it("purpose, content and language move a letter more than the other three criteria", () => {
    const gain = (k: keyof WritingMarks) => writingFraction({ ...letter, [k]: letter[k] + 1 }) - writingFraction(letter);
    for (const heavy of ["content", "language"] as const) expect(gain(heavy)).toBeCloseTo(2 * gain("genreAndStyle"), 6);
    expect(gain("purpose")).toBeGreaterThan(gain("content"));
  });
  it("full marks are 1 and no marks are 0, in both skills", () => {
    expect(writingFraction({ purpose: 3, content: 7, concisenessAndClarity: 7, genreAndStyle: 7, organisationAndLayout: 7, language: 7 })).toBeCloseTo(1);
    expect(speakingFraction({ intelligibility: 0, fluency: 0, appropriatenessOfLanguage: 0, resourcesOfGrammarAndExpression: 0, relationshipBuilding: 0, understandingPatientPerspective: 0, providingStructure: 0, informationGathering: 0, informationGiving: 0 })).toBe(0);
    expect([levelOf(3, 3), levelOf(2, 3), levelOf(1, 3), levelOf(6, 7), levelOf(4, 7), levelOf(3, 7)]).toEqual(["strong", "adequate", "limited", "strong", "adequate", "limited"]);
  });
});

describe("between C+ and B", () => {
  it("a mark in the overlap is shown in the owner's words, never as a B", () => {
    for (const [s, f] of [["WRITING", 0.487], ["WRITING", 0.593], ["SPEAKING", 0.436], ["SPEAKING", 0.59]] as const) {
      const e = estimateFor(s, f);
      expect(e).toMatchObject(BAND);
      const html = renderToStaticMarkup(createElement(GradeEstimate, { label: "Writing", estimate: e }));
      expect(html).toContain("Estimate between C+ and B");
      expect(html).toContain("not yet a");
      expect(html).not.toMatch(/>\s*Grade (B|C\+)\s*</);
      expect(html).toContain("Approaching benchmark");
    }
  });
  it("above it a B is a B, below it a C is a C; Listening and Reading are untouched", () => {
    expect(gradeText(estimateFor("WRITING", 0.64))).toBe("Grade B");
    expect(gradeText(estimateFor("WRITING", 0.44))).toBe("Grade C");
    expect(gradeText(estimateFor("SPEAKING", 0.66))).toBe("Grade B");
    expect(estimateFor("READING", 0.6)).toEqual(fractionToEstimate(0.6));
    expect(readinessForRange(350, 440)).toBe("At benchmark");
  });
  it("two role-plays in a mock: the band stays a band unless the mean clears B", () => {
    const b = { lo: 350, hi: 440, grade: "B" as const }, a = { lo: 400, hi: 500, grade: "A" as const };
    expect(meanEstimate([BAND, BAND])).toEqual(BAND);
    expect(meanEstimate([BAND, b])).toEqual(BAND);
    expect(gradeText(meanEstimate([BAND, a]))).toBe("Grade B");
    expect(gradeText(meanEstimate([b, b]))).toBe("Grade B");
  });
});

describe("results stored before", () => {
  it("the old marker's B is shown as the band, the same in every place", () => {
    const row = old("WRITING", 11, 18, { language: "adequate" });
    expect(shownEstimate(row)).toEqual(BAND);
    expect(toAttemptScore(row)).toMatchObject(BAND);
    expect(aggregateSession([row]).WRITING).toEqual(BAND);
    const calibrated = { ...old("SPEAKING", 16, 27), gradeEstimate: { lo: 320, hi: 440, grade: "B", calibration: "2026-12" } };
    expect(shownEstimate(calibrated)).toEqual(BAND);
  });
  it("other old rows, a Reading row and a blank letter keep what they said", () => {
    expect(shownEstimate({ ...old("WRITING", 8, 18), gradeEstimate: { lo: 220, hi: 340, grade: "C", calibration: "2026-12" } })).toEqual({ lo: 220, hi: 340, grade: "C" });
    expect(shownEstimate(old("WRITING", 12, 18, { language: "limited" }))).toEqual({ lo: 220, hi: 340, grade: "C" });
    expect(shownEstimate({ ...old("READING", 3, 10), gradeEstimate: { lo: 320, hi: 440 } })).toEqual({ lo: 320, hi: 440, grade: "B" });
    expect(shownEstimate(old("WRITING", 0, 18))).toEqual({ lo: 0, hi: 120, grade: null });
  });
  it("a new row is shown as it was stored", () => {
    expect(shownEstimate({ ...old("WRITING", 26, 38), gradeEstimate: estimateFor("WRITING", 0.66) })).toEqual({ lo: 350, hi: 440, grade: "B" });
  });
});

describe("the marker", () => {
  beforeEach(() => create.mockReset());
  const reply = (marks: object) => ({
    content: [{ type: "thinking", thinking: "" }, { type: "text", text: JSON.stringify({ requests: [], keyMissing: [], inaccurate: [], irrelevant: [], cues: [], marks, strengths: ["a"], improvements: ['Say "every day"'], overallComment: "c" }) }],
    usage: { input_tokens: 1, output_tokens: 1 },
  });
  const payload = { caseNotes: "n", recipient: "r", taskInstruction: "t", letterType: "referral" as const, wordMin: 180, wordMax: 200 };
  const words = (n: number) => Array.from({ length: n }, () => "word").join(" ");

  it("asks for a checked answer shape, and returns a mark per criterion with its word", async () => {
    create.mockResolvedValue(reply(letter));
    const r = await evaluateWritingLetter({ payload, response: { text: words(190) }, userId: "u", profession: "NURSING" });
    const sent = create.mock.calls[0][0];
    expect(sent.output_config.format.type).toBe("json_schema");
    expect(sent.output_config.format.schema.properties.marks.properties.purpose.enum).toEqual([0, 1, 2, 3]);
    expect(sent.output_config.format.schema.properties.marks.properties.language.enum).toHaveLength(8);
    expect(r).toMatchObject({ pointsEarned: 21, pointsMax: 38, feedback: { purpose: "adequate", content: "limited", marks: letter } });
    expect(gradeText(estimateFor("WRITING", r.fraction))).toBe("Estimate between C+ and B");
  });
  it("a long letter is not punished twice; a very short one still is", async () => {
    create.mockResolvedValue(reply(letter));
    const at = async (n: number) => (await evaluateWritingLetter({ payload, response: { text: words(n) }, userId: "u" })).fraction;
    expect(await at(330)).toBeCloseTo(writingFraction(letter));
    expect(await at(60)).toBeCloseTo(writingFraction(letter) * 0.6);
  });
  it("a mark outside its scale is refused, not shown", async () => {
    create.mockResolvedValue(reply({ ...letter, purpose: 5 }));
    await expect(evaluateWritingLetter({ payload, response: { text: words(190) }, userId: "u" })).rejects.toThrow();
  });
  it("two good turns are not a consultation", async () => {
    const marks = { intelligibility: 5, fluency: 5, appropriatenessOfLanguage: 5, resourcesOfGrammarAndExpression: 5, relationshipBuilding: 2, understandingPatientPerspective: 1, providingStructure: 1, informationGathering: 2, informationGiving: 1 };
    create.mockResolvedValue(reply(marks));
    const p = { setting: "s", candidateRole: "c", patientRole: "p", candidateCard: "k", patientConcern: "w", prepSeconds: 180, speakSeconds: 300 };
    const r = await evaluateSpeakingRoleplay({ payload: p, response: { transcript: words(60) }, userId: "u" });
    expect(estimateFor("SPEAKING", r.fraction).hi).toBeLessThan(300);
    expect([shortRoleplay(60), shortRoleplay(240), shortRoleplay(700)]).toEqual([0.5, 1, 1]);
  });
});

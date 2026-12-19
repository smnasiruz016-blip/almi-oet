// RR-472 · WRITING AND SPEAKING ESTIMATES, CALIBRATED AGAINST OET'S OWN GRADES.
//
// On 19 December 2026 the AI marker scored the 38 graded samples OET publishes (19 Writing, 19 Speaking; the booklets are cited
// in docs/sources/README.md), twice each. Through the
// shared buckets in scale.ts it came out one or two grades low on 37 of 38: "adequate" on every criterion read as C, and OET
// gives most such work a B. The marks themselves are unchanged; what changed is the score a mark stands for.
//
// The numbers (grade, fraction, nothing of the samples' text) are in scripts/gates/data/marker-calibration-2026-12.json, and
// scripts/gates/marker-calibration.ts holds this file to them, with the leave-one-out result.
//
// What the evidence does NOT support, and is therefore not done:
//   · below 0.42 there is no graded sample at all, so those ranges stay exactly where they were;
//   · the top range starts at the bottom of A: three samples reached it;
//   · 38 samples carry one grade each, so nothing here is claimed per criterion.
//
// Listening and Reading are counted, not judged. They keep scale.ts.
import type { OetSubTest } from "@prisma/client";
import { fractionToEstimate, gradeForScore, rangeMidpoint, snapRange, type GradeEstimate } from "@/lib/oet/scale";

export const CALIBRATION = "2026-12";

export const PRODUCTIVE_BUCKETS: { min: number; range: readonly [number, number]; evidence: boolean }[] = [
  { min: 0, range: [0, 120], evidence: false },
  { min: 0.35, range: [90, 220], evidence: false },
  { min: 0.42, range: [220, 340], evidence: true }, // centre 280
  { min: 0.55, range: [320, 440], evidence: true }, // centre 380
  { min: 0.7, range: [400, 500], evidence: true }, // centre 450, the lowest A
  { min: 0.82, range: [420, 500], evidence: true },
  { min: 0.92, range: [430, 500], evidence: false }, // as in scale.ts: nothing was raised above what it already gave
];

/** A letter whose Language is "limited" is not estimated above this range: OET graded four of five such letters C. */
export const LIMITED_LANGUAGE_MAX = 0.42;

export const isProductive = (s: OetSubTest): s is "WRITING" | "SPEAKING" => s === "WRITING" || s === "SPEAKING";

/** Only Writing's "language" criterion exists under this name; Speaking feedback never matches. */
export const languageLimited = (subTest: OetSubTest, feedback: unknown): boolean =>
  subTest === "WRITING" && (feedback as { language?: unknown } | null)?.language === "limited";

export type StoredEstimate = GradeEstimate & { calibration?: string };

/** The estimate for one attempt's mark. Every caller that has an attempt goes through here. */
export function estimateFor(subTest: OetSubTest, fraction: number, feedback: unknown): StoredEstimate {
  if (!isProductive(subTest)) return fractionToEstimate(fraction);
  // Rounded first: 3.3 / 6 is 0.5499999 or 0.55 depending on which criterion was the limited one.
  const f = Math.round(Math.min(1, Math.max(0, fraction)) * 10_000) / 10_000;
  const at = languageLimited(subTest, feedback) ? Math.min(f, LIMITED_LANGUAGE_MAX) : f;
  const [lo, hi] = PRODUCTIVE_BUCKETS.filter((b) => at >= b.min).at(-1)!.range;
  return { lo, hi, grade: gradeForScore(rangeMidpoint([lo, hi])), calibration: CALIBRATION };
}

type AttemptMark = { subTest: OetSubTest; pointsEarned: number; pointsMax: number; gradeEstimate: unknown; feedback: unknown };

/** The estimate to SHOW for a scored attempt. A Writing or Speaking row stored before the calibration is worked out again from its
 *  own marks, so an old result and a new one mean the same thing. Nothing is rewritten in the database. */
export function shownEstimate(a: AttemptMark): GradeEstimate {
  const s = a.gradeEstimate as Partial<StoredEstimate> | null;
  const stored = s && typeof s.lo === "number" && typeof s.hi === "number";
  if (stored && (!isProductive(a.subTest) || s.calibration)) {
    return { lo: s.lo!, hi: s.hi!, grade: gradeForScore(rangeMidpoint([s.lo!, s.hi!])) };
  }
  const { lo, hi, grade } = estimateFor(a.subTest, a.pointsMax > 0 ? a.pointsEarned / a.pointsMax : 0, a.feedback);
  return { lo, hi, grade };
}

/** One estimate for several attempts of one productive sub-test (a mock has two role-plays): the mean of their ranges. */
export function meanEstimate(list: GradeEstimate[]): GradeEstimate {
  const mean = (k: "lo" | "hi") => list.reduce((n, e) => n + e[k], 0) / list.length;
  const [lo, hi] = snapRange(mean("lo"), mean("hi"));
  return { lo, hi, grade: gradeForScore(rangeMidpoint([lo, hi])) };
}

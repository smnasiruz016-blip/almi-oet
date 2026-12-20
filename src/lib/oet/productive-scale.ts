// WRITING AND SPEAKING ESTIMATES, CALIBRATED AGAINST OET'S OWN GRADES (RR-472, rebuilt in RR-472b).
//
// On 20 December 2026 the marker (criteria.ts, tasks/mark.ts) marked the 38 graded samples OET publishes (19 Writing, 19 Speaking;
// the booklets are cited in docs/sources/README.md) three times each. The numbers are in
// scripts/gates/data/marker-calibration-2026-12b.json (marks and official grade, nothing of the samples' text), and
// scripts/gates/marker-calibration.ts holds this file to them, with every sample also judged by edges that never saw it.
//
// WHAT THE EVIDENCE SAYS
//   · C+ and B overlap. In Speaking they cannot be told apart at all from a transcript: OET's assessors heard the candidate, we read
//     the words. So the whole overlap is shown as "between C+ and B", and a plain B starts only above every C+ sample.
//   · The band is as wide as it takes for no C+ sample to be shown as B, and no B sample below C+, leave-one-out included.
//   · The band also holds some C letters (3 of the 5 C samples). The screen says that a real result can be lower.
//   · Below the lowest graded sample there is no evidence; those ranges stay low on purpose. A starts above the best A sample.
//
// Listening and Reading are counted, not judged. They keep scale.ts.
import type { OetSubTest } from "@prisma/client";
import { BETWEEN_CPLUS_B, fractionToEstimate, gradeForRange, isBetween, rangeMidpoint, snapRange, type GradeEstimate } from "@/lib/oet/scale";

export const CALIBRATION = "2026-12b";

type Bucket = { min: number; range: readonly [number, number] };
export type Productive = "WRITING" | "SPEAKING";

export const PRODUCTIVE_BUCKETS: Record<Productive, Bucket[]> = {
  WRITING: [
    { min: 0, range: [0, 120] },
    { min: 0.3, range: [90, 220] },
    { min: 0.38, range: [200, 300] }, // C: the lowest graded letter is at 0.41
    { min: 0.46, range: BETWEEN_CPLUS_B }, // B letters start at 0.487, C+ letters end at 0.593
    { min: 0.63, range: [350, 440] },
    { min: 0.75, range: [400, 500] }, // above the best A letter
    { min: 0.92, range: [430, 500] },
  ],
  SPEAKING: [
    { min: 0, range: [0, 120] },
    { min: 0.3, range: [90, 220] },
    { min: 0.37, range: [220, 340] },
    { min: 0.42, range: BETWEEN_CPLUS_B }, // B role-plays start at 0.436, C+ role-plays end at 0.590
    { min: 0.645, range: [350, 440] },
    { min: 0.7, range: [400, 500] }, // above the best A role-play
    { min: 0.92, range: [430, 500] },
  ],
};

export const isProductive = (s: OetSubTest): s is Productive => s === "WRITING" || s === "SPEAKING";

export type StoredEstimate = GradeEstimate & { calibration?: string };

// Rounded first: a sum of fractions can land a hair under the edge it equals.
const rangeAt = (buckets: Bucket[], fraction: number) => {
  const f = Math.round(Math.min(1, Math.max(0, fraction)) * 10_000) / 10_000;
  return buckets.filter((b) => f >= b.min).at(-1)!.range;
};

/** The estimate for a fresh mark. Every caller that has just marked an attempt goes through here. */
export function estimateFor(subTest: OetSubTest, fraction: number): StoredEstimate {
  if (!isProductive(subTest)) return fractionToEstimate(fraction);
  const [lo, hi] = rangeAt(PRODUCTIVE_BUCKETS[subTest], fraction);
  return { lo, hi, grade: gradeForRange(lo, hi), calibration: CALIBRATION };
}

// ---- results marked before RR-472b: three words per criterion, averaged -----------------------------------------------------

/** That marker gave 14 of its 16 markings of C+ samples the same result as a B. So where it said B, it only ever knew "C+ or B". */
const COARSE_BUCKETS: Bucket[] = [
  { min: 0, range: [0, 120] },
  { min: 0.35, range: [90, 220] },
  { min: 0.42, range: [220, 340] },
  { min: 0.55, range: BETWEEN_CPLUS_B },
  { min: 0.7, range: [400, 500] },
  { min: 0.82, range: [420, 500] },
  { min: 0.92, range: [430, 500] },
];
const COARSE_B = [320, 440] as const; // what calibration "2026-12" stored for that middle range

type AttemptMark = { subTest: OetSubTest; pointsEarned: number; pointsMax: number; gradeEstimate: unknown; feedback: unknown };

/** The estimate to SHOW for a scored attempt. A Writing or Speaking row from the older marker is read again from its own marks, so
 *  an old result never claims a B that marker could not tell from a C+. Nothing is rewritten in the database. */
export function shownEstimate(a: AttemptMark): GradeEstimate {
  const s = a.gradeEstimate as Partial<StoredEstimate> | null;
  const asRange = ([lo, hi]: readonly [number, number]): GradeEstimate => ({ lo, hi, grade: gradeForRange(lo, hi) });
  if (s && typeof s.lo === "number" && typeof s.hi === "number" && (!isProductive(a.subTest) || s.calibration)) {
    const coarseB = isProductive(a.subTest) && s.calibration !== CALIBRATION && s.lo === COARSE_B[0] && s.hi === COARSE_B[1];
    return asRange(coarseB ? BETWEEN_CPLUS_B : [s.lo, s.hi]);
  }
  const fraction = a.pointsMax > 0 ? a.pointsEarned / a.pointsMax : 0;
  if (!isProductive(a.subTest)) return fractionToEstimate(fraction);
  // A letter whose Language was "limited" was never estimated above C by that marker: OET graded four of five such letters C.
  const limited = a.subTest === "WRITING" && (a.feedback as { language?: unknown } | null)?.language === "limited";
  return asRange(rangeAt(COARSE_BUCKETS, limited ? Math.min(fraction, 0.42) : fraction));
}

/** One estimate for several attempts of one productive sub-test (a mock has two role-plays): the mean of their ranges. When one of
 *  them sits between C+ and B and the mean does not clear B, the answer is still "between C+ and B". */
export function meanEstimate(estimates: GradeEstimate[]): GradeEstimate {
  const mean = (k: "lo" | "hi") => estimates.reduce((n, e) => n + e[k], 0) / estimates.length;
  const [lo, hi] = snapRange(mean("lo"), mean("hi"));
  const mid = rangeMidpoint([lo, hi]);
  if (estimates.some((e) => isBetween(e.lo, e.hi)) && mid >= 300 && mid < 395) return { lo: BETWEEN_CPLUS_B[0], hi: BETWEEN_CPLUS_B[1], grade: "C+" };
  return { lo, hi, grade: gradeForRange(lo, hi) };
}

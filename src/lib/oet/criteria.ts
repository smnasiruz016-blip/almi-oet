// RR-472b · THE OFFICIAL CRITERIA, EACH WITH ITS OWN MARK, AND WHAT THE MARKS ADD UP TO.
//
// Until December 2026 the marker gave every criterion one of three words and averaged them. Nearly all of OET's 38 published
// samples came out "adequate" on everything, so a C+ and a B looked the same. The marker now marks each criterion on the scale OET
// itself publishes for it: Writing Purpose 0-3 and the other five 0-7; Speaking linguistic 0-6, clinical communication 0-3.
//
// In Writing, the three criteria that tell a C+ letter from a B letter count double: purpose, content (is it accurate, is the right
// thing selected) and language (accuracy). Speaking uses the marks as they are. These are our practice weights, not OET's.
//
// This file is pure (no AI call, no database) so the calibration gate uses the same sums as the product.

export const WRITING_CRITERIA = {
  purpose: { max: 3, weight: 2 },
  content: { max: 7, weight: 2 },
  concisenessAndClarity: { max: 7, weight: 1 },
  genreAndStyle: { max: 7, weight: 1 },
  organisationAndLayout: { max: 7, weight: 1 },
  language: { max: 7, weight: 2 },
} as const;

export const SPEAKING_CRITERIA = {
  intelligibility: { max: 6 },
  fluency: { max: 6 },
  appropriatenessOfLanguage: { max: 6 },
  resourcesOfGrammarAndExpression: { max: 6 },
  relationshipBuilding: { max: 3 },
  understandingPatientPerspective: { max: 3 },
  providingStructure: { max: 3 },
  informationGathering: { max: 3 },
  informationGiving: { max: 3 },
} as const;

export type WritingMarks = Record<keyof typeof WRITING_CRITERIA, number>;
export type SpeakingMarks = Record<keyof typeof SPEAKING_CRITERIA, number>;

const keysOf = <T extends object>(o: T) => Object.keys(o) as (keyof T)[];
const total = (m: Record<string, number>) => Object.values(m).reduce((a, b) => a + b, 0);

export const WRITING_POINTS = keysOf(WRITING_CRITERIA).reduce((n, k) => n + WRITING_CRITERIA[k].max, 0); // 38
export const SPEAKING_POINTS = keysOf(SPEAKING_CRITERIA).reduce((n, k) => n + SPEAKING_CRITERIA[k].max, 0); // 39

/** 0..1, purpose, content and language counted twice. */
export function writingFraction(m: WritingMarks): number {
  const keys = keysOf(WRITING_CRITERIA);
  const weights = keys.reduce((n, k) => n + WRITING_CRITERIA[k].weight, 0);
  return keys.reduce((n, k) => n + (WRITING_CRITERIA[k].weight * m[k]) / WRITING_CRITERIA[k].max, 0) / weights;
}

/** 0..1, the marks as they are. */
export const speakingFraction = (m: SpeakingMarks): number => total(m) / SPEAKING_POINTS;
export const pointsOf = (m: WritingMarks | SpeakingMarks): number => total(m);

/** The word the learner sees beside a criterion. The marks themselves are stored, not shown: they are ours, and a number out of 7
 *  next to an OET criterion would read as OET's. */
export function levelOf(mark: number, max: number): "strong" | "adequate" | "limited" {
  const share = mark / max;
  return share >= 0.8 ? "strong" : share >= 0.5 ? "adequate" : "limited";
}

export function levelsOf<M extends Record<string, number>>(marks: M, criteria: Record<keyof M, { max: number }>) {
  return Object.fromEntries(Object.keys(marks).map((k) => [k, levelOf(marks[k], criteria[k as keyof M].max)])) as Record<
    keyof M,
    "strong" | "adequate" | "limited"
  >;
}

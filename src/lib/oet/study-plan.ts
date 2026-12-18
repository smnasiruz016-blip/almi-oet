// RR-472 · THE STUDY PLAN: an exam date and a target grade in, one week of work out, weighted to the sub-tests furthest below
// the target. Pure: everything it needs is passed in, nothing it returns is stored, so a new result changes the plan at once.
import type { OetSubTest } from "@prisma/client";

export const TARGET_GRADES = ["A", "B", "C+"] as const;
export type TargetGrade = (typeof TARGET_GRADES)[number];
/** The lowest score of each grade on OET's published scale (src/lib/oet/scale.ts holds the source). */
export const TARGET_SCORE: Record<TargetGrade, number> = { A: 450, B: 350, "C+": 300 };

export const SUBTESTS: OetSubTest[] = ["LISTENING", "READING", "WRITING", "SPEAKING"];
const DAY = 86_400_000;

export const utcDay = (d: Date): number => Math.floor(d.getTime() / DAY);
/** Whole days from today to the exam; 0 on the day itself, negative after it. */
export const daysUntil = (exam: Date, now: Date): number => utcDay(exam) - utcDay(now);
/** Monday 00:00 UTC of the week that holds `now`. */
export function weekStart(now: Date): Date {
  const day = utcDay(now);
  return new Date((day - ((day + 3) % 7)) * DAY); // 1 Jan 1970 was a Thursday
}

/** "2027-02-14" from a date field → that day at 00:00 UTC, or null when it is not a real day from tomorrow to two years on. */
export function parseExamDate(value: string, now: Date): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const d = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== value) return null;
  const days = daysUntil(d, now);
  return days >= 1 && days <= 730 ? d : null;
}

export type PlanRow = { subTest: OetSubTest; estimate: number | null; gap: number | null; sessions: number; done: number; why: string };
export type StudyPlan = { daysLeft: number; weeksLeft: number; phase: string; phaseAdvice: string; mocks: number; mocksDone: number; rows: PlanRow[]; totalSessions: number };

/** How many practice sessions one week asks for. More as the exam comes closer, fewer in the last days. */
function weeklySessions(daysLeft: number): number {
  if (daysLeft <= 3) return 4;
  if (daysLeft <= 28) return 14;
  return daysLeft <= 56 ? 12 : 10;
}

function phaseOf(daysLeft: number): { phase: string; phaseAdvice: string } {
  if (daysLeft <= 3) return { phase: "Last days", phaseAdvice: "Keep it light: one short task for each sub-test, no new mock, and sleep well." };
  if (daysLeft <= 28) return { phase: "Exam practice", phaseAdvice: "Work to the clock. Do one full mock each week and review every answer." };
  if (daysLeft <= 56) return { phase: "Strengthen", phaseAdvice: "Put most of your time into the sub-tests at the top of this list. Do one full mock each week." };
  return { phase: "Build", phaseAdvice: "Learn how each task is marked and practise without hurry. Do a full mock every second week." };
}

/** Share `total` by weight: at least one each, and the parts always add up to the total. */
export function shareOut(total: number, weights: number[]): number[] {
  const base = weights.map(() => 1);
  const rest = total - weights.length;
  if (rest <= 0) return base;
  const sum = weights.reduce((a, b) => a + b, 0);
  const exact = weights.map((w) => (rest * w) / sum);
  const out = exact.map(Math.floor);
  let left = rest - out.reduce((a, b) => a + b, 0);
  for (const i of exact.map((x, i) => [x - Math.floor(x), i] as const).sort((a, b) => b[0] - a[0] || a[1] - b[1]).map((p) => p[1])) {
    if (left-- <= 0) break;
    out[i]++;
  }
  return out.map((n, i) => n + base[i]);
}

export function buildStudyPlan(input: {
  examDate: Date;
  target: TargetGrade;
  now: Date;
  /** The learner's latest estimate on the 0–500 scale, or null where they have not practised. */
  estimates: Record<OetSubTest, number | null>;
  /** Practice sessions with a scored answer since Monday. */
  doneThisWeek: Record<OetSubTest, number>;
  mocksThisWeek: number;
}): StudyPlan {
  const daysLeft = daysUntil(input.examDate, input.now);
  const goal = TARGET_SCORE[input.target];
  const gapOf = (s: OetSubTest) => (input.estimates[s] === null ? null : Math.max(0, goal - input.estimates[s]!));
  // Not practised yet counts like a gap of 100 points: it has to be measured before it can be called strong.
  const weight = (s: OetSubTest) => 1 + Math.min(gapOf(s) ?? 100, 300) / 50;
  const totalSessions = weeklySessions(daysLeft);
  const shares = shareOut(totalSessions, SUBTESTS.map(weight));
  const rows = SUBTESTS.map((subTest, i): PlanRow => {
    const gap = gapOf(subTest);
    return {
      subTest,
      estimate: input.estimates[subTest],
      gap,
      sessions: shares[i],
      done: input.doneThisWeek[subTest],
      why: gap === null ? "Not practised yet: do one to see where you are." : gap === 0 ? `At your target (${goal}) now: keep it there.` : `About ${gap} points below your target (${goal}).`,
    };
  }).sort((a, b) => weight(b.subTest) - weight(a.subTest) || SUBTESTS.indexOf(a.subTest) - SUBTESTS.indexOf(b.subTest));
  const weeksLeft = Math.max(0, Math.ceil(daysLeft / 7));
  const mocks = daysLeft <= 3 ? 0 : daysLeft <= 56 ? 1 : Math.floor(utcDay(weekStart(input.now)) / 7) % 2;
  return { daysLeft, weeksLeft, ...phaseOf(daysLeft), mocks, mocksDone: input.mocksThisWeek, rows, totalSessions };
}

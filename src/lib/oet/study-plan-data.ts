// RR-472 · what the study plan and the score chart read from the database. No score is computed here: every value comes from
// toAttemptScore / attemptScoreValue (pool.ts), the same rule the progress cards use.
import type { OetSubTest } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { attemptScoreValue, toAttemptScore } from "@/lib/oet/pool";
import { buildStudyPlan, SUBTESTS, TARGET_GRADES, weekStart, type StudyPlan, type TargetGrade } from "@/lib/oet/study-plan";

export type ScorePoint = { at: Date; lo: number; hi: number; value: number };
export type ScoreHistory = Record<OetSubTest, ScorePoint[]>;
const CHART_POINTS = 20;

export async function scoreHistory(userId: string): Promise<ScoreHistory> {
  const lists = await Promise.all(
    SUBTESTS.map((subTest) =>
      prisma.oetAttempt.findMany({
        where: { userId, subTest, status: "SCORED" },
        orderBy: { submittedAt: "desc" },
        take: CHART_POINTS,
        select: { subTest: true, feedback: true, pointsEarned: true, pointsMax: true, gradeEstimate: true, submittedAt: true, updatedAt: true },
      }),
    ),
  );
  return Object.fromEntries(
    SUBTESTS.map((s, i) => [
      s,
      lists[i]
        .filter((a) => a.gradeEstimate !== null)
        .map((a) => toAttemptScore(a))
        .map((a) => ({ at: a.at, lo: a.lo, hi: a.hi, value: attemptScoreValue(a) }))
        .reverse(),
    ]),
  ) as ScoreHistory;
}

export type SavedPlan = { examDate: Date; targetGrade: TargetGrade };

/** The saved plan, or null. Fails soft: a progress page must not fall over because of the plan. */
export async function savedPlan(userId: string): Promise<SavedPlan | null> {
  try {
    const row = await prisma.oetStudyPlan.findUnique({ where: { userId } });
    if (!row || !TARGET_GRADES.includes(row.targetGrade as TargetGrade)) return null;
    return { examDate: row.examDate, targetGrade: row.targetGrade as TargetGrade };
  } catch (e) {
    console.error(`[oet.plan] could not read the plan: ${e instanceof Error ? e.name : "error"}`);
    return null;
  }
}

export async function loadStudyPlan(userId: string, plan: SavedPlan, history: ScoreHistory, now: Date): Promise<StudyPlan> {
  const since = weekStart(now);
  const [practice, mocksThisWeek] = await Promise.all([
    prisma.oetSession.findMany({
      where: { userId, mode: "PRACTICE_SET", attempts: { some: { status: "SCORED", submittedAt: { gte: since } } } },
      select: { subTest: true },
    }),
    prisma.oetSession.count({ where: { userId, mode: "MOCK", status: "COMPLETED", completedAt: { gte: since } } }),
  ]);
  const done = (s: OetSubTest) => practice.filter((p) => p.subTest === s).length;
  return buildStudyPlan({
    examDate: plan.examDate,
    target: plan.targetGrade,
    now,
    estimates: Object.fromEntries(SUBTESTS.map((s) => [s, history[s].at(-1)?.value ?? null])) as Record<OetSubTest, number | null>,
    doneThisWeek: Object.fromEntries(SUBTESTS.map((s) => [s, done(s)])) as Record<OetSubTest, number>,
    mocksThisWeek,
  });
}

// /plan — the exam date, the days left, and what to do this week (RR-472). The plan is computed from the learner's own results
// on every visit (src/lib/oet/study-plan.ts); only the date and the target grade are stored.
import Link from "next/link";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { formatDateUTC } from "@/lib/format-date";
import { PROFESSIONS } from "@/lib/oet/professions";
import { SUBTEST_LABEL } from "@/lib/oet/types";
import { parseExamDate, TARGET_GRADES, TARGET_SCORE, type TargetGrade } from "@/lib/oet/study-plan";
import { loadStudyPlan, savedPlan, scoreHistory } from "@/lib/oet/study-plan-data";
import type { OetSubTest } from "@prisma/client";

export const dynamic = "force-dynamic";
export const metadata = { title: "Study plan", description: "Your OET exam date, the days left and a weekly plan for your weakest sub-tests." };

const UNIT: Record<OetSubTest, [string, string]> = {
  LISTENING: ["Listening set", "Listening sets"],
  READING: ["Reading set", "Reading sets"],
  WRITING: ["letter", "letters"],
  SPEAKING: ["role-play", "role-plays"],
};

async function save(formData: FormData) {
  "use server";
  const user = await requireUser();
  const examDate = parseExamDate(String(formData.get("examDate") ?? ""), new Date());
  const targetGrade = String(formData.get("targetGrade") ?? "");
  if (!examDate || !TARGET_GRADES.includes(targetGrade as TargetGrade)) redirect("/plan?check=1");
  await prisma.oetStudyPlan.upsert({ where: { userId: user.id }, create: { userId: user.id, examDate, targetGrade }, update: { examDate, targetGrade } });
  redirect("/plan");
}

const field = "mt-1 min-h-[48px] w-full rounded-xl border border-almi-bg-peach bg-white px-4 text-base text-almi-ink";

export default async function PlanPage({ searchParams }: { searchParams: Promise<{ check?: string }> }) {
  const user = await requireUser();
  const { check } = await searchParams;
  const now = new Date();
  const saved = await savedPlan(user.id);
  const plan = saved ? await loadStudyPlan(user.id, saved, await scoreHistory(user.id), now) : null;
  const practice = `/practice/${PROFESSIONS[user.targetProfession ?? "NURSING"].slug}`;
  const past = plan !== null && plan.daysLeft < 0;

  const form = (
    <form action={save} data-testid="plan-form" className="grid gap-4 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
      <label className="block text-sm font-semibold text-almi-ink">
        Exam date
        <input type="date" name="examDate" required defaultValue={saved && !past ? saved.examDate.toISOString().slice(0, 10) : undefined} className={field} />
      </label>
      <label className="block text-sm font-semibold text-almi-ink">
        Grade you need
        <select name="targetGrade" defaultValue={saved?.targetGrade ?? "B"} className={field}>
          {TARGET_GRADES.map((g) => <option key={g} value={g}>{g} ({TARGET_SCORE[g]} or more)</option>)}
        </select>
      </label>
      <button type="submit" className="min-h-[48px] rounded-full bg-almi-coral px-6 text-sm font-semibold text-almi-ink hover:bg-almi-coral-deep">
        {saved ? "Update" : "Make my plan"}
      </button>
    </form>
  );

  return (
    <main className="mx-auto w-full max-w-3xl space-y-6" data-testid="plan-page">
      <header>
        <h1 className="text-2xl font-semibold text-almi-ink">Study plan</h1>
        <p className="mt-1 text-sm text-almi-text-muted">A plan for this week, with the most time for the sub-tests furthest below your target. It changes as your results change.</p>
      </header>
      {check && <p role="alert" className="text-sm font-medium text-almi-coral-deep">Choose an exam date after today and within the next two years.</p>}

      {plan && !past && saved ? (
        <>
          <section data-testid="countdown" className="rounded-2xl border border-almi-coral/30 bg-almi-paper px-5 py-5">
            <p className="text-4xl font-semibold text-almi-ink"><span data-testid="days-left">{plan.daysLeft}</span> {plan.daysLeft === 1 ? "day" : "days"}</p>
            <p className="mt-1 text-sm text-almi-text">{plan.daysLeft === 0 ? "Your exam is today. Good luck." : `to your exam on ${formatDateUTC(saved.examDate)}`}. Target: Grade {saved.targetGrade} in every sub-test.</p>
          </section>

          <section data-testid="week-plan" className="rounded-2xl border border-almi-bg-peach bg-almi-paper px-5 py-5">
            <h2 className="text-lg font-semibold text-almi-ink">This week: {plan.phase}</h2>
            <p className="mt-1 text-sm text-almi-text">{plan.phaseAdvice}</p>
            <ol className="mt-4 divide-y divide-almi-bg-peach">
              {plan.rows.map((r) => (
                <li key={r.subTest} data-testid="plan-row" data-subtest={r.subTest} data-sessions={r.sessions} className="flex flex-wrap items-center justify-between gap-3 py-3">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-almi-ink">{SUBTEST_LABEL[r.subTest]}: {r.sessions} {UNIT[r.subTest][r.sessions === 1 ? 0 : 1]}</p>
                    <p className="mt-0.5 text-xs text-almi-text-muted">{r.why} Done this week: {Math.min(r.done, r.sessions)} of {r.sessions}{r.done >= r.sessions ? " ✓" : ""}</p>
                  </div>
                  <Link href={practice} className="inline-flex min-h-[44px] items-center rounded-full border border-almi-ink/15 px-4 text-sm font-semibold text-almi-ink hover:border-almi-coral">Practise →</Link>
                </li>
              ))}
              {plan.mocks > 0 && (
                <li data-testid="plan-mock" className="flex flex-wrap items-center justify-between gap-3 py-3">
                  <div>
                    <p className="text-sm font-semibold text-almi-ink">1 full mock</p>
                    <p className="mt-0.5 text-xs text-almi-text-muted">All four sub-tests in OET order, with the real timings.{plan.mocksDone > 0 ? " Done this week ✓" : ""}</p>
                  </div>
                  <Link href="/practice" className="inline-flex min-h-[44px] items-center rounded-full border border-almi-ink/15 px-4 text-sm font-semibold text-almi-ink hover:border-almi-coral">Open →</Link>
                </li>
              )}
            </ol>
          </section>
          <details className="rounded-2xl border border-almi-bg-peach bg-almi-paper">
            <summary className="flex min-h-[48px] cursor-pointer items-center px-5 text-sm font-semibold text-almi-ink">Change the date or the grade</summary>
            <div className="px-5 pb-5">{form}</div>
          </details>
        </>
      ) : (
        <section className="rounded-2xl border border-almi-bg-peach bg-almi-paper px-5 py-5">
          {past && <p className="mb-4 text-sm text-almi-text">Your exam date has passed. If you are sitting OET again, set the new date.</p>}
          {form}
        </section>
      )}
      <p className="text-xs text-almi-text-muted">
        The plan uses our practice estimates, not OET scores. Check the grades you need with your own regulator. Your chart is on <Link href="/progress" className="underline">My Progress</Link>.
      </p>
    </main>
  );
}

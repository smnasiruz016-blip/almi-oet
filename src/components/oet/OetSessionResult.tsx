// (OET's published scale and bands are cited in docs/sources/README.md.)
// Full-mock / practice-set aggregate. OET scores each sub-test independently, so
// we show one practice estimate per sub-test that the session touched, and never
// a composite/overall of our own. The honest range + grade per sub-test comes
// from aggregateSession.
//
// This comment used to justify that with "(OET has none)", and was then changed
// to assert the opposite — that OET has reported an overall score since a given
// date. 🔴 BOTH were written without an artefact. Whether OET reports an overall
// is DISPUTED and unresolved: see PRODUCT_SOURCE_OF_TRUTH_AlmiOET.md §1.6, where
// the owner's own reading of OET's page says it does not. Nothing here asserts
// either way any more. The justification, unchanged, is
// overallScoreSupported() in scale.ts: we will not derive a number by a method
// OET has not published to us.

import Link from "next/link";
import type React from "react";
import type { OetAttempt, OetItem, OetSession, OetSubTest } from "@prisma/client";
import type { ChainView } from "@/lib/oet/chain";
import { ChainNext } from "@/components/oet/ChainNext";
import { aggregateSession } from "@/lib/oet/session";
import { OET_BENCHMARK_B } from "@/lib/oet/scale";
import { SUBTEST_LABEL } from "@/lib/oet/types";
import { GradeEstimate, ESTIMATE_DISCLAIMER } from "@/components/oet/GradeEstimate";
import { ObjectiveReview } from "@/components/oet/OetResult";
import { ModelAnswer } from "@/components/oet/ModelAnswer"; // B2/B3
import { OET_TASKS } from "@/lib/oet/registry";

const SUBTEST_ORDER: OetSubTest[] = ["LISTENING", "READING", "WRITING", "SPEAKING"];

export function OetSessionResult({
  session,
  attempts,
  chain = null,
  continueAction,
  paywall = null,
}: {
  session: OetSession;
  attempts: (OetAttempt & { item: OetItem })[];
  /** 48-hour taste / unpaid: the next set is locked — the paywall replaces the
   *  chain, so the end of a free set is an offer, never a dead end. */
  paywall?: React.ReactNode;
  /** The next-exercise chain for a practice set. Null for a mock, which has no
   *  single task type to continue within. Every number in it is read from the
   *  database by chainView() — none is written down here. */
  chain?: ChainView | null;
  continueAction?: (formData: FormData) => void | Promise<void>;
}) {
  const estimates = aggregateSession(attempts);
  const touched = SUBTEST_ORDER.filter((s) => estimates[s] !== null);
  const isMock = session.mode === "MOCK";
  // OET requires the benchmark grade in EVERY sub-test, so count per sub-test —
  // never average into a composite. A/B mean the midpoint is at/above 350.
  const atBenchmark = touched.filter((s) => {
    const g = estimates[s]?.grade;
    return g === "A" || g === "B";
  }).length;

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <header>
        <p className="text-xs font-bold uppercase tracking-wider text-almi-accent-deep">
          {session.mode === "MOCK" ? "Full mock" : "Practice set"} · result
        </p>
        <h1 className="mt-1 text-2xl font-semibold text-almi-ink">Your practice estimates</h1>
        <p className="mt-2 text-sm text-almi-text">
          Each sub-test is estimated on its own 0–500 scale with a grade of A, B, C+ or C. We
          don&apos;t give an overall score, because we won&apos;t put a number next to your
          results that we invented.
        </p>
      </header>

      <div className="space-y-3">
        {touched.map((s) => (
          <GradeEstimate key={s} label={SUBTEST_LABEL[s]} estimate={estimates[s]} />
        ))}
      </div>

      {isMock && touched.length > 0 && (
        <div className="rounded-2xl border border-almi-coral/30 bg-almi-coral/5 p-5">
          <p className="text-sm font-semibold text-almi-ink">
            {atBenchmark} of {touched.length} sub-tests at Grade B ({OET_BENCHMARK_B}) in this run
          </p>
          <p className="mt-1 text-sm text-almi-text">
            Most regulators ask for at least Grade B in <span className="font-semibold">every</span>{" "}
            sub-test — they don&apos;t average them. Use the per-sub-test grades above to see where to
            focus next. Confirm the exact grades you need with your own regulator.
          </p>
        </div>
      )}

      {/* RR-346 (B1): the mock's answers and explanations — held back during the mock, shown here, item by item */}
      {isMock && (
        <section data-mock-review className="space-y-3">
          <h2 className="text-lg font-semibold text-almi-ink">Review your answers</h2>
          {attempts
            .filter((a) => a.status === "SCORED" && (a.subTest === "LISTENING" || a.subTest === "READING"))
            .map((a) => {
              const def = Object.values(OET_TASKS).find((t) => t.taskType === a.taskType);
              return def ? (
                <details key={a.id} className="rounded-2xl border border-almi-bg-peach bg-almi-paper p-4">
                  <summary className="cursor-pointer text-sm font-semibold text-almi-ink">
                    {def.label} · {a.item.title} · {a.pointsEarned}/{a.pointsMax}
                  </summary>
                  <div className="mt-3"><ObjectiveReview def={def} item={a.item} attempt={a} /></div>
                </details>
              ) : null;
            })}
          {/* B2/B3: the Writing and Speaking items' model answers — held back during the mock, shown here */}
          {attempts
            .filter((a) => a.status === "SCORED" && (a.subTest === "WRITING" || a.subTest === "SPEAKING"))
            .map((a) => (
              <div key={a.id} data-mock-model className="space-y-2">
                <p className="text-sm font-semibold text-almi-ink">{a.item.title}</p>
                <ModelAnswer item={a.item} attemptId={a.id} />
              </div>
            ))}
        </section>
      )}

      <p className="rounded-xl border border-almi-bg-peach bg-almi-paper px-4 py-3 text-xs text-almi-text-muted">
        {ESTIMATE_DISCLAIMER}
      </p>

      {/* The chain, rendered by the SAME component the per-item result uses —
          see src/components/oet/ChainNext.tsx. A mock has no single task type to
          continue within, so it keeps the old ending. */}
      {paywall ? (
        paywall
      ) : chain && continueAction ? (
        <ChainNext chain={chain} continueAction={continueAction} />
      ) : (
        <Link
          href="/practice"
          className="inline-flex min-h-[44px] items-center justify-center rounded-full bg-almi-coral px-6 py-3 text-sm font-semibold text-almi-ink hover:bg-almi-coral-deep"
        >
          Back to practice →
        </Link>
      )}
    </div>
  );
}

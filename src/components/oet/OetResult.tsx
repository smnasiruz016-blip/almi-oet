// Honest single-attempt / step result. Shows the per-sub-test practice estimate
// (0–500 range + a grade of A, B, C+ or C), the points earned, and any AI trait feedback. OET
// has no composite/overall, so a single attempt simply shows its own sub-test
// estimate. Rich per-task review UIs land with each family's phase.

import Link from "next/link";
import type { OetAttempt, OetItem } from "@prisma/client";
import type { TaskDef } from "@/lib/oet/registry";
import { SUBTEST_LABEL } from "@/lib/oet/types";
import type { GradeEstimate as GradeEstimateValue } from "@/lib/oet/scale";
import { shownEstimate } from "@/lib/oet/productive-scale";
import { GradeEstimate, ESTIMATE_DISCLAIMER } from "@/components/oet/GradeEstimate";
import { buildObjectiveReview } from "@/lib/oet/review";
import { ModelAnswer } from "@/components/oet/ModelAnswer";
import { lessonForTask, lessonForTrait, lessonHref } from "@/lib/oet/lessons";

/** "Learn how this is marked →": the lesson for one criterion or one Reading/Listening part. */
function LessonLink({ href, label }: { href: string; label: string }) {
  return (
    <Link href={href} data-lesson-href={href} className="inline-flex min-h-[44px] items-center text-sm font-semibold text-almi-accent-deep underline">
      {label}
    </Link>
  );
}

export function ObjectiveReview({ def, item, attempt }: { def: TaskDef; item: OetItem; attempt: OetAttempt }) {
  const review = buildObjectiveReview(def.taskType, item.payload, attempt.response, item.slug);
  if (!review || review.total === 0) return null;
  return (
    <section className="rounded-2xl border border-almi-bg-peach bg-almi-bg p-5">
      <h2 className="text-sm font-bold uppercase tracking-wider text-almi-text-muted">
        Answer review · {review.correct}/{review.total} correct
      </h2>
      <ul className="mt-3 space-y-3">
        {review.rows.map((r, i) => (
          <li key={i} className="rounded-xl border border-almi-bg-peach bg-almi-paper px-4 py-3">
            <div className="flex items-start gap-2">
              <span aria-hidden className={r.ok ? "text-almi-teal" : "text-almi-coral-deep"}>
                {r.ok ? "✓" : "✗"}
              </span>
              <p className="text-sm font-medium text-almi-ink">{r.label}</p>
            </div>
            <p className="mt-1 pl-6 text-sm text-almi-text">
              Your answer: <span className={r.ok ? "text-almi-teal" : "text-almi-coral-deep"}>{r.your}</span>
            </p>
            {!r.ok && (
              <p className="pl-6 text-sm text-almi-text">
                Correct: <span className="font-medium text-almi-ink">{r.correct}</span>
              </p>
            )}
            {/* RR-346 (B1): the item's own explanation — after marking only (practice step, or the mock's final review) */}
            {r.explanation && (
              <div data-explanation className="mt-2 space-y-1 pl-6 text-sm text-almi-text">
                <p><span className="font-semibold text-almi-ink">Why: </span>{r.explanation.why}</p>
                {r.explanation.evidence && (
                  <p className="text-almi-text-muted">
                    <span className="font-semibold">In the text: </span>&ldquo;{r.explanation.evidence}&rdquo;
                  </p>
                )}
                {r.explanation.note && (
                  <p><span className="font-semibold text-almi-coral-deep">{r.ok ? "Note: " : "Your answer: "}</span>{r.explanation.note}</p>
                )}
              </div>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

type AnyFeedback =
  | ({
      strengths?: string[];
      improvements?: string[];
      overallComment?: string;
    } & Record<string, unknown>)
  | null;

const TRAIT_LABEL: Record<string, string> = {
  purpose: "Purpose",
  content: "Content",
  concisenessAndClarity: "Conciseness & clarity",
  genreAndStyle: "Genre & style",
  organisationAndLayout: "Organisation & layout",
  language: "Language",
  intelligibility: "Intelligibility",
  fluency: "Fluency",
  appropriatenessOfLanguage: "Appropriateness of language",
  resourcesOfGrammarAndExpression: "Grammar & expression",
  relationshipBuilding: "Relationship building",
  understandingPatientPerspective: "Patient's perspective",
  providingStructure: "Providing structure",
  informationGathering: "Information gathering",
  informationGiving: "Information giving",
};
const TRAIT_LEVELS = new Set(["strong", "adequate", "limited"]);
const TRAIT_TONE: Record<string, string> = {
  strong: "bg-almi-teal/15 text-almi-teal",
  adequate: "bg-almi-accent/15 text-almi-accent-deep",
  limited: "bg-almi-coral/15 text-almi-coral-deep",
};

function TraitGrid({ feedback }: { feedback: AnyFeedback }) {
  if (!feedback) return null;
  const traits = Object.entries(feedback).filter(
    ([, v]) => typeof v === "string" && TRAIT_LEVELS.has(v as string),
  ) as [string, string][];
  if (traits.length === 0) return null;
  return (
    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
      {traits.map(([k, v]) => {
        const lesson = lessonForTrait(k);
        return (
          <div key={k} className="rounded-lg border border-almi-bg-peach bg-almi-paper px-3 py-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm text-almi-text">{TRAIT_LABEL[k] ?? k}</span>
              <span className={`rounded-full px-2 py-0.5 text-xs font-semibold capitalize ${TRAIT_TONE[v] ?? ""}`}>{v}</span>
            </div>
            {lesson && <LessonLink href={lessonHref(lesson)} label="Learn how this is marked →" />}
          </div>
        );
      })}
    </div>
  );
}

function FeedbackBlock({ feedback }: { feedback: AnyFeedback }) {
  if (!feedback) return null;
  return (
    <div className="space-y-4">
      <TraitGrid feedback={feedback} />
      {feedback.overallComment && <p className="text-sm text-almi-text">{feedback.overallComment}</p>}
      {feedback.strengths && feedback.strengths.length > 0 && (
        <div>
          <p className="text-xs font-bold uppercase tracking-wider text-almi-teal">What worked</p>
          <ul className="mt-1 space-y-1 text-sm text-almi-text">
            {feedback.strengths.map((s, i) => (
              <li key={i} className="flex gap-2"><span aria-hidden className="text-almi-teal">✓</span>{s}</li>
            ))}
          </ul>
        </div>
      )}
      {feedback.improvements && feedback.improvements.length > 0 && (
        <div>
          <p className="text-xs font-bold uppercase tracking-wider text-almi-accent-deep">Improvement opportunities</p>
          <ul className="mt-1 space-y-1 text-sm text-almi-text">
            {feedback.improvements.map((s, i) => (
              <li key={i} className="flex gap-2"><span aria-hidden className="text-almi-accent-deep">→</span>{s}</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

export function OetResult({
  def,
  item,
  attempt,
  variant = "single",
  mode = null,
  modelLocked = false,
}: {
  def: TaskDef;
  item: OetItem;
  attempt: OetAttempt;
  variant?: "single" | "step";
  /** 48-hour taste / unpaid: the model letter / role-play shows the paywall instead */
  modelLocked?: boolean;
  /** RR-346: the session's mode. In a MOCK step the answers and explanations are NOT shown — they wait for the mock's final review. */
  mode?: "MOCK" | "PRACTICE_SET" | null;
}) {
  const inMock = variant === "step" && mode === "MOCK";
  const estimate: GradeEstimateValue | null = attempt.gradeEstimate === null ? null : shownEstimate(attempt);
  const feedback = (attempt.feedback as AnyFeedback) ?? null;

  return (
    <div className="space-y-6">
      <header>
        <p className="text-xs font-bold uppercase tracking-wider text-almi-accent-deep">
          {def.label} · practice result
        </p>
        <h1 className="mt-1 text-2xl font-semibold text-almi-ink">
          {variant === "step" ? "This question" : "Your practice estimate"}
        </h1>
        <p className="mt-2 text-sm text-almi-text-muted">
          {attempt.pointsEarned} / {attempt.pointsMax} practice points · {item.title}
        </p>
      </header>

      <GradeEstimate label={`${SUBTEST_LABEL[attempt.subTest]} (this item)`} estimate={estimate} />

      {inMock ? (
        <p data-mock-review-later className="rounded-xl border border-almi-bg-peach bg-almi-paper px-4 py-3 text-sm text-almi-text">
          Your answers are saved. The correct answers and their explanations are shown at the end of the mock, as in a real test.
        </p>
      ) : (
        <ObjectiveReview def={def} item={item} attempt={attempt} />
      )}

      {(() => {
        const lesson = lessonForTask(def.taskType);
        return lesson ? <LessonLink href={lessonHref(lesson)} label={`Learn how this is marked: ${lesson.title} →`} /> : null;
      })()}

      {feedback && (
        <section className="rounded-2xl border border-almi-bg-peach bg-almi-bg p-5">
          <h2 className="text-sm font-bold uppercase tracking-wider text-almi-text-muted">Feedback</h2>
          <div className="mt-3"><FeedbackBlock feedback={feedback} /></div>
        </section>
      )}

      {/* B2/B3: the model letter / model role-play — after the attempt; in a MOCK it waits for the final review, like the answers */}
      {!inMock && <ModelAnswer item={item} attemptId={attempt.id} locked={modelLocked} />}

      {variant === "single" && (
        <>
          <p className="rounded-xl border border-almi-bg-peach bg-almi-paper px-4 py-3 text-xs text-almi-text-muted">
            {ESTIMATE_DISCLAIMER} We show a range, not a single number, because honest prep means
            showing the uncertainty.
          </p>
          <Link
            // This component has no profession in scope, and /practice/<task-slug>
            // is no longer a route. The chooser knows the learner's profession and
            // sends them straight through, so this is one hop rather than a guess.
            href="/practice"
            className="inline-flex min-h-[44px] items-center justify-center rounded-full bg-almi-coral px-6 py-3 text-sm font-semibold text-almi-ink hover:bg-almi-coral-deep"
          >
            Practise again →
          </Link>
        </>
      )}
    </div>
  );
}

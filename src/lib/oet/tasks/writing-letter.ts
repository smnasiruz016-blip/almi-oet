// WRITING — clinical letter (per-profession, AI).
//
// The candidate reads case notes and writes a profession-specific letter
// (referral / transfer / discharge / advice), 180–200 words. An AI rater collects
// evidence, then gives each of the SIX official OET writing criteria its own mark
// (criteria.ts). The marks become conservative practice points and an honest
// 0–500 estimate — never a real OET score.
//
// The big difference from a generic writing grader: the rater is given the CASE
// NOTES as well as the letter, and judges whether the candidate selected the
// RIGHT clinical information for the recipient and used the correct letter genre
// — clinical relevance, not just language.
//
// The AI call itself, and why its answer is always readable: mark.ts.

import { z } from "zod";
import { words } from "@/lib/oet/words";
import { LETTER_TYPES } from "@/lib/oet/types";
import { TRAIT_LEVELS } from "@/lib/oet/trait-levels";
import { levelsOf, pointsOf, writingFraction, WRITING_CRITERIA, WRITING_POINTS } from "@/lib/oet/criteria";
import { askMarker, closing, languageEvidence, list, marksSchema, MARKING_RULES, obj, oneOf, text } from "@/lib/oet/tasks/mark";
import { professionGrading, professionHeading } from "@/lib/oet/profession-grading";

/** B2 (29 Oct 2026) · an original model letter for the item, with why it is written so — optional: most items have none yet.
 *  Built by scripts/seed/gen/_build_model_letters.mts and checked by scripts/gates/model-letters.ts (180–200 words by
 *  src/lib/oet/words.ts, every number found in the item's own case notes, the slug present). */
export const modelLetterSchema = z.object({
  header: z.array(z.string()),
  salutation: z.string(),
  re: z.string(),
  body: z.array(z.string()).min(2),
  valediction: z.string(),
  signoff: z.array(z.string()).min(1),
  bodyWords: z.number().int().min(180).max(200),
  commentary: z.object({ opening: z.string(), selection: z.string(), organisation: z.string(), tone: z.string() }),
  notesUsed: z.array(z.string()),
  notesLeftOut: z.array(z.string()),
  safety: z.array(z.object({ point: z.string(), where: z.string() })),
});
export type ModelLetter = z.infer<typeof modelLetterSchema>;

/** RR-472 · short notes on how the model letter meets three of the six criteria. Shown after submit, next to the letter. */
export const criterionNotesSchema = z.array(z.object({ criterion: z.string().min(1), note: z.string().min(1) })).min(1);
export type CriterionNotes = z.infer<typeof criterionNotesSchema>;

export const writingLetterPayloadSchema = z.object({
  caseNotes: z.string(),
  recipient: z.string(),
  taskInstruction: z.string(),
  letterType: z.enum(LETTER_TYPES),
  wordMin: z.number().int().nonnegative(),
  wordMax: z.number().int().nonnegative(),
  modelLetter: modelLetterSchema.optional(),
  criterionNotes: criterionNotesSchema.optional(),
});
export type WritingLetterPayload = z.infer<typeof writingLetterPayloadSchema>;

export const writingLetterResponseSchema = z.object({ text: z.string() });
export type WritingLetterResponse = z.infer<typeof writingLetterResponseSchema>;

const TRAIT = z.enum(TRAIT_LEVELS);

// The six official OET writing assessment criteria.
export const writingFeedbackSchema = z.object({
  purpose: TRAIT, // is the purpose of the letter immediately clear?
  content: TRAIT, // is the right clinical information selected (and irrelevant info left out)?
  concisenessAndClarity: TRAIT, // appropriately concise; no unnecessary content
  genreAndStyle: TRAIT, // correct letter genre + register for the recipient
  organisationAndLayout: TRAIT, // logical paragraphing, salutation, sign-off
  language: TRAIT, // grammar, vocabulary, spelling, punctuation
  marks: z.record(z.string(), z.number()).optional(), // RR-472b: the mark behind each word; absent on older results
  strengths: z.array(z.string()),
  improvements: z.array(z.string()),
  overallComment: z.string(),
});
export type WritingLetterFeedback = z.infer<typeof writingFeedbackSchema>;

export type AiScore = {
  pointsEarned: number;
  pointsMax: number;
  fraction: number;
  feedback: WritingLetterFeedback;
  telemetry: { aiModel: string; costCents: number; latencyMs: number };
};

const mark = (max: number) => z.number().int().min(0).max(max);
/** What the marker returns. */
const writingMarkSchema = z.object({
  requests: z.array(z.object({ what: z.string(), state: z.enum(["clear", "vague", "missing"]) })),
  keyMissing: z.array(z.string()),
  inaccurate: z.array(z.string()),
  irrelevant: z.array(z.string()),
  marks: z.object({
    purpose: mark(3), content: mark(7), concisenessAndClarity: mark(7), genreAndStyle: mark(7), organisationAndLayout: mark(7), language: mark(7),
  }),
  strengths: z.array(z.string()),
  improvements: z.array(z.string()),
  overallComment: z.string(),
});
const WRITING_JSON = obj({
  requests: list(obj({ what: text, state: oneOf("clear", "vague", "missing") })),
  keyMissing: list(text), inaccurate: list(text), irrelevant: list(text),
  ...languageEvidence,
  marks: marksSchema(WRITING_CRITERIA),
  ...closing,
});

const LETTER_TYPE_HINT: Record<WritingLetterPayload["letterType"], string> = {
  referral: "a referral letter (asking another professional to take on or assess the patient)",
  transfer: "a transfer letter (handing over care, e.g. to another unit or facility)",
  discharge: "a discharge letter (handing over ongoing care after discharge)",
  advice: "a letter advising or informing a non-professional (e.g. the patient or a carer)",
  update: "an update letter (reporting progress to the clinician who referred the patient or shares their care)",
  request: "a request letter (asking another professional or organisation for one specific action that is not a referral)",
};

const SYSTEM = `You are an experienced, honest assessor of clinical letters for AlmiOET, an Occupational English Test (OET) practice tool for healthcare professionals. A candidate wrote a letter from case notes. You mark it on the SIX official OET writing criteria, one by one.

${MARKING_RULES}
- Judge only the letter the candidate wrote; do not invent clinical facts beyond the case notes.

STEP 1, THE EVIDENCE
- requests: what the notes say the reader must DO or know next (the plan, the requests, the follow-up, what needs contact the same day). For each: is it in the letter "clear", "vague" or "missing"? Where the notes name a warning sign or an instruction, "call if you are worried" is vague.
- keyMissing: other facts the reader needs to understand this case that are not in the letter (what happened, when, results, medicines and doses, risks). Not small details.
- inaccurate: statements in the letter that the notes contradict or do not contain: a changed date, dose, sequence, who does what, an invented finding, a misunderstood instruction. Compare line by line. Quote the letter briefly.
- irrelevant: details this reader does not need or already knows.
- languageErrors: the real errors of grammar, word choice, word form, missing words and spelling. Give up to 10, quoted, each "slip" (unnoticed by a busy reader), "noticeable" (the reader notices, meaning is clear) or "confusing" (the reader must stop or could misread).
- errorRate: errors in the whole letter: "almost none", "few", "regular" (about one in most sentences), "many".

STEP 2, THE MARKS
purpose, 0 to 3
 3 the reason for writing is clear in the opening lines, specific to this case, and opened out into exact requests later
 2 clear early, but general, or the requests are only partly spelled out
 1 found only by reading on, or misses what the letter is really for, or leaves out something the reader needs to keep the patient safe, or misunderstands who the reader is
 0 not there
content, 0 to 7
 7 every key fact and request, all accurate; 6 one small omission; 5 the key facts are there and accurate, some lesser ones missing
 4 a request or a key fact is missing or vague, or one fact is not accurate; 3 several of these, or one that could change the reader's action; 2 or less: the case cannot be understood or is seriously misreported
concisenessAndClarity, 0 to 7
 7 only what this reader needs, summarised; 6 almost; 5 some unneeded detail that does not get in the way
 4 unneeded detail, repetition or length slows the reader; 3 the main points are hard to find; 2 or less: hardly summarised
genreAndStyle, 0 to 7
 7 exact professional tone for this reader, terms and abbreviations suited to them; 5 right tone with small lapses; 4 repeated lapses: too casual, too humble, judgemental, or ignores what the reader already knows; 3 or less: the register does not suit a clinical letter
organisationAndLayout, 0 to 7
 7 paragraphs each with one job, in the order this reader needs, the important things easy to see, full letter layout; 5 sensible order and standard layout with a paragraph that mixes or drifts; 4 the order or the paragraphing makes the reader search, or layout parts are missing; 3 or less: disjointed
language, 0 to 7 (the English only)
 7 wide, precise, hardly an error; 6 a few slips; 5 errors are noticed but never confuse; 4 regular errors, or one or two that confuse; 3 errors in most sentences or several that confuse; 2 or less: often hard to understand
For the five 0 to 7 criteria, 5 is safe, usable professional work that still has faults; 4 is not quite that. Real letters at 5 usually leave out some lesser facts, run long and contain language errors, as long as the reader gets the right picture.

THEN, for the candidate: strengths (1-3, short and specific), improvements (1-3, short, specific, actionable; the one that would raise the mark most comes first), overallComment (one or two honest sentences).`;

/** The system prompt for one profession. The profession block is appended to the
 *  SAME cached system text (it is static per profession), so this costs one cache
 *  entry per profession rather than a per-request token regression.
 *
 *  An unknown or missing profession returns today's generic prompt UNCHANGED —
 *  a grade must never fail over a profession we don't have context for. */
function systemFor(profession: string | null | undefined): string {
  const grading = professionGrading(profession);
  if (!grading) return SYSTEM;
  return `${SYSTEM}

PROFESSION CONTEXT (${professionHeading(profession!)})
${grading.writingContext}

Judge "content", "genreAndStyle" and clinical relevance against THESE professional norms — not generic ones. A letter that reads well but selects the wrong information for this reader, or uses the wrong register for this profession, has not met the criteria.`;
}

/** The letter's length, counted the one way this project counts words.
 *
 *  🔴 It used to split on whitespace and count everything, so a bare dash was a
 *  word. This number reaches the learner twice — it sets the length multiplier
 *  and it is the figure the AI grader is TOLD the candidate wrote — so
 *  over-counting invented a penalty against OET's 180-200 guide. Ruled by the
 *  owner on 7 September 2026; see src/lib/oet/words.ts. */
export function wordCount(s: string): number {
  return words(s);
}

/** Multiplier for a letter that is too SHORT: at well under half the task's length there is not enough writing to show the criteria.
 *
 *  Over-length has no multiplier any more (it was 0.85 above 300 words). The marker is told the word count and prices length under
 *  "concisenessAndClarity"; OET gave B to several samples well over the limit, and the scale is calibrated without a second penalty. */
export function lengthPenalty(words: number, wordMin: number): number {
  return words < wordMin * 0.6 ? 0.6 : 1;
}

/** Build the exact system + user messages the grader sends. Exported so a proof
 *  can assert on the REAL prompt rather than a reimplementation of it — the
 *  evaluator below calls this same function. */
export function buildWritingPrompt(input: {
  payload: WritingLetterPayload;
  response: WritingLetterResponse;
  profession?: string | null;
}): { system: string; userMessage: string } {
  const { payload, response, profession } = input;
  const words = wordCount(response.text);
  return {
    system: systemFor(profession),
    userMessage: `Letter type: ${LETTER_TYPE_HINT[payload.letterType]}.
Expected length: ${payload.wordMin}–${payload.wordMax} words. The candidate wrote ${words} words.
Recipient: ${payload.recipient}
Task: ${payload.taskInstruction}

CASE NOTES (the source the candidate had to work from):
${payload.caseNotes}

CANDIDATE'S LETTER:
${response.text}

Collect the evidence, then mark the six criteria.`,
  };
}

/** Mark a clinical letter on the six OET writing criteria. Returns practice points, the 0..1 fraction the estimate is read from
 *  (productive-scale.ts), the feedback and cost telemetry. */
export async function evaluateWritingLetter(input: {
  payload: WritingLetterPayload;
  response: WritingLetterResponse;
  userId: string;
  /** The ITEM's profession (OetItem.profession), not User.targetProfession — a
   *  user may practise a profession other than their target, and the case notes
   *  belong to the item. Null/unknown falls back to the generic prompt. */
  profession?: string | null;
}): Promise<AiScore> {
  const { payload, response, userId, profession } = input;
  const { system, userMessage } = buildWritingPrompt({ payload, response, profession });
  const { result, telemetry } = await askMarker({
    system, user: userMessage, schema: WRITING_JSON, zod: writingMarkSchema, userId, feature: "writing-letter.evaluate",
  });
  const { marks, strengths, improvements, overallComment } = result;
  const short = lengthPenalty(wordCount(response.text), payload.wordMin);
  return {
    pointsEarned: Math.round(pointsOf(marks) * short),
    pointsMax: WRITING_POINTS,
    fraction: writingFraction(marks) * short,
    feedback: { ...levelsOf(marks, WRITING_CRITERIA), marks, strengths, improvements, overallComment },
    telemetry,
  };
}

// SPEAKING — role-play (per-profession, AI).
//
// The candidate plays their professional role in a patient consultation (two
// role-plays per test). We grade a TRANSCRIPT of what they said — never accent or
// audio quality. An AI rater collects evidence, then marks each OET speaking
// criterion (criteria.ts), in TWO bands:
//
//   Linguistic criteria       — intelligibility, fluency, appropriateness of
//                                language, resources of grammar & expression.
//   Clinical communication     — relationship building, understanding the
//                                patient's perspective, providing structure,
//                                information gathering, information giving.
//
// The clinical-communication band is OET's real differentiator and is genuinely
// new vs a generic speaking grader: the rater is given the role-play card and the
// patient's concern, and judges whether the candidate addressed that concern,
// built rapport and structured the consultation.
//
// The AI call itself, and why its answer is always readable: mark.ts.

import { z } from "zod";
import { words } from "@/lib/oet/words";
import { TRAIT_LEVELS } from "@/lib/oet/trait-levels";
import { levelsOf, pointsOf, speakingFraction, SPEAKING_CRITERIA, SPEAKING_POINTS } from "@/lib/oet/criteria";
import { askMarker, closing, integer, languageEvidence, list, marksSchema, MARKING_RULES, obj, oneOf, text } from "@/lib/oet/tasks/mark";
import { professionGrading, professionHeading } from "@/lib/oet/profession-grading";

/** B3 (30 Oct 2026) · an original model role-play for the card, with how each card task is covered — optional: most cards have none yet.
 *  Built by scripts/seed/gen/_build_model_scripts.mts and checked by scripts/gates/model-scripts.ts (600–750 words, 24–40 turns, every
 *  card task mapped to a turn, every number on the card or in the allowed list, the slug present). */
export const modelScriptSchema = z.object({
  candidateLabel: z.string(),
  interlocutorLabel: z.string(),
  turns: z.array(z.object({ who: z.enum(["C", "I"]), text: z.string().min(1) })).min(24).max(40),
  words: z.number().int().min(600).max(750),
  coverage: z.array(z.object({ bullet: z.number().int().min(1), turns: z.array(z.number().int().min(1)).min(1), how: z.string() })),
  concern: z.object({ turns: z.array(z.number().int().min(1)).min(1), how: z.string() }),
  safety: z.array(z.object({ point: z.string(), turn: z.number().int().min(1) })).min(1),
  notes: z.string(),
});
export type ModelScript = z.infer<typeof modelScriptSchema>;

export const speakingRoleplayPayloadSchema = z.object({
  setting: z.string(),
  candidateRole: z.string(),
  patientRole: z.string(),
  candidateCard: z.string(),
  patientConcern: z.string(),
  prepSeconds: z.number().int().nonnegative(),
  speakSeconds: z.number().int().nonnegative(),
  modelScript: modelScriptSchema.optional(),
});
export type SpeakingRoleplayPayload = z.infer<typeof speakingRoleplayPayloadSchema>;

export const speakingRoleplayResponseSchema = z.object({ transcript: z.string() });
export type SpeakingRoleplayResponse = z.infer<typeof speakingRoleplayResponseSchema>;

const TRAIT = z.enum(TRAIT_LEVELS);

export const speakingFeedbackSchema = z.object({
  // Linguistic band
  intelligibility: TRAIT,
  fluency: TRAIT,
  appropriatenessOfLanguage: TRAIT,
  resourcesOfGrammarAndExpression: TRAIT,
  // Clinical communication band
  relationshipBuilding: TRAIT,
  understandingPatientPerspective: TRAIT,
  providingStructure: TRAIT,
  informationGathering: TRAIT,
  informationGiving: TRAIT,
  marks: z.record(z.string(), z.number()).optional(), // RR-472b: the mark behind each word; absent on older results
  strengths: z.array(z.string()),
  improvements: z.array(z.string()),
  overallComment: z.string(),
});
export type SpeakingRoleplayFeedback = z.infer<typeof speakingFeedbackSchema>;

export type AiScore = {
  pointsEarned: number;
  pointsMax: number;
  fraction: number;
  feedback: SpeakingRoleplayFeedback;
  telemetry: { aiModel: string; costCents: number; latencyMs: number };
};

const six = z.number().int().min(0).max(6);
const three = z.number().int().min(0).max(3);
/** What the marker returns. */
const speakingMarkSchema = z.object({
  cues: z.array(z.object({ what: z.string(), state: z.enum(["explored", "noticed", "missed"]) })),
  marks: z.object({
    intelligibility: six, fluency: six, appropriatenessOfLanguage: six, resourcesOfGrammarAndExpression: six,
    relationshipBuilding: three, understandingPatientPerspective: three, providingStructure: three, informationGathering: three, informationGiving: three,
  }),
  strengths: z.array(z.string()),
  improvements: z.array(z.string()),
  overallComment: z.string(),
});
const SPEAKING_JSON = obj({
  cues: list(obj({ what: text, state: oneOf("explored", "noticed", "missed") })),
  checks: list(text), signposts: list(text), openQuestions: integer, compoundQuestions: integer, longTurns: integer,
  ...languageEvidence,
  restarts: oneOf("few", "some", "many"),
  marks: marksSchema(SPEAKING_CRITERIA),
  ...closing,
});

const SYSTEM = `You are an experienced, honest assessor of clinical role-plays for AlmiOET, an Occupational English Test (OET) practice tool for healthcare professionals. You read a TRANSCRIPT of what a health professional said in a role-play with a patient, client or carer, and mark it on the nine official OET speaking criteria, one by one.

${MARKING_RULES}
- You cannot hear the candidate. NEVER judge pronunciation, accent or audio quality. Obvious transcription noise is not an error.
- The card's core task is the measure of the clinical communication criteria. Fluent, courteous English that never does the card's job, or answers an easier question than the one the person is worried about, has not met them.

STEP 1, THE EVIDENCE
- cues: each worry, feeling, doubt or objection the other person voices, and the concern named in the task. For each: was it "explored" (asked about or answered for this person), "noticed" (a short word of comfort or a quick answer, then on) or "missed"?
- checks: each time the candidate asks whether the person understands, agrees, has questions, or what they already know. Quote briefly. A tag such as "okay?" in passing does not count.
- signposts: each time the candidate says where the talk is going or orders the information. Quote briefly.
- openQuestions: the number of real open questions. compoundQuestions: the number of questions that ask several things at once or lead the answer.
- longTurns: the number of times the candidate gives a lot of information or advice without stopping for the other person.
- languageErrors: the real errors of grammar, word choice and word form. Up to 12, quoted, each "slip", "noticeable" or "confusing" (the listener must guess).
- errorRate: "almost none", "few", "regular", "many".
- restarts: repeated or restarted phrases and fillers: "few", "some", "many".

STEP 2, THE MARKS
Linguistic, 0 to 6 each (the English only)
 intelligibility: from the words only, can the message be followed at once? 6 always; 5 nearly always; 4 a few places need thought; 3 several places are unclear; 2 or less: often unclear
 fluency: 6 long, complete, connected turns; 5 small hesitations; 4 some restarts, the flow holds; 3 restarts and fillers break the flow; 2 or less: broken throughout
 appropriatenessOfLanguage: 6 always right for a lay person and for the moment, hard ideas put simply; 5 nearly always; 4 mostly, with a few odd or technical choices; 3 often odd, technical or abrupt; 2 or less
 resourcesOfGrammarAndExpression: 6 wide and accurate; 5 a few slips; 4 errors are noticed but do not confuse; 3 regular errors, or gaps in vocabulary that stop an idea being said; 2 or less: basic sentences break down
Clinical communication, 0 to 3 each
 relationshipBuilding: 3 a full opening, attentive and respectful all through, real empathy at the right moments; 2 respectful, with some empathy; 1 polite but empathy is rare or comes as a formula; 0 cold or judging
 understandingPatientPerspective: 3 the person's worries are drawn out and the explanation is tied to them; 2 most cues are answered; 1 cues are noticed but not explored, or one main worry is passed over; 0 they are ignored
 providingStructure: 3 purposeful order, clear signposts, information grouped; 2 logical order with few signposts; 1 the order is loose or nothing is signposted; 0 hard to follow
 informationGathering: 3 open questions first, then focused ones, listening shown by summary or clarifying; 2 suitable questions with little summary; 1 mostly closed, compound or leading questions, or little is asked; 0 needed questions are not asked
 informationGiving: 3 finds out what is known, gives information in pieces, checks understanding and reaction; 2 clear information with some checking; 1 clear information but long turns and hardly any check; 0 unclear or missing
In the 0 to 6 criteria, 4 is enough for safe independent practice; 3 is not quite. In the 0 to 3 criteria, 2 is competent and 1 is partly so. Real role-plays at 4 still have restarts, odd phrases and grammar errors, as long as the other person follows without effort.

THEN, for the candidate: strengths (1-3, short and specific), improvements (1-3, short, specific, actionable; the one that would raise the mark most comes first), overallComment (one or two honest sentences).`;

/** System prompt for one profession. Appended to the SAME cached system text
 *  (static per profession), so this is one cache entry per profession, not a
 *  per-request token regression. Unknown/missing profession returns today's
 *  generic prompt UNCHANGED — a grade must never fail over a missing context. */
export function buildSpeakingSystem(profession: string | null | undefined): string {
  return systemFor(profession);
}

function systemFor(profession: string | null | undefined): string {
  const grading = professionGrading(profession);
  if (!grading) return SYSTEM;
  return `${SYSTEM}

PROFESSION CONTEXT (${professionHeading(profession!)})
${grading.speakingContext}

Judge the CLINICAL COMMUNICATION band and appropriateness of language against THESE professional norms — not generic ones.`;
}

function wordCount(s: string): number {
  return words(s); // one definition — src/lib/oet/words.ts
}

export function buildSpeakingMessage(payload: SpeakingRoleplayPayload, response: SpeakingRoleplayResponse): string {
  return `Setting: ${payload.setting}
Candidate's role: ${payload.candidateRole}
Interlocutor (patient) role: ${payload.patientRole}
Candidate's task card: ${payload.candidateCard}
The patient's core concern (the candidate had to draw this out and address it): ${payload.patientConcern}

CANDIDATE'S SPOKEN TRANSCRIPT (${wordCount(response.transcript)} words):
${response.transcript}

Collect the evidence, then mark the nine criteria.`;
}

/** Multiplier for a role-play that stops early. The shortest of OET's graded samples is 320 words; two good opening turns (60 words)
 *  were marked like an A when only the words said were judged, and they do not show a consultation. Full marks count from 240 words. */
export const shortRoleplay = (words: number): number => Math.min(1, Math.max(0.5, words / 240));

/** Mark a role-play transcript on the nine OET speaking criteria. Transcript-only: accent and audio are never judged. Returns
 *  practice points, the 0..1 fraction the estimate is read from (productive-scale.ts), the feedback and cost telemetry. */
export async function evaluateSpeakingRoleplay(input: {
  payload: SpeakingRoleplayPayload;
  response: SpeakingRoleplayResponse;
  userId: string;
  /** The ITEM's profession (OetItem.profession), not User.targetProfession. */
  profession?: string | null;
}): Promise<AiScore> {
  const { payload, response, userId, profession } = input;
  const { result, telemetry } = await askMarker({
    system: systemFor(profession), user: buildSpeakingMessage(payload, response), schema: SPEAKING_JSON, zod: speakingMarkSchema, userId, feature: "speaking-roleplay.evaluate",
  });
  const { marks, strengths, improvements, overallComment } = result;
  const short = shortRoleplay(wordCount(response.transcript));
  return {
    pointsEarned: Math.round(pointsOf(marks) * short),
    pointsMax: SPEAKING_POINTS,
    fraction: speakingFraction(marks) * short,
    feedback: { ...levelsOf(marks, SPEAKING_CRITERIA), marks, strengths, improvements, overallComment },
    telemetry,
  };
}

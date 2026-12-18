/**
 * RR-472 · BUILD writing_dec.json AND patient-scripts.json FROM THE VERIFIED DECEMBER 2026 PACK.
 *
 *   npx tsx scripts/seed/gen/_build_pack_dec2026.mts
 *
 * Sources (authored and checked outside this repo; never rewritten here):
 *   OET_pack_WRITING.json          48 non-referral letter tasks with model letter and criterion notes
 *   OET_patient_lines_A/B.json     the patient's side of all 480 role-play cards
 *
 * It refuses to write unless the shape is exactly what the pack promises, and every letter payload parses with the SAME
 * schema the app marks with. The words are copied, not edited. Two things are resolved here and nowhere else:
 *   · a suggested voice Edge no longer lists becomes the listed voice of that accent and gender (edge-voices.ts);
 *   · the two source files name the same fields differently (name/edgeVoice, speaker on the card or on the turn).
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { listedVoice } from "../../../src/lib/oet/edge-voices";
import { bodyWordsOf } from "./model-letters-check";
import { writingLetterPayloadSchema } from "../../../src/lib/oet/tasks/writing-letter";
import type { PatientLine, PatientScript, PatientVoice } from "../../../src/lib/oet/audio";

const SRC = process.env.OET_PACK_DIR ?? "C:/Projects/_handoffs/factory/AlmiOET/pack2026";
const read = (f: string) => JSON.parse(readFileSync(join(SRC, f), "utf8"));
const stop = (m: string): never => { console.error(`REFUSING: ${m}`); process.exit(1); };

// ── the 48 letters ──────────────────────────────────────────────────────────
type W = {
  slug: string; profession: string; title: string; difficulty: string; topicTag: string; timeLimitSeconds: number; prompt: string; tips: string;
  caseNotes: string; taskInstruction: string; recipient: string; letterType: string; wordMin: number; wordMax: number;
  modelAnswer: Record<string, unknown>; criterionNotes: { criterion: string; note: string }[];
};
const letters = read("OET_pack_WRITING.json").items as W[];
const perProfession = new Map<string, number>();
const items = letters.map((w) => {
  perProfession.set(w.profession, (perProfession.get(w.profession) ?? 0) + 1);
  const payload = {
    wordMin: w.wordMin, wordMax: w.wordMax, caseNotes: w.caseNotes, recipient: w.recipient, letterType: w.letterType,
    taskInstruction: w.taskInstruction, criterionNotes: w.criterionNotes, modelLetter: { ...w.modelAnswer, bodyWords: bodyWordsOf(w.modelAnswer as never) }, // counted here by the product's own word rule
  };
  const parsed = writingLetterPayloadSchema.safeParse(payload);
  if (!parsed.success) stop(`${w.slug}: ${JSON.stringify(parsed.error.issues.slice(0, 2))}`);
  return {
    subTest: "WRITING", taskType: "WRITING_LETTER", profession: w.profession, slug: w.slug, title: w.title, prompt: w.prompt,
    difficulty: w.difficulty, topicTag: w.topicTag, timeLimitSeconds: w.timeLimitSeconds, active: true, guidanceNote: w.tips, payload,
  };
});
if (items.length !== 48 || perProfession.size !== 12 || [...perProfession.values()].some((n) => n !== 4)) stop(`letters: ${items.length}, ${JSON.stringify([...perProfession])}`);
if (new Set(items.map((i) => i.slug)).size !== 48) stop("a letter slug repeats");

// ── the 480 patient scripts ─────────────────────────────────────────────────
type V = { name?: string; edgeVoice?: string; rate: string; pitch?: string };
type L = { text: string; tone: string; turn?: number; speaker?: string; afterCandidateTask?: number | number[]; taskLabel?: string };
type P = { slug: string; speaker?: string; voice: V; childVoice?: V; opening: L; turns: L[]; closing: L };
const voice = (v: V): PatientVoice => ({ voice: listedVoice(v.name ?? v.edgeVoice ?? ""), rate: v.rate, pitch: v.pitch ?? "+0Hz" });
const scripts: Record<string, PatientScript> = {};
const swapped: Record<string, number> = {};
for (const p of [...read("OET_patient_lines_A.json"), ...read("OET_patient_lines_B.json")] as P[]) {
  if (scripts[p.slug]) stop(`${p.slug} appears twice`);
  // Turn order, not task-number order: the conversation runs in the order the script was written.
  const turns = [...p.turns].sort((a, b) => (a.turn ?? 0) - (b.turn ?? 0));
  if (turns.some((t, i) => t.turn !== i + 1)) stop(`${p.slug}: turns are not 1..n`);
  const line = (l: L): PatientLine => ({
    text: l.text, tone: l.tone, speaker: l.speaker ?? p.speaker ?? "patient",
    after: Array.isArray(l.afterCandidateTask) ? l.afterCandidateTask[0] : (l.afterCandidateTask ?? null), label: l.taskLabel ?? null,
  });
  const lines = [p.opening, ...turns, p.closing].map(line);
  if (lines.some((l) => !l.text.trim() || /[()[\]]/.test(l.text))) stop(`${p.slug}: an empty line or a bracket in spoken text`);
  if (lines.some((l) => l.speaker === "child") && !p.childVoice) stop(`${p.slug}: a child speaks and has no voice`);
  const asked = p.voice.name ?? p.voice.edgeVoice ?? "";
  if (listedVoice(asked) !== asked) swapped[`${asked} → ${listedVoice(asked)}`] = (swapped[`${asked} → ${listedVoice(asked)}`] ?? 0) + 1;
  scripts[p.slug] = { voice: voice(p.voice), childVoice: p.childVoice ? voice(p.childVoice) : null, lines };
}
if (Object.keys(scripts).length !== 480) stop(`${Object.keys(scripts).length} patient scripts, expected 480`);

writeFileSync("scripts/seed/gen/writing_dec.json", JSON.stringify(items, null, 1) + "\n", "utf8");
writeFileSync("scripts/seed/patient-scripts.json", `{\n${Object.keys(scripts).sort().map((k) => ` ${JSON.stringify(k)}: ${JSON.stringify(scripts[k])}`).join(",\n")}\n}\n`, "utf8");
console.log(`48 letters, 480 patient scripts, ${Object.values(scripts).reduce((a, s) => a + s.lines.length, 0)} lines`);
console.log("voices no longer listed by Edge, replaced:", swapped);

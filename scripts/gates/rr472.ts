// RR-472 gate (19 Dec 2026): the December pack is whole and reaches the learner.
//
//   C1 CONTENT     48 new letters (4 per profession, types as labelled, model letter + criterion notes) and a patient script
//                  for every one of the 480 role-play cards: 528 content items
//   C2 HIDDEN      before submit the composer gets neither the model letter, nor its criterion notes, nor the patient's words
//   M1 MOCKS       20 complete mock forms in the seed, 19 items each, no item in two forms
//   S1 SPEAKING    the recorder pauses while the patient speaks; a mock gives no hints
//   F1 COMPARISON  every comparison row carries a source address and the day it was read, none older than the limit
//   T1 TASTE       48 hours and $15 a month are unchanged
//
//   npx tsx scripts/gates/rr472.ts            → GREEN, or RED with the rule that failed
//   npx tsx scripts/gates/rr472.ts --red=all  → each injected fault must turn it RED by its own rule
import { readFileSync } from "node:fs";
import { GEN_ITEMS } from "../seed/gen/index";
import { ITEMS as WRITING_DEC } from "../seed/gen/writing_dec";
import { PATIENT_SCRIPTS } from "../seed/patient-scripts";
import { sanitizePayload } from "../../src/lib/oet/sanitize-payload";
import { patientScriptSchema } from "../../src/lib/oet/patient-script";
import { patientCues } from "../../src/lib/oet/patient-script";
import { writingLetterPayloadSchema } from "../../src/lib/oet/tasks/writing-letter";
import { mockObjectiveNeeds } from "../../src/lib/oet/form-completeness";
import { OFFER } from "../../src/lib/billing/offer";
import { MAX_AGE_DAYS, PROVIDERS, ROWS } from "../../src/content/comparison";

type Item = { slug: string; taskType: string; profession?: string | null; form?: string | null; payload: Record<string, unknown> };
type World = {
  items: Item[];
  letters: Item[];
  scripts: typeof PATIENT_SCRIPTS;
  sanitize: typeof sanitizePayload;
  cues: typeof patientCues;
  composer: string;
  session: string;
  providers: typeof PROVIDERS;
  offer: { tasteHours: number; priceMonthlyCents: number };
  now: number;
};

function check(w: World): string[] {
  const bad: string[] = [];
  // C1
  if (w.letters.length !== 48) bad.push(`C1 ${w.letters.length} December letters, expected 48`);
  const perProfession: Record<string, number> = {};
  for (const l of w.letters) {
    perProfession[String(l.profession)] = (perProfession[String(l.profession)] ?? 0) + 1;
    const p = writingLetterPayloadSchema.safeParse(l.payload);
    if (!p.success) { bad.push(`C1 ${l.slug}: the payload does not parse`); continue; }
    if (!p.data.modelLetter || !p.data.criterionNotes?.length) bad.push(`C1 ${l.slug}: no model letter or no criterion notes`);
    if (p.data.letterType === "referral") bad.push(`C1 ${l.slug}: a referral letter in the non-referral set`);
    if (!w.items.some((i) => i.slug === l.slug)) bad.push(`C1 ${l.slug}: not in the seed the database is filled from`);
  }
  if (Object.keys(perProfession).length !== 12 || Object.values(perProfession).some((n) => n !== 4)) bad.push(`C1 letters per profession: ${JSON.stringify(perProfession)}`);
  const types = new Set(w.letters.map((l) => l.payload.letterType));
  for (const t of ["update", "request"]) if (!types.has(t)) bad.push(`C1 no ${t} letter`);
  const cards = w.items.filter((i) => i.taskType === "SPEAKING_ROLEPLAY");
  if (cards.length !== 480) bad.push(`C1 ${cards.length} role-play cards, expected 480`);
  for (const c of cards) {
    const s = patientScriptSchema.safeParse(w.scripts[c.slug]);
    if (!s.success) bad.push(`C1 ${c.slug}: no patient script, or not in shape`);
    else if (s.data.lines.length < 5) bad.push(`C1 ${c.slug}: only ${s.data.lines.length} patient lines`);
  }
  for (const slug of Object.keys(w.scripts)) if (!cards.some((c) => c.slug === slug)) bad.push(`C1 ${slug}: a patient script with no card`);

  // C2
  const letter = w.letters[0];
  const sent = JSON.stringify(w.sanitize("WRITING_LETTER", letter?.payload ?? {}));
  if (/modelLetter|criterionNotes/.test(sent)) bad.push("C2 the model letter or its notes reach the composer before submit");
  const [slug, script] = Object.entries(w.scripts)[0] ?? [];
  if (script) {
    const cues = w.cues(script, true);
    const text = JSON.stringify(cues);
    if (script.lines.some((l) => text.includes(l.text))) bad.push(`C2 ${slug}: the patient's words reach the composer before they are heard`);
    if (w.cues(script, false).some((c) => c.hint !== null)) bad.push("S1 hints are given where none were asked for");
  }

  // M1
  const need = mockObjectiveNeeds();
  const forms = new Map<string, Item[]>();
  for (const i of w.items) if (i.form) forms.set(i.form, [...(forms.get(i.form) ?? []), i]);
  const whole = [...forms].filter(([, xs]) => [...need].every(([t, n]) => xs.filter((x) => x.taskType === t).length === n));
  if (whole.length !== 20 || forms.size !== 20) bad.push(`M1 ${whole.length} complete form(s) of ${forms.size} declared, expected 20 of 20`);

  // S1
  if (!/speaking && rec\.state === "recording"\) rec\.pause\(\)/.test(w.composer) || !/onSpeaking=\{patientSpeaks\}/.test(w.composer)) bad.push("S1 the recorder does not pause while the patient speaks");
  if (!/patientCues\(await getPatientScript\([^)]*\), session\.mode === "PRACTICE_SET"\)/.test(w.session)) bad.push("S1 the session page does not keep hints out of a mock");

  // F1
  for (const p of w.providers) for (const r of ROWS) {
    const src = p.read[r.key];
    if (!src || !/^https:\/\//.test(src.url)) { bad.push(`F1 ${p.name} · ${r.label}: no source address`); continue; }
    const age = Math.floor((w.now - Date.parse(`${src.on}T00:00:00Z`)) / 86_400_000);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(src.on) || Number.isNaN(age) || age < 0) bad.push(`F1 ${p.name} · ${r.label}: no real day (${src.on})`);
    else if (age > MAX_AGE_DAYS) bad.push(`F1 ${p.name} · ${r.label}: read ${age} days ago, limit ${MAX_AGE_DAYS}`);
  }

  // T1
  if (w.offer.tasteHours !== 48 || w.offer.priceMonthlyCents !== 1500) bad.push("T1 the 48-hour taste or the $15 price changed");
  return bad;
}

const rd = (p: string) => readFileSync(p, "utf8").replace(/\r\n/g, "\n");
const real: World = {
  items: GEN_ITEMS as unknown as Item[],
  letters: WRITING_DEC as unknown as Item[],
  scripts: PATIENT_SCRIPTS,
  sanitize: sanitizePayload,
  cues: patientCues,
  composer: rd("src/components/oet/OetComposer.tsx"),
  session: rd("src/app/(app)/practice/session/[sessionId]/page.tsx"),
  providers: PROVIDERS,
  offer: OFFER,
  now: Date.now(),
};
const bad = check(real);
console.log(`[rr472] ${real.letters.length} letters + ${Object.keys(real.scripts).length} patient scripts (${Object.values(real.scripts).reduce((a, s) => a + s.lines.length, 0)} lines)`);
if (bad.length) {
  console.error(`[rr472] RED, ${bad.length}:\n  ${bad.slice(0, 40).join("\n  ")}`);
  process.exit(1);
}
console.log("[rr472] GREEN");

if (process.argv.includes("--red=all")) {
  const { [Object.keys(real.scripts)[0]]: _gone, ...lessScripts } = real.scripts;
  void _gone;
  const L0 = real.letters[0];
  const firstForm = real.items.findIndex((i) => i.form === "form-15");
  const faults: [string, string, World][] = [
    ["a letter is lost", "C1", { ...real, letters: real.letters.slice(1) }],
    ["a letter has no criterion notes", "C1", { ...real, letters: [{ ...L0, payload: { ...L0.payload, criterionNotes: undefined } }, ...real.letters.slice(1)] }],
    ["an unknown letter type", "C1", { ...real, letters: [{ ...L0, payload: { ...L0.payload, letterType: "memo" } }, ...real.letters.slice(1)] }],
    ["a card has no patient", "C1", { ...real, scripts: lessScripts }],
    ["the notes leak before submit", "C2", { ...real, sanitize: (_t, p) => p }],
    ["the patient's words leak", "C2", { ...real, cues: (s) => (s?.lines ?? []).map((l) => ({ hint: l.text })) }],
    ["a mock form loses an item", "M1", { ...real, items: real.items.filter((_, i) => i !== firstForm) }],
    ["the recorder hears the patient", "S1", { ...real, composer: real.composer.split("rec.pause()").join("void 0") }],
    ["hints in a mock", "S1", { ...real, session: real.session.split('session.mode === "PRACTICE_SET")').join("true)") }],
    ["a comparison row with no address", "F1", { ...real, providers: real.providers.map((p, i) => (i ? p : { ...p, read: { ...p.read, price: { url: "", on: "2026-12-18" } } })) }],
    ["a comparison row gone stale", "F1", { ...real, now: Date.parse("2027-03-15") }],
    ["the taste is changed", "T1", { ...real, offer: { tasteHours: 24, priceMonthlyCents: 1500 } }],
  ];
  let missed = 0;
  for (const [name, rule, world] of faults) {
    const hit = check(world).find((b) => b.startsWith(rule));
    if (!hit) missed++;
    console.log(`  ${hit ? "RED as it must be" : "🔴 NOT CAUGHT"}  ${rule} ${name}${hit ? ` → ${hit.slice(0, 120)}` : ""}`);
  }
  if (missed) process.exit(1);
}

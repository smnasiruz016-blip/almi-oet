// Shared audio logic: which words each clip speaks, in which Edge voice, and the content key that names the rendered file.
//
// RR-472 (Dec 2026): every clip is rendered OFFLINE with free Microsoft Edge neural voices (scripts/audio/) and stored in a
// PRIVATE Vercel Blob store. Before that, Listening used two British Piper voices and shipped 141 MB inside the function.
//
// This module is imported by BOTH the offline planner (scripts/audio/plan.mts) and the runtime routes. That is deliberate:
// the key is what connects a rendered file to the request that wants it, so a second copy of this logic would mean a silent
// miss the moment the two drifted apart.

import { createHash } from "node:crypto";
import { EDGE_POOL, genderOf, listedVoice, type Accent, type Gender } from "@/lib/oet/edge-voices";

export type DialogueSpeaker = { role: string; voice: string };

/** One spoken stretch in one voice. `rate` and `pitch` are Edge prosody values. */
export type Segment = { voice: string; rate: string; pitch: string; text: string };

/** What the files are. Edge returns this format itself, so nothing is re-encoded. In the key: change it and every file
 *  re-renders rather than silently serving audio that no longer matches. */
export const AUDIO_FORMAT = "mp3-24khz-48kbps-mono";

/** Silence between two turns, in MP3 frames of 24 ms (17 = 408 ms), so a consultation does not run together. */
export const TURN_GAP_FRAMES = 17;

/**
 * 🔴 HOW FAST EACH LISTENING PART IS SPOKEN. IN THE KEY, through the segments.
 *
 * Edge's default is faster than the exam's own recordings. These rates were chosen by measuring the rendered bank
 * against the durations of a real paper (DURATION_BAND in scripts/gates/audio.ts). The scripts are never the lever.
 */
export const LISTENING_RATE: Record<string, string> = {
  LISTENING_PART_A: "-8%",
  LISTENING_PART_B: "-20%",
  LISTENING_PART_C: "-8%",
};

// Voice names in the seed were authored against OpenAI's catalogue. Only the presented gender is read from them; anything
// unrecognised is male, deterministically.
const FEMALE_VOICES = new Set(["alloy", "aria", "nova", "shimmer", "coral", "sage", "fable"]);

function presentedGender(voice: string): Gender {
  return FEMALE_VOICES.has(voice.toLowerCase()) ? "F" : "M";
}

/** Ten slots: three Australian, three British, three American, one of the others. OET says its recordings use a range of
 *  accents, mainly Australian, British and American; this is that mix. gate:audio measures the result. */
const ACCENT_SLOTS: (Accent | "other")[] = ["en-AU", "en-GB", "en-US", "en-AU", "en-GB", "en-US", "en-AU", "en-GB", "en-US", "other"];
const OTHER_ACCENTS: Accent[] = ["en-NZ", "en-IE", "en-CA", "en-ZA"];

const bytesOf = (s: string) => createHash("sha256").update(s, "utf8").digest();

/** A voice for each declared speaker: the gender the script declares, an accent drawn from the script's own hash, and never
 *  the same voice twice in one recording — in Part A the voice change is what tells the candidate who is speaking. */
export function planVoices(script: string, speakers: DialogueSpeaker[]): Map<string, string> {
  const h = bytesOf(script);
  const plan = new Map<string, string>();
  speakers.forEach((s, i) => {
    if (plan.has(s.voice)) return;
    const gender = presentedGender(s.voice);
    // Walk the slots from this speaker's own starting point until a voice nobody in this recording has yet.
    for (let step = 0; step < ACCENT_SLOTS.length; step++) {
      const slot = ACCENT_SLOTS[(h[i * 3] + step) % ACCENT_SLOTS.length];
      const accent = slot === "other" ? OTHER_ACCENTS[h[i * 3 + 1] % OTHER_ACCENTS.length] : slot;
      const pool = EDGE_POOL[accent][gender];
      const voice = pool[h[i * 3 + 2] % pool.length];
      if (![...plan.values()].includes(voice)) {
        plan.set(s.voice, voice);
        return;
      }
    }
    throw new Error("no distinct voice left for a speaker");
  });
  return plan;
}

/** Split a labelled script ("Clinician: … Patient: …") into ordered segments,
 *  each tagged with the speaker's voice. Speaker labels are removed from the
 *  spoken text — the voice change signals who is talking, as in the real exam. */
export function splitDialogue(
  script: string,
  speakers: DialogueSpeaker[],
): { voice: string; text: string }[] {
  if (speakers.length < 2) return [];
  const roleToVoice = new Map(speakers.map((s) => [s.role.toLowerCase(), s.voice]));
  const labels = speakers.map((s) => s.role.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  // Find every "Role:" boundary, then slice the text between consecutive marks.
  const re = new RegExp(`(${labels.join("|")})\\s*:\\s*`, "gi");
  const marks: { role: string; at: number; end: number }[] = [];
  let match: RegExpExecArray | null;
  while ((match = re.exec(script)) !== null) {
    marks.push({ role: match[1], at: match.index, end: match.index + match[0].length });
  }
  if (marks.length < 2) return [];
  const segments: { voice: string; text: string }[] = [];
  for (let i = 0; i < marks.length; i++) {
    const m = marks[i];
    const textEnd = i + 1 < marks.length ? marks[i + 1].at : script.length;
    const text = script.slice(m.end, textEnd).trim();
    const voice = roleToVoice.get(m.role.toLowerCase()) ?? speakers[0].voice;
    if (text) segments.push({ voice, text });
  }
  return segments;
}

/**
 * 🔴 STRIP A LEADING SPEAKER LABEL FROM A SCRIPT THAT COULD NOT BE SPLIT.
 *
 * `splitDialogue` removes labels only when it finds TWO OR MORE of them; a
 * single-speaker script (a briefing, a talk, a presentation) has one label and
 * falls to the whole-script fallback, which spoke it out loud. Measured on
 * 3 September 2026: 22 LIVE items begin their audio by reading the label —
 * "Manager:", "Doctor:", "Nurse A:", "Speaker:" — before the extract starts. It
 * is not a rendering artefact a learner can ignore; it is the first thing they
 * hear, in an exam where the recording plays once.
 *
 * The rule is deliberately narrow so it cannot eat content:
 *   · only at the very START of the script,
 *   · at most four words before the colon and at most 40 characters,
 *   · no sentence punctuation inside it,
 *   · the colon must be followed by whitespace.
 * "Nurse educator: The commonest error…" loses its label. "One thing I want to
 * flag today: the rota" does not — it is over four words. A clock time
 * ("at 14:00") is untouched because it is not at position 0.
 *
 * Shared by every caller, because a second copy of this rule would mean two paths
 * speak different words.
 */
export function stripLeadingLabel(script: string): string {
  return script.replace(/^\s*([^\s:][^:\n]{0,39}):\s+/, (whole, label: string) => {
    const wordCount = label.trim().split(/\s+/).length;
    if (wordCount > 4) return whole;
    if (/[.!?,;]/.test(label)) return whole;
    return "";
  });
}

export type ListeningAudioPayload = {
  audioScript: string;
  speakers?: DialogueSpeaker[];
};

/** The segments a Listening item renders to, in playback order. A script that cannot be split (or has one speaker) is one
 *  segment in that speaker's voice, with its leading label removed. See stripLeadingLabel. */
export function segmentsFor(payload: ListeningAudioPayload, taskType: string): Segment[] {
  const rate = LISTENING_RATE[taskType];
  if (!rate) throw new Error(`no speaking rate for ${taskType}`);
  const speakers = payload.speakers?.length ? payload.speakers : [{ role: "Speaker", voice: "onyx" }];
  const plan = planVoices(payload.audioScript, speakers);
  const first = plan.get(speakers[0].voice)!;
  const split = splitDialogue(payload.audioScript, speakers);
  if (split.length < 2) return [{ voice: first, rate, pitch: "+0Hz", text: stripLeadingLabel(payload.audioScript) }];
  return split.map((s) => ({ voice: plan.get(s.voice) ?? first, rate, pitch: "+0Hz", text: s.text }));
}

/** Content key naming a rendered file: the exact words, voices, prosody, format and gap. Any change to any of them misses
 *  the stored file and has to be rendered again. Stable across environments — it never touches a database id. */
export function clipKey(segments: Segment[]): string {
  const material = JSON.stringify({
    v: 3,
    engine: "edge",
    format: AUDIO_FORMAT,
    gapFrames: TURN_GAP_FRAMES,
    segments: segments.map((s) => [s.voice, s.rate, s.pitch, s.text]),
  });
  return createHash("sha256").update(material, "utf8").digest("hex").slice(0, 24);
}

export const listeningKey = (payload: ListeningAudioPayload, taskType: string): string => clipKey(segmentsFor(payload, taskType));

// ── Speaking: the patient's lines, and the model role-play ───────────────────

export type PatientVoice = { voice: string; rate: string; pitch: string };
export type PatientLine = { text: string; tone: string; speaker: string; after: number | null; label: string | null };
export type PatientScript = { voice: PatientVoice; childVoice: PatientVoice | null; lines: PatientLine[] };

/** One patient line is one clip. `tone` is a label for people: it is never sent to the voice. */
export function patientSegment(script: Pick<PatientScript, "voice" | "childVoice">, line: PatientLine): Segment {
  const v = line.speaker === "child" && script.childVoice ? script.childVoice : script.voice;
  return { voice: listedVoice(v.voice), rate: v.rate, pitch: v.pitch, text: line.text };
}

export const patientLineKey = (script: Pick<PatientScript, "voice" | "childVoice">, line: PatientLine): string =>
  clipKey([patientSegment(script, line)]);

/** The professional's voice in a model role-play: the other gender from the patient's and another accent, so the two are
 *  never confused. Drawn from the words themselves, so it needs no stored choice. */
export function candidateVoice(patientVoice: string, turns: { who: string; text: string }[]): string {
  const h = bytesOf(turns.map((t) => t.text).join("\n"));
  const gender: Gender = genderOf(patientVoice) === "F" ? "M" : "F";
  const accents = (["en-AU", "en-GB", "en-US"] as Accent[]).filter((a) => !patientVoice.startsWith(a));
  const pool = EDGE_POOL[accents[h[0] % accents.length]][gender];
  return pool[h[1] % pool.length];
}

export function modelSegments(script: Pick<PatientScript, "voice">, turns: { who: string; text: string }[]): Segment[] {
  const patient = listedVoice(script.voice.voice);
  const candidate = candidateVoice(patient, turns);
  return turns.map((t) =>
    t.who === "C"
      ? { voice: candidate, rate: "+0%", pitch: "+0Hz", text: t.text }
      : { voice: patient, rate: script.voice.rate, pitch: script.voice.pitch, text: t.text },
  );
}

export const modelKey = (script: Pick<PatientScript, "voice">, turns: { who: string; text: string }[]): string =>
  clipKey(modelSegments(script, turns));

/** Where a clip lives in the store. The store is PRIVATE: these files are paid content, served only through the
 *  ownership-scoped routes. */
export const AUDIO_PREFIX = "oet/";
export const audioPath = (key: string): string => `${AUDIO_PREFIX}${key}.mp3`;

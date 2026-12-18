/**
 * THE KEY IS THE ONLY LINK between a rendered recording and the request that wants it (RR-472). It must move when anything the
 * ear can hear moves, or the store would go on serving the old file; and it must not move otherwise, or every file is lost.
 */
import { describe, expect, it } from "vitest";
import { audioPath, clipKey, listeningKey, modelSegments, patientLineKey, planVoices, segmentsFor, type PatientScript } from "@/lib/oet/audio";
import { accentOf, EDGE_VOICES, genderOf, listedVoice } from "@/lib/oet/edge-voices";

const DIALOGUE = {
  audioScript: "Nurse: Good morning. Patient: Good morning.",
  speakers: [{ role: "Nurse", voice: "alloy" }, { role: "Patient", voice: "onyx" }],
};
const PATIENT: PatientScript = {
  voice: { voice: "en-GB-RyanNeural", rate: "-5%", pitch: "+0Hz" },
  childVoice: null,
  lines: [{ text: "It hurts here.", tone: "worried", speaker: "patient", after: 1, label: null }],
};

describe("the key of a recording", () => {
  it("🔴 pins the key: if this moves, every recording must be rendered and uploaded again", () => {
    expect(clipKey([{ voice: "en-AU-NatashaNeural", rate: "-8%", pitch: "+0Hz", text: "Good morning." }])).toBe("9bd186e550a0c5c1db95bd5c");
  });

  it("is stable, and names a path in the store", () => {
    const k = listeningKey(DIALOGUE, "LISTENING_PART_A");
    expect(listeningKey(DIALOGUE, "LISTENING_PART_A")).toBe(k);
    expect(audioPath(k)).toMatch(/^oet\/[0-9a-f]{24}\.mp3$/);
  });

  it("moves with the words, the voice, the rate and the pitch", () => {
    const s = { voice: "en-AU-NatashaNeural", rate: "+0%", pitch: "+0Hz", text: "Hello." };
    const keys = [s, { ...s, text: "Hello!" }, { ...s, voice: "en-GB-HollieNeural" }, { ...s, rate: "-5%" }, { ...s, pitch: "+5Hz" }].map((x) => clipKey([x]));
    expect(new Set(keys).size).toBe(5);
  });

  it("a Listening part sets the speed, so the same words in another part are another file", () => {
    expect(listeningKey(DIALOGUE, "LISTENING_PART_B")).not.toBe(listeningKey(DIALOGUE, "LISTENING_PART_A"));
    expect(() => listeningKey(DIALOGUE, "READING_PART_A")).toThrow(/no speaking rate/);
  });

  it("🔴 the tone of a patient's line is for people: it changes nothing that is spoken", () => {
    const line = PATIENT.lines[0];
    expect(patientLineKey(PATIENT, { ...line, tone: "cheerful" })).toBe(patientLineKey(PATIENT, line));
  });
});

describe("who speaks", () => {
  it("the label is not read aloud, and two speakers never share a voice", () => {
    const segs = segmentsFor(DIALOGUE, "LISTENING_PART_A");
    expect(segs.map((s) => s.text)).toEqual(["Good morning.", "Good morning."]);
    expect(segs[0].voice).not.toBe(segs[1].voice);
    expect([genderOf(segs[0].voice), genderOf(segs[1].voice)]).toEqual(["F", "M"]);
  });

  it("over many scripts the voices are Australian, British and American", () => {
    const n: Record<string, number> = {};
    for (let i = 0; i < 300; i++) for (const v of planVoices(`script ${i}`, [{ role: "Speaker", voice: "nova" }]).values()) n[accentOf(v)] = (n[accentOf(v)] ?? 0) + 1;
    for (const a of ["en-AU", "en-GB", "en-US"]) expect(n[a], a).toBeGreaterThan(50);
  });

  it("a name Edge retired becomes a listed voice; an unknown one is refused", () => {
    expect(listedVoice("en-GB-RyanNeural")).toBe("en-GB-OliverNeural");
    expect(EDGE_VOICES.has("en-GB-RyanNeural")).toBe(false);
    expect(() => listedVoice("en-GB-NobodyNeural")).toThrow(/not on the checked Edge voice list/);
  });

  it("in a model role-play the professional differs from the patient in gender and accent", () => {
    const segs = modelSegments(PATIENT, [{ who: "C", text: "Good morning." }, { who: "P", text: "It hurts here." }]);
    expect(segs[1].voice).toBe("en-GB-OliverNeural");
    expect(genderOf(segs[0].voice)).toBe("F");
    expect(accentOf(segs[0].voice)).not.toBe("en-GB");
  });
});

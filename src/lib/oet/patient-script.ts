// RR-472 · The patient's side of a role-play card, read from OetPatientScript by the card's slug.
//
// Fails soft on purpose: a card with no script, or a database where the table is not there yet, gives null, and the role-play
// works as it did before — the learner speaks alone. A learner is never stopped by a missing voice.
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import type { PatientScript } from "@/lib/oet/audio";
import type { PatientCue } from "@/lib/oet/patient-cue";

const voiceSchema = z.object({ voice: z.string(), rate: z.string(), pitch: z.string() });
export const patientScriptSchema = z.object({
  voice: voiceSchema,
  childVoice: voiceSchema.nullable(),
  lines: z
    .array(z.object({ text: z.string().min(1), tone: z.string(), speaker: z.string(), after: z.number().int().nullable(), label: z.string().nullable() }))
    .min(1),
});

export async function getPatientScript(itemSlug: string): Promise<PatientScript | null> {
  try {
    const row = await prisma.oetPatientScript.findUnique({ where: { itemSlug }, select: { voice: true, childVoice: true, lines: true } });
    if (!row) return null;
    const parsed = patientScriptSchema.safeParse(row);
    if (parsed.success) return parsed.data;
    console.error(`[oet.patient] the script of ${itemSlug} does not have the expected shape`);
  } catch (e) {
    console.error(`[oet.patient] no script for ${itemSlug}: ${e instanceof Error ? e.name : "error"}`);
  }
  return null;
}

export const patientCues = (script: PatientScript | null, withHints: boolean): PatientCue[] =>
  (script?.lines ?? []).map((l) => ({ hint: withHints ? l.label : null }));

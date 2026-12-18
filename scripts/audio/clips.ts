// RR-472 · every clip the product can ask for: 203+ Listening recordings, each patient line, each model role-play.
import { GEN_ITEMS } from "../seed/gen/index";
import { PATIENT_SCRIPTS } from "../seed/patient-scripts";
import { modelSegments, patientSegment, segmentsFor, type ListeningAudioPayload, type Segment } from "../../src/lib/oet/audio";

export type Clip = { kind: "listening" | "patient" | "model"; label: string; taskType?: string; slug: string; segments: Segment[] };

type Item = { taskType: string; slug: string; title: string; payload: unknown };

export function allClips(): Clip[] {
  const items = GEN_ITEMS as unknown as Item[];
  const out: Clip[] = [];
  for (const i of items.filter((x) => x.taskType.startsWith("LISTENING")))
    out.push({ kind: "listening", taskType: i.taskType, slug: i.slug, label: i.title, segments: segmentsFor(i.payload as ListeningAudioPayload, i.taskType) });
  const cards = new Map(items.filter((x) => x.taskType === "SPEAKING_ROLEPLAY").map((x) => [x.slug, x]));
  for (const [slug, script] of Object.entries(PATIENT_SCRIPTS)) {
    script.lines.forEach((line, n) => out.push({ kind: "patient", slug, label: `${slug} #${n + 1}`, segments: [patientSegment(script, line)] }));
    const model = (cards.get(slug)?.payload as { modelScript?: { turns: { who: string; text: string }[] } } | undefined)?.modelScript;
    if (model) out.push({ kind: "model", slug, label: `${slug} model`, segments: modelSegments(script, model.turns) });
  }
  return out;
}

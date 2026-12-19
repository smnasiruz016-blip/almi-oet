// RR-472 · the patient's side of every role-play card, keyed by the card's slug. Built by gen/_build_pack_dec2026.mts.
// Read from disk rather than imported, so the 1.6 MB file is never type-checked as a literal.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { PatientScript } from "../../src/lib/oet/audio";

export const PATIENT_SCRIPTS: Record<string, PatientScript> = JSON.parse(
  readFileSync(join(process.cwd(), "scripts", "seed", "patient-scripts.json"), "utf8"),
);

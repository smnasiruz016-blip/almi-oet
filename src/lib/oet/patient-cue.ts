/** RR-472 · What the recorder may know BEFORE the learner answers: one entry per reply of the patient and, in practice, which
 *  point of the learner's own task card it answers. Never the words: they are heard, not read. */
export type PatientCue = { hint: string | null };

/**
 * gate:marker-calibration (RR-472, rebuilt in RR-472b) · no C+ is shown as a B, and no B is shown below C+.
 *
 * Reads scripts/gates/data/marker-calibration-2026-12b.json: for each of OET's 38 published graded samples, the official grade and
 * the marks our marker gave in three runs. Numbers only. The sums and the estimates are the product's own (criteria.ts,
 * productive-scale.ts). marker-calibration-2026-12.json is the marker before it, kept for the "before" lines.
 *
 *   npx tsx scripts/gates/marker-calibration.ts            check, and print before / after / leave-one-out per grade
 *   npx tsx scripts/gates/marker-calibration.ts --red=all  each fault must be caught
 */
import { readFileSync } from "node:fs";
import { speakingFraction, writingFraction, WRITING_CRITERIA, type SpeakingMarks, type WritingMarks } from "../../src/lib/oet/criteria";
import { estimateFor, PRODUCTIVE_BUCKETS, type Productive } from "../../src/lib/oet/productive-scale";
import { BETWEEN_TEXT, fractionToEstimate, gradeText, isBetween, rangeMidpoint } from "../../src/lib/oet/scale";

type Grade = "A" | "B" | "C+" | "C";
type Row = { id: string; skill: Productive; official: Grade; runs: (WritingMarks | SpeakingMarks)[] };
const read = <T,>(f: string) => (JSON.parse(readFileSync(`scripts/gates/data/${f}`, "utf8")) as { samples: T[] }).samples;
const rows = read<Row>("marker-calibration-2026-12b.json");
const beforeRows = read<{ skill: Productive; official: Grade; runs: { fraction: number; language?: string }[] }>("marker-calibration-2026-12.json");

type One = { id: string; skill: Productive; official: Grade; fraction: number };
const all: One[] = rows.flatMap((r) => r.runs.map((m) => ({ id: r.id, skill: r.skill, official: r.official, fraction: r.skill === "WRITING" ? writingFraction(m as WritingMarks) : speakingFraction(m as SpeakingMarks) })));

type Range = { lo: number; hi: number };
type Estimate = (s: "WRITING" | "SPEAKING" | "LISTENING" | "READING", fraction: number) => Range;
const mid = (e: Range) => rangeMidpoint([e.lo, e.hi]);
/** What the learner reads, as one word. */
const shown = (e: Range) => (isBetween(e.lo, e.hi) ? "between" : gradeText(e).replace("Grade ", "").replace("below the published grade bands", "below C"));

/** Leave one SAMPLE out (all its runs): the two edges of the band are set again from the other samples, then the sample is judged.
 *  The margins are fixed here; they are the smallest that pass, so this shows the edges hold, not that the margins were predicted. */
const MARGIN = { WRITING: { low: 0.027, high: 0.035 }, SPEAKING: { low: 0.016, high: 0.053 } };
const leaveOneOut = (x: One, pool = all): "below" | "between" | "above" => {
  const of = (g: Grade) => pool.filter((o) => o.skill === x.skill && o.id !== x.id && o.official === g).map((o) => o.fraction);
  const low = Math.min(...of("B")) - MARGIN[x.skill].low, high = Math.max(...of("C+")) + MARGIN[x.skill].high;
  return x.fraction < low ? "below" : x.fraction > high ? "above" : "between";
};

export function problems(estimate: Estimate = estimateFor, pool: One[] = all, weights: Record<string, { weight: number }> = WRITING_CRITERIA, text = gradeText): string[] {
  const out: string[] = [];
  for (const skill of ["WRITING", "SPEAKING"] as const) {
    const xs = pool.filter((x) => x.skill === skill).map((x) => ({ ...x, s: shown(estimate(skill, x.fraction)) }));
    const asB = xs.filter((x) => x.official === "C+" && (x.s === "B" || x.s === "A")), low = xs.filter((x) => x.official === "B" && (x.s === "C" || x.s === "below C"));
    if (asB.length) out.push(`K1 ${skill}: ${asB.length} marking(s) of a C+ sample shown as ${asB[0].s}`);
    if (low.length) out.push(`K2 ${skill}: ${low.length} marking(s) of a B sample shown below C+`);
    const over = xs.filter((x) => x.official === "C" && (x.s === "B" || x.s === "A"));
    if (over.length) out.push(`K3 ${skill}: ${over.length} marking(s) of a C sample shown as ${over[0].s}`);
    const loo = xs.filter((x) => (x.official === "C+" && leaveOneOut(x, pool) === "above") || (x.official === "B" && leaveOneOut(x, pool) === "below"));
    if (loo.length) out.push(`K4 ${skill}: leave-one-out, ${loo.length} marking(s) on the far side of the C+/B line`);
    // No evidence, no raise: below the lowest graded sample nothing better than C is shown.
    const lowest = Math.min(...xs.map((x) => x.fraction));
    for (let f = 0; f < lowest - 0.016; f += 0.005) if (mid(estimate(skill, f)) >= 300) { out.push(`K5 ${skill} at ${f.toFixed(3)}: raised where OET graded no sample`); break; }
    let last = -1;
    for (let f = 0; f <= 1.0001; f += 0.005) { const s = mid(estimate(skill, f)); if (s < last) { out.push(`K6 ${skill}: a better mark gives a lower score at ${f.toFixed(3)}`); break; } last = s; }
  }
  for (const s of ["LISTENING", "READING"] as const)
    for (let f = 0; f <= 1; f += 0.05) if (mid(estimate(s, f)) !== mid(fractionToEstimate(f))) { out.push(`K7 ${s} must keep its own scale`); break; }
  if (new Set(rows.map((r) => r.id)).size !== 38 || pool.length !== 114) out.push(`K8 ${rows.length} samples, ${pool.length} markings: expected 38 and 114`);
  for (const heavy of ["purpose", "content", "language"]) for (const light of ["concisenessAndClarity", "genreAndStyle", "organisationAndLayout"])
    if (weights[heavy].weight <= weights[light].weight) { out.push(`K9 ${heavy} must weigh more than ${light}`); break; }
  if (text({ lo: 300, hi: 440 }) !== "Estimate between C+ and B" || BETWEEN_TEXT !== "Estimate between C+ and B") out.push(`K10 the band must read "Estimate between C+ and B"`);
  return out;
}

if (process.argv.includes("--red=all")) {
  const shift = (from: number, to: number, range: Range): Estimate => (s, f) => (s !== "LISTENING" && s !== "READING" && f >= from && f < to ? range : estimateFor(s, f));
  const faults: [string, string, () => string[]][] = [
    ["the middle is called B again, as before", "K1", () => problems(shift(0.55, 0.645, { lo: 320, hi: 440 }))],
    ["the band starts too high", "K2", () => problems(shift(0.4, 0.5, { lo: 200, hi: 300 }))],
    ["a C letter is shown as a B", "K3", () => problems(shift(0.38, 0.456, { lo: 350, hi: 440 }))],
    ["a C+ sample marked far above the others", "K4", () => problems(estimateFor, all.map((x) => (x.id === all.find((o) => o.official === "C+")!.id ? { ...x, fraction: 0.8 } : x)))],
    ["very low work is raised", "K5", () => problems(shift(0.1, 0.3, { lo: 300, hi: 440 }))],
    ["a better mark scores less", "K6", () => problems(shift(0.8, 0.85, { lo: 0, hi: 120 }))],
    ["Reading is moved too", "K7", () => problems((s, f) => estimateFor(s === "READING" ? "WRITING" : s, f))],
    ["one marking is dropped", "K8", () => problems(estimateFor, all.slice(1))],
    ["every criterion weighs the same", "K9", () => problems(estimateFor, all, Object.fromEntries(Object.keys(WRITING_CRITERIA).map((k) => [k, { weight: 1 }])))],
    ["the band is printed as a letter", "K10", () => problems(estimateFor, all, WRITING_CRITERIA, () => "Grade B")],
  ];
  let missed = 0;
  for (const [what, code, run] of faults) {
    const hit = run().find((p) => p.startsWith(`${code} `));
    if (!hit) missed++;
    console.log(`  ${hit ? "RED as it must be" : "MISSED"}  ${what} → ${hit ?? `no ${code}`}`);
  }
  process.exit(missed ? 1 : 0);
}

const count = (xs: string[]) => ["below C", "C", "between", "C+", "B", "A", "below", "above"].filter((k) => xs.includes(k)).map((k) => `${k} ${xs.filter((x) => x === k).length}`).join(", ");
// The marker before: RR-472's buckets for its own fractions.
const was = (skill: Productive, f: number, language?: string) => { const v = Math.round((skill === "WRITING" && language === "limited" ? Math.min(f, 0.42) : f) * 1e4) / 1e4; return v >= 0.7 ? "A" : v >= 0.55 ? "B" : v >= 0.42 ? "C" : "below C"; };
for (const skill of ["WRITING", "SPEAKING"] as const) {
  console.log(`[marker] ${skill}, OET's grade → what the learner reads`);
  for (const g of ["A", "B", "C+", "C"] as const) {
    const b = beforeRows.filter((r) => r.skill === skill && r.official === g).flatMap((r) => r.runs.map((x) => was(skill, x.fraction, x.language))), n = all.filter((x) => x.skill === skill && x.official === g);
    if (n.length) console.log(`  ${g.padEnd(3)} before: ${count(b).padEnd(16)} now: ${count(n.map((x) => shown(estimateFor(skill, x.fraction)))).padEnd(30)} leave-one-out, against the band: ${count(n.map((x) => leaveOneOut(x)))}`);
  }
}
console.log(`[marker] band edges: ${(["WRITING", "SPEAKING"] as const).map((s) => { const i = PRODUCTIVE_BUCKETS[s].findIndex((b) => isBetween(b.range[0], b.range[1])); return `${s} ${PRODUCTIVE_BUCKETS[s][i].min} to ${PRODUCTIVE_BUCKETS[s][i + 1].min}`; }).join(", ")}`);
const found = problems();
for (const p of found) console.error(`  FAIL ${p}`);
console.log(`[gate:marker-calibration] ${found.length ? `RED — ${found.length} problem(s)` : "GREEN"}`);
process.exit(found.length ? 1 : 0);

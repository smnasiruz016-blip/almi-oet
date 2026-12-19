/**
 * gate:marker-calibration (RR-472) · the score we show for Writing and Speaking agrees with the grades OET gave.
 *
 * Reads scripts/gates/data/marker-calibration-2026-12.json: for each of OET's 38 published graded samples, the official grade and
 * what our marker returned in two runs. Numbers only. The estimates come from the product's own estimateFor().
 *
 *   npx tsx scripts/gates/marker-calibration.ts            check, and print before / after / leave-one-out
 *   npx tsx scripts/gates/marker-calibration.ts --red=all  each fault must be caught
 */
import { readFileSync } from "node:fs";
import { estimateFor, PRODUCTIVE_BUCKETS } from "../../src/lib/oet/productive-scale";
import { fractionToEstimate, gradeForScore, rangeMidpoint } from "../../src/lib/oet/scale";

type Row = { id: string; skill: "WRITING" | "SPEAKING"; official: "A" | "B" | "C+" | "C"; runs: { fraction: number; language?: string }[] };
const rows = (JSON.parse(readFileSync("scripts/gates/data/marker-calibration-2026-12.json", "utf8")) as { samples: Row[] }).samples;
const ORDER = ["C", "C+", "B", "A"];
/** The middle of each official band: A 450-500, B 350-440, C+ 300-340, C 200-290. */
const MID = { A: 475, B: 395, "C+": 320, C: 245 } as const;

type One = { row: Row; run: number; fraction: number; language?: string };
const all: One[] = rows.flatMap((row) => row.runs.map((r, run) => ({ row, run, ...r })));
type Score = (x: One) => number;
const mid = (e: { lo: number; hi: number }) => rangeMidpoint([e.lo, e.hi]);

const before: Score = (x) => mid(fractionToEstimate(x.fraction));
const after: Score = (x) => mid(estimateFor(x.row.skill, x.fraction, { language: x.language }));

/** Leave one SAMPLE out (both its runs): the centres of the ranges with evidence are worked out again from the other 37, then the
 *  sample is scored. Which ranges exist and the Language rule stay fixed, so this tests the centres, not those two choices. */
const leaveOneOut: Score = (x) => {
  const bucket = (o: One) => PRODUCTIVE_BUCKETS.findIndex((b) => mid({ lo: b.range[0], hi: b.range[1] }) === after(o));
  const top = PRODUCTIVE_BUCKETS.findIndex((b) => b.min === 0.7);
  const mine = Math.min(bucket(x), top);
  if (!PRODUCTIVE_BUCKETS[mine].evidence) return after(x);
  const peers = all.filter((o) => o.row.id !== x.row.id && Math.min(bucket(o), top) === mine);
  if (!peers.length) return after(x);
  return Math.min(450, peers.reduce((n, o) => n + MID[o.row.official], 0) / peers.length);
};

function measure(score: Score, pick: (x: One) => boolean = () => true) {
  const xs = all.filter(pick).map((x) => ({ x, s: score(x), g: gradeForScore(score(x)) }));
  const gap = xs.reduce((n, r) => n + r.s - MID[r.x.row.official], 0) / xs.length;
  const abs = xs.reduce((n, r) => n + Math.abs(r.s - MID[r.x.row.official]), 0) / xs.length;
  const rank = (g: string | null) => (g ? ORDER.indexOf(g) : -1);
  const step = xs.map((r) => rank(r.g) - rank(r.x.row.official));
  return { n: xs.length, gap, abs, hit: step.filter((d) => d === 0).length, over: step.filter((d) => d > 0).length, far: step.filter((d) => Math.abs(d) > 1).length };
}

export function problems(score: Score = after, estimate = estimateFor): string[] {
  const out: string[] = [];
  for (const skill of ["WRITING", "SPEAKING"] as const) {
    const m = measure(score, (x) => x.row.skill === skill);
    if (Math.abs(m.gap) > 10) out.push(`K1 ${skill}: our score is ${m.gap.toFixed(0)} points off OET's on average (limit 10)`);
    if (m.hit / m.n < 0.6) out.push(`K2 ${skill}: the grade agrees on only ${m.hit} of ${m.n}`);
    if (m.over / m.n > 0.3) out.push(`K3 ${skill}: ${m.over} of ${m.n} are shown a grade above OET's`);
  }
  if (new Set(rows.map((r) => r.id)).size !== 38 || all.length !== 76) out.push(`K4 ${rows.length} samples, ${all.length} runs: expected 38 and 76`);
  // No evidence, no raise: below the lowest graded sample and at the top, the estimate is never above what it was.
  const lowest = Math.min(...all.map((x) => x.fraction));
  for (let f = 0; f <= 1.0001; f += 0.005) {
    const unseen = f < lowest - 0.006 || f >= 0.92;
    for (const s of ["WRITING", "SPEAKING"] as const)
      if (unseen && mid(estimate(s, f, null)) > mid(fractionToEstimate(f))) { out.push(`K5 ${s} at ${f.toFixed(3)}: raised where OET graded no sample`); f = 2; break; }
  }
  let last = -1;
  for (let f = 0; f <= 1.0001; f += 0.005) { const s = mid(estimate("WRITING", f, null)); if (s < last) { out.push(`K6 a better mark gives a lower score at ${f.toFixed(3)}`); break; } last = s; }
  for (const s of ["LISTENING", "READING"] as const)
    for (let f = 0; f <= 1; f += 0.05) if (mid(estimate(s, f, null)) !== mid(fractionToEstimate(f))) { out.push(`K7 ${s} must keep its own scale`); break; }
  return out;
}

const line = (name: string, s: Score, pick?: (x: One) => boolean) => {
  const m = measure(s, pick);
  console.log(`  ${name.padEnd(24)} gap ${m.gap.toFixed(0).padStart(5)}  mean distance ${m.abs.toFixed(0).padStart(4)}  right grade ${m.hit}/${m.n}  above ${m.over}  more than one grade off ${m.far}`);
};

if (process.argv.includes("--red=all")) {
  const faults: [string, string, () => string[]][] = [
    ["the old scale", "K1", () => problems(before)],
    ["everybody gets an A", "K3", () => problems(() => 475)],
    ["grades no longer agree", "K2", () => problems((x) => (x.row.official === "B" ? 345 : x.row.official === "A" ? 440 : 480))],
    ["very low work is raised", "K5", () => problems(after, (s, f, b) => (f < 0.35 && s !== "LISTENING" && s !== "READING" ? { lo: 220, hi: 340, grade: "C" } : estimateFor(s, f, b)))],
    ["a better mark scores less", "K6", () => problems(after, (s, f, b) => (s === "WRITING" && f > 0.6 && f < 0.65 ? { lo: 0, hi: 120, grade: null } : estimateFor(s, f, b)))],
    ["Reading is moved too", "K7", () => problems(after, (s, f, b) => estimateFor(s === "READING" ? "WRITING" : s, f, b))],
  ];
  let missed = 0;
  for (const [what, code, run] of faults) {
    const hit = run().find((p) => p.startsWith(code));
    if (!hit) missed++;
    console.log(`  ${hit ? "RED as it must be" : "MISSED"}  ${what} → ${hit ?? `no ${code}`}`);
  }
  process.exit(missed ? 1 : 0);
}

for (const skill of ["WRITING", "SPEAKING"] as const) {
  console.log(`[marker] ${skill}, 19 samples marked twice`);
  const p = (x: One) => x.row.skill === skill;
  line("before", before, p);
  line("now", after, p);
  line("now, leave-one-out", leaveOneOut, p);
}
console.log("[marker] by OET's grade, leave-one-out (both skills)");
for (const g of ["A", "B", "C+", "C"]) line(g, leaveOneOut, (x) => x.row.official === g);
const found = problems();
for (const p of found) console.error(`  FAIL ${p}`);
console.log(`[gate:marker-calibration] ${found.length ? `RED — ${found.length} problem(s)` : "GREEN"}`);
process.exit(found.length ? 1 : 0);

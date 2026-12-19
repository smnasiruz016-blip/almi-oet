// RR-465 gate (AlmiOET, 18 Dec 2026): the Writing clock tells the truth at zero.
//
// Seen live: the Writing clock reached zero while the learner was ON the page with fewer than 5 real words. The screen
// sent the letter anyway, the server refused it under the real-words minimum, and the page then said "Your answers so
// far are being submitted" AND "Time ran out for this section while you were away" at the same time. Neither was true.
//
//   U1 UNDER      zero on the page, under the minimum → the honest message ("at least 5 words are needed for
//                 feedback") and "Try again"; no submit is sent; never "being submitted", never the away wording;
//                 "Try again" gives a fresh clock
//   S1 SUBMIT     zero on the page, at or above the minimum → the letter is submitted by the screen ("auto"), once, and
//                 the "being submitted" note shows; no away wording
//   F1 FAILED     that submit refused → "was not submitted" + "Try again"; never "being submitted", never the away wording
//   W1 AWAY       the deadline passed while the page was closed (decided on load) → the away wording with "Submit what I
//                 had" / "Start this section again"; nothing sent without the learner's choice
//   C1 SOURCE     in the screen's source the away choice is rendered only under `expired && away`
//
// The screen is MOUNTED (jsdom, real effects, real one-second interval; Date.now is moved forward), and every submit
// goes to a stand-in server that applies the real floor (checkBeforeTranscription), so a doomed submit is refused the
// way production refuses it.
//
//   npx tsx scripts/gates/rr465.tsx              → GREEN, or RED with the rule that failed
//   npx tsx scripts/gates/rr465.tsx --red=all    → each injected fault must turn the gate RED by its own rule
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createRequire } from "node:module";

// jsdom ships no types and this repo has no @types/jsdom: the one constructor this gate uses, typed here.
type JsdomCtor = new (html: string, o: { url: string }) => { window: Window & typeof globalThis };
const { JSDOM } = createRequire(join(import.meta.dirname, "..", "..", "package.json"))("jsdom") as { JSDOM: JsdomCtor };

const ROOT = join(import.meta.dirname, "..", "..");
const COMPOSER = "src/components/oet/OetComposer.tsx";

// ── a DOM before React loads (react-dom decides at import whether a DOM exists) ──
const dom = new JSDOM("<!doctype html><html><body></body></html>", { url: "https://gate.local/" });
const g = globalThis as unknown as Record<string, unknown>;
for (const k of ["window", "document", "HTMLElement", "Node", "Event", "MouseEvent", "localStorage"])
  Object.defineProperty(g, k, { value: (dom.window as unknown as Record<string, unknown>)[k], configurable: true, writable: true });
Object.defineProperty(g, "navigator", { value: dom.window.navigator, configurable: true });
g.IS_REACT_ACT_ENVIRONMENT = false;

const realNow = Date.now.bind(Date);
let offsetMs = 0;
Date.now = () => realNow() + offsetMs;

// Loaded inside main(), AFTER the DOM above exists (a static import would be hoisted before it).
type Mods = {
  createElement: typeof import("react").createElement;
  createRoot: typeof import("react-dom/client").createRoot;
  AppRouterContext: typeof import("next/dist/shared/lib/app-router-context.shared-runtime").AppRouterContext;
  OetComposer: typeof import("../../src/components/oet/OetComposer").OetComposer;
  checkBeforeTranscription: typeof import("../../src/lib/oet/substance").checkBeforeTranscription;
};
let M: Mods;
async function loadModules(): Promise<Mods> {
  const react = await import("react");
  const client = await import("react-dom/client");
  const ctx = await import("next/dist/shared/lib/app-router-context.shared-runtime");
  const comp = await import("../../src/components/oet/OetComposer");
  const sub = await import("../../src/lib/oet/substance");
  return {
    createElement: react.createElement,
    createRoot: client.createRoot,
    AppRouterContext: ctx.AppRouterContext,
    OetComposer: comp.OetComposer,
    checkBeforeTranscription: sub.checkBeforeTranscription,
  };
}

const MIN = 60_000;
const ID = "gate-rr465";
const AWAY = "while you were away";
const SENDING = "being submitted";
const PAYLOAD = { caseNotes: "Case notes.", recipient: "Dr Gate", taskInstruction: "Write a letter.", wordMin: 180, wordMax: 200 };
const router = { refresh() {}, push() {}, replace() {}, back() {}, forward() {}, prefetch() {} };
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

type Obs = { text: string; buttons: string[]; posts: unknown[]; afterTryAgain: string };
type Scenario = { draft: string; startedAgoMs: number; advanceMs: number; serverRefuses?: boolean; clickTryAgain?: boolean };

async function observe(s: Scenario): Promise<Obs> {
  offsetMs = 0;
  window.localStorage.clear();
  window.localStorage.setItem(`oet-clock:${ID}`, String(Date.now() - s.startedAgoMs));
  window.localStorage.setItem(`oet-draft:${ID}`, JSON.stringify(s.draft));
  const posts: unknown[] = [];
  g.fetch = async (url: string, init?: { body?: string }) => {
    const body = init?.body ? JSON.parse(init.body) : {};
    if (String(url) === "/api/oet/submit") posts.push(body.afterTime);
    const floor = M.checkBeforeTranscription({ taskType: "WRITING_LETTER", audio: null, response: body.response });
    const ok = floor.ok && !s.serverRefuses;
    const error = !floor.ok ? floor.message : "Could not submit. Try again.";
    return { ok, json: async () => (ok ? { ok: true } : { ok: false, error }) };
  };
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = M.createRoot(host);
  root.render(
    M.createElement(
      M.AppRouterContext.Provider,
      { value: router as never },
      M.createElement(M.OetComposer, { attemptId: ID, taskType: "WRITING_LETTER", prompt: "Gate.", payload: PAYLOAD }),
    ),
  );
  await wait(300);
  offsetMs += s.advanceMs;
  await wait(1600); // one tick of the screen's one-second clock, then the submit's round trip
  const text = host.textContent ?? "";
  const buttons = [...host.querySelectorAll("button")].map((b) => (b.textContent ?? "").trim());
  let afterTryAgain = "";
  if (s.clickTryAgain) {
    const btn = [...host.querySelectorAll("button")].find((b) => (b.textContent ?? "").trim() === "Try again");
    if (btn) {
      btn.click();
      await wait(1300);
      afterTryAgain = host.textContent ?? "";
    }
  }
  root.unmount();
  host.remove();
  return { text, buttons, posts: [...posts], afterTryAgain };
}

type World = { under: Obs; dashes: Obs; submit: Obs; failed: Obs; away: Obs; source: string };

async function load(): Promise<World> {
  // 5 min reading + 40 min writing. "started 44:58 ago" = on the page, two seconds before zero.
  const nearZero = 45 * MIN - 2_000;
  return {
    under: await observe({ draft: "Dear Doctor, thank", startedAgoMs: nearZero, advanceMs: 5_000, clickTryAgain: true }),
    dashes: await observe({ draft: "Dear — — — — — — Doctor", startedAgoMs: nearZero, advanceMs: 5_000 }),
    submit: await observe({ draft: "Dear Doctor, I am writing to refer Mr Smith today.", startedAgoMs: nearZero, advanceMs: 5_000 }),
    failed: await observe({ draft: "Dear Doctor, I am writing to refer Mr Smith today.", startedAgoMs: nearZero, advanceMs: 5_000, serverRefuses: true }),
    away: await observe({ draft: "Dear Doctor, thank", startedAgoMs: 50 * MIN, advanceMs: 0 }),
    source: readFileSync(join(ROOT, COMPOSER), "utf8").replace(/\r\n/g, "\n"),
  };
}

function check(w: World): [string, string][] {
  const bad: [string, string][] = [];

  // U1
  for (const [name, o] of [["3 real words", w.under], ["2 real words among dashes", w.dashes]] as const) {
    if (!/Time is up: at least 5 words are needed for feedback/.test(o.text)) bad.push(["U1", `${name}: no honest "at least 5 words are needed for feedback" message`]);
    if (!o.buttons.includes("Try again")) bad.push(["U1", `${name}: no "Try again"`]);
    if (o.text.includes(SENDING)) bad.push(["U1", `${name}: says "${SENDING}"`]);
    if (o.text.includes(AWAY)) bad.push(["U1", `${name}: says "${AWAY}" although the learner was on the page`]);
    if (o.posts.length) bad.push(["U1", `${name}: a doomed submit was sent (${o.posts.length})`]);
  }
  const t = w.under.afterTryAgain;
  if (!t || /Time is up/.test(t) || !/Reading time\./.test(t)) bad.push(["U1", "\"Try again\" does not give a fresh clock (reading time again, no time-up message)"]);

  // S1
  if (w.submit.posts.length !== 1 || w.submit.posts[0] !== "auto") bad.push(["S1", `a 9-word letter at zero was not submitted once as "auto" (${JSON.stringify(w.submit.posts)})`]);
  if (!w.submit.text.includes(SENDING)) bad.push(["S1", `the "${SENDING}" note is missing while the letter is sent`]);
  if (w.submit.text.includes(AWAY)) bad.push(["S1", `says "${AWAY}" although the learner was on the page`]);

  // F1
  if (w.failed.text.includes(AWAY)) bad.push(["F1", `a refused submit at zero says "${AWAY}"`]);
  if (w.failed.text.includes(SENDING)) bad.push(["F1", `a refused submit at zero still says "${SENDING}"`]);
  if (!/was not submitted/.test(w.failed.text) || !w.failed.buttons.includes("Try again")) bad.push(["F1", "a refused submit at zero does not say it was not submitted, or offers no \"Try again\""]);

  // W1
  if (!w.away.text.includes(AWAY)) bad.push(["W1", "a deadline that passed while the page was closed does not show the away wording"]);
  if (!w.away.buttons.includes("Submit what I had") || !w.away.buttons.includes("Start this section again")) bad.push(["W1", "the away screen lacks \"Submit what I had\" / \"Start this section again\""]);
  if (w.away.posts.length) bad.push(["W1", "a section that ran out while away was submitted without the learner's choice"]);

  // C1
  const uses = [...w.source.matchAll(/<AwayChoice\b/g)].map((m) => m.index ?? 0);
  if (uses.length === 0) bad.push(["C1", "the away choice is gone from the screen"]);
  for (const i of uses) {
    const before = w.source.slice(Math.max(0, i - 80), i);
    if (!/\{expired && away && \(\s*$/.test(before)) bad.push(["C1", `an <AwayChoice> is rendered outside \`expired && away\`: …${before.replace(/\s+/g, " ").slice(-50)}`]);
  }

  return bad;
}

type Fault = { rule: string; name: string; apply: (w: World) => World };
const OLD_PRESENT = ` Time is up for this section. Your answers so far are ${SENDING}. Time ran out for this section ${AWAY}.`;
const FAULTS: Fault[] = [
  { rule: "U1", name: "the old screen: doomed submit, \"being submitted\" + away wording", apply: (w) => ({ ...w, under: { ...w.under, text: w.under.text + OLD_PRESENT, posts: ["auto"] } }) },
  { rule: "S1", name: "a real letter is no longer submitted at zero", apply: (w) => ({ ...w, submit: { ...w.submit, posts: [] } }) },
  { rule: "F1", name: "a refused submit shows the away choice again", apply: (w) => ({ ...w, failed: { ...w.failed, text: w.failed.text + OLD_PRESENT } }) },
  { rule: "W1", name: "the load-time away screen is gone", apply: (w) => ({ ...w, away: { ...w.away, text: w.away.text.split(AWAY).join(""), buttons: [] } }) },
  { rule: "C1", name: "AwayChoice rendered on a present failure", apply: (w) => ({ ...w, source: w.source + "\n{expired && !away && error && (\n  <AwayChoice />\n)}" }) },
];

async function main(): Promise<void> {
  M = await loadModules();
  const arg = process.argv.find((x) => x.startsWith("--red="))?.slice(6);
  const world = await load();
  if (arg) {
    let ok = true;
    for (const fault of FAULTS.filter((x) => arg === "all" || x.rule === arg)) {
      const bad = check(fault.apply(world));
      const own = bad.filter(([r]) => r === fault.rule);
      const others = [...new Set(bad.map(([r]) => r).filter((r) => r !== fault.rule))];
      const pass = own.length > 0 && others.length === 0;
      if (!pass) ok = false;
      console.log(`  ${pass ? "RED as expected" : "NOT RED BY ITS RULE"}  ${fault.rule}  ${fault.name}${own[0] ? ` — ${own[0][1]}` : ""}${others.length ? ` (also: ${others.join(", ")})` : ""}`);
    }
    console.log(ok ? "[gate:rr465] --red: every injected fault turned the gate RED by its own rule" : "[gate:rr465] --red: a fault was NOT caught by its own rule");
    process.exit(ok ? 0 : 1);
  }
  const bad = check(world);
  for (const r of ["U1", "S1", "F1", "W1", "C1"]) {
    const mine = bad.filter(([x]) => x === r);
    console.log(`  ${mine.length ? "FAIL" : "PASS"}  ${r}${mine.length ? `  ${mine.map(([, m]) => m).join(" | ")}` : ""}`);
  }
  if (bad.length) {
    console.error(`[gate:rr465] RED — ${bad.length} problem(s)`);
    process.exit(1);
  }
  console.log("[gate:rr465] all clear — Writing at zero: under 5 words says so and offers Try again; away wording only on load");
  process.exit(0);
}
void main().catch((e) => {
  console.error("[gate:rr465] RED — the gate itself failed:", e);
  process.exit(1);
});

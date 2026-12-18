// RR-467 gate (AlmiOET, 18 Dec 2026): the Reading clock tells the truth at zero when its own submit fails.
//
// Seen: the Reading screen (server clock, OetAttempt.deadlineAt) reached zero while the learner was ON the page, the
// screen's own submit at zero failed, and the page went on saying "Your answers so far are being submitted" with the
// error under it. The answers were not being submitted.
//
//   S1 SUBMIT     zero on the page → the answers are submitted by the screen ("auto"), once, and the "being submitted"
//                 note shows while that submit is in flight; no away wording
//   F1 FAILED     that submit fails → "Your answers were not submitted" + "Try again"; never "being submitted", never
//                 the away wording; "Try again" sends the answers again (the learner's choice, "chosen") and the error
//                 is gone once it succeeds
//   W1 AWAY       the deadline had passed before the page opened → the away wording with "Submit what I had" / "Start
//                 this section again"; nothing sent without the learner's choice
//   C1 SOURCE     in the screen's source every "being submitted" note is rendered only under `!error`, and every away
//                 choice only under `expired && away`
//
// The screen is MOUNTED (jsdom, real effects, real one-second interval, a real server deadline a moment in the future),
// and every submit goes to a stand-in server that applies the real late-submit rule (lateSubmitVerdict). In F1 the
// first submit fails the way a dropped connection fails (fetch rejects).
//
//   npx tsx scripts/gates/rr467.tsx              → GREEN, or RED with the rule that failed
//   npx tsx scripts/gates/rr467.tsx --red=all    → each injected fault must turn the gate RED by its own rule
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

// Loaded inside main(), AFTER the DOM above exists (a static import would be hoisted before it).
type Mods = {
  createElement: typeof import("react").createElement;
  createRoot: typeof import("react-dom/client").createRoot;
  AppRouterContext: typeof import("next/dist/shared/lib/app-router-context.shared-runtime").AppRouterContext;
  OetComposer: typeof import("../../src/components/oet/OetComposer").OetComposer;
  lateSubmitVerdict: typeof import("../../src/lib/oet/deadline").lateSubmitVerdict;
};
let M: Mods;
async function loadModules(): Promise<Mods> {
  const react = await import("react");
  const client = await import("react-dom/client");
  const ctx = await import("next/dist/shared/lib/app-router-context.shared-runtime");
  const comp = await import("../../src/components/oet/OetComposer");
  const dl = await import("../../src/lib/oet/deadline");
  return {
    createElement: react.createElement,
    createRoot: client.createRoot,
    AppRouterContext: ctx.AppRouterContext,
    OetComposer: comp.OetComposer,
    lateSubmitVerdict: dl.lateSubmitVerdict,
  };
}

const MIN = 60_000;
const ID = "gate-rr467";
const AWAY = "while you were away";
const SENDING = "being submitted";
const NETWORK = "Network error";
const PAYLOAD = {
  texts: [{ id: "t1", heading: "Text A", body: "A short reading text for the gate." }],
  questions: [{ id: "q1", stem: "Which text says this?", options: [{ id: "a", text: "Text A" }, { id: "b", text: "Text B" }] }],
};
const router = { refresh() {}, push() {}, replace() {}, back() {}, forward() {}, prefetch() {} };
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

type Obs = { text: string; buttons: string[]; posts: unknown[]; afterTryAgain: string; postsAfterTryAgain: unknown[] };
type Scenario = { deadlineInMs: number; failFirst?: boolean; clickTryAgain?: boolean };

async function observe(s: Scenario): Promise<Obs> {
  window.localStorage.clear();
  window.localStorage.setItem(`oet-draft:${ID}`, JSON.stringify({ q1: "a" }));
  const deadline = new Date(Date.now() + s.deadlineInMs);
  const posts: unknown[] = [];
  g.fetch = async (url: string, init?: { body?: string }) => {
    const body = init?.body ? JSON.parse(init.body) : {};
    if (String(url) !== "/api/oet/submit") return { ok: false, json: async () => ({ ok: false }) };
    posts.push(body.afterTime);
    if (s.failFirst && posts.length === 1) throw new TypeError("Failed to fetch");
    const ok = M.lateSubmitVerdict(deadline, body.afterTime) === "OK";
    return { ok, json: async () => (ok ? { ok: true } : { ok: false, error: "Time is up for this attempt." }) };
  };
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = M.createRoot(host);
  root.render(
    M.createElement(
      M.AppRouterContext.Provider,
      { value: router as never },
      M.createElement(M.OetComposer, {
        attemptId: ID,
        taskType: "READING_PART_A",
        prompt: "Gate.",
        payload: PAYLOAD,
        deadlineAt: deadline.toISOString(),
      }),
    ),
  );
  // the page is open before zero; then the screen's one-second clock reaches zero and its submit makes the round trip
  await wait(Math.max(0, s.deadlineInMs) + 1800);
  const text = host.textContent ?? "";
  const buttons = [...host.querySelectorAll("button")].map((b) => (b.textContent ?? "").trim());
  const before = posts.length;
  let afterTryAgain = "";
  if (s.clickTryAgain) {
    const btn = [...host.querySelectorAll("button")].find((b) => (b.textContent ?? "").trim() === "Try again");
    if (btn) {
      btn.click();
      await wait(600);
      afterTryAgain = host.textContent ?? "";
    }
  }
  root.unmount();
  host.remove();
  return { text, buttons, posts: posts.slice(0, before), afterTryAgain, postsAfterTryAgain: posts.slice(before) };
}

type World = { submit: Obs; failed: Obs; away: Obs; source: string };

async function load(): Promise<World> {
  return {
    submit: await observe({ deadlineInMs: 1_200 }),
    failed: await observe({ deadlineInMs: 1_200, failFirst: true, clickTryAgain: true }),
    away: await observe({ deadlineInMs: -10 * MIN }),
    source: readFileSync(join(ROOT, COMPOSER), "utf8").replace(/\r\n/g, "\n"),
  };
}

function check(w: World): [string, string][] {
  const bad: [string, string][] = [];

  // S1
  if (w.submit.posts.length !== 1 || w.submit.posts[0] !== "auto") bad.push(["S1", `the answers at zero were not submitted once as "auto" (${JSON.stringify(w.submit.posts)})`]);
  if (!w.submit.text.includes(SENDING)) bad.push(["S1", `the "${SENDING}" note is missing while the answers are sent`]);
  if (w.submit.text.includes(AWAY)) bad.push(["S1", `says "${AWAY}" although the learner was on the page`]);

  // F1
  const f = w.failed;
  if (f.posts.length !== 1 || f.posts[0] !== "auto") bad.push(["F1", `the failing submit at zero was not one "auto" submit (${JSON.stringify(f.posts)})`]);
  if (f.text.includes(SENDING)) bad.push(["F1", `a failed submit at zero still says "${SENDING}"`]);
  if (f.text.includes(AWAY)) bad.push(["F1", `a failed submit at zero says "${AWAY}" although the learner was on the page`]);
  if (!/Your answers were not submitted/.test(f.text)) bad.push(["F1", "a failed submit at zero does not say \"Your answers were not submitted\""]);
  if (!f.buttons.includes("Try again")) bad.push(["F1", "a failed submit at zero offers no \"Try again\""]);
  else {
    if (f.postsAfterTryAgain.length !== 1 || f.postsAfterTryAgain[0] !== "chosen") bad.push(["F1", `"Try again" did not send the answers again as "chosen" (${JSON.stringify(f.postsAfterTryAgain)})`]);
    if (f.afterTryAgain.includes(NETWORK) || /were not submitted/.test(f.afterTryAgain)) bad.push(["F1", "after a successful \"Try again\" the failure is still shown"]);
  }

  // W1
  if (!w.away.text.includes(AWAY)) bad.push(["W1", "a deadline that passed before the page opened does not show the away wording"]);
  if (!w.away.buttons.includes("Submit what I had") || !w.away.buttons.includes("Start this section again")) bad.push(["W1", "the away screen lacks \"Submit what I had\" / \"Start this section again\""]);
  if (w.away.posts.length) bad.push(["W1", "a section that ran out while away was submitted without the learner's choice"]);

  // C1
  const notes = [...w.source.matchAll(/\{TIME_UP_NOTE\}/g)].map((m) => m.index ?? 0);
  if (notes.length === 0) bad.push(["C1", "the \"being submitted\" note is gone from the screen"]);
  for (const i of notes) {
    const open = w.source.lastIndexOf("{expired &&", i);
    const cond = open < 0 ? "" : w.source.slice(open, w.source.indexOf("(", open));
    if (!/!error\b/.test(cond)) bad.push(["C1", `a "being submitted" note is rendered without \`!error\`: ${cond.replace(/\s+/g, " ") || "(no condition)"}`]);
  }
  const uses = [...w.source.matchAll(/<AwayChoice\b/g)].map((m) => m.index ?? 0);
  if (uses.length === 0) bad.push(["C1", "the away choice is gone from the screen"]);
  for (const i of uses) {
    const before = w.source.slice(Math.max(0, i - 80), i);
    if (!/\{expired && away && \(\s*$/.test(before)) bad.push(["C1", `an <AwayChoice> is rendered outside \`expired && away\`: …${before.replace(/\s+/g, " ").slice(-50)}`]);
  }

  return bad;
}

type Fault = { rule: string; name: string; apply: (w: World) => World };
const OLD_FAILED = ` Time is up for this section. Your answers so far are ${SENDING}.${NETWORK}. Try again.`;
const FAULTS: Fault[] = [
  { rule: "S1", name: "the answers are no longer submitted at zero", apply: (w) => ({ ...w, submit: { ...w.submit, posts: [] } }) },
  { rule: "F1", name: "the old screen: \"being submitted\" with the error under it, no Try again", apply: (w) => ({ ...w, failed: { ...w.failed, text: OLD_FAILED, buttons: ["Submit answers"] } }) },
  { rule: "F1", name: "a failed submit shows the away wording", apply: (w) => ({ ...w, failed: { ...w.failed, text: w.failed.text + ` Time ran out for this section ${AWAY}.` } }) },
  { rule: "W1", name: "the load-time away screen is gone", apply: (w) => ({ ...w, away: { ...w.away, text: w.away.text.split(AWAY).join(""), buttons: [] } }) },
  { rule: "C1", name: "a \"being submitted\" note rendered with no !error guard", apply: (w) => ({ ...w, source: w.source + "\n{expired && !away && (\n  <p>{TIME_UP_NOTE}</p>\n)}" }) },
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
    console.log(ok ? "[gate:rr467] --red: every injected fault turned the gate RED by its own rule" : "[gate:rr467] --red: a fault was NOT caught by its own rule");
    process.exit(ok ? 0 : 1);
  }
  const bad = check(world);
  for (const r of ["S1", "F1", "W1", "C1"]) {
    const mine = bad.filter(([x]) => x === r);
    console.log(`  ${mine.length ? "FAIL" : "PASS"}  ${r}${mine.length ? `  ${mine.map(([, m]) => m).join(" | ")}` : ""}`);
  }
  if (bad.length) {
    console.error(`[gate:rr467] RED — ${bad.length} problem(s)`);
    process.exit(1);
  }
  console.log("[gate:rr467] all clear — Reading at zero: a failed submit says it was not submitted and offers Try again; away wording only on load");
  process.exit(0);
}
void main().catch((e) => {
  console.error("[gate:rr467] RED — the gate itself failed:", e);
  process.exit(1);
});

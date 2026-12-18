// RR-460 gate (AlmiOET, 18 Dec 2026): the items RR-460 fixed stay fixed.
//
//   H1 HEADER    signed in → "Account" + "Log out", never "Log in" or the trial button; the static pages ask /api/me
//                (HeaderNav probe), and /api/me says only whether someone is signed in
//   P1 PICKER    the learner's own order: every item of a pool is served before any repeats; learners differ; the
//                session's own items are never served again while another exists; pickItemId uses it (no Math.random)
//   M1 MOCK      the mock exists (plan + start page with "Resume mock" / "Start a new mock"), and every section of the
//                plan has minutes (Reading: server clock; Writing 5+40; Speaking prep+speak) or, for Listening, is paced
//                by recordings that play once in a mock
//   M2 RUNNER    the Reading and Writing screens render a countdown (role="timer")
//   M3 AWAY      past the deadline a submit is refused unless it is the screen's own at zero (within the grace) or the
//                learner's explicit "Submit what I had"; the route applies that rule; the screen offers both choices
//   M4 SECTION   a mock's Reading Parts B and C share one section clock; advanceSession passes the mock's earlier steps
//                and closes a step whose section clock ran out
//   W1 WORDS     a word is a whitespace piece with a letter or a digit (any script); a lone dash is not a word
//   W2 FLOOR     the real-words minimum is checked on the server (substance.ts) AND on screen (Submit stays shut)
//   A1 AUDIO     no runtime TTS: the Listening audio route serves pre-rendered files only
//
//   npx tsx scripts/gates/rr460.tsx              → GREEN, or RED with the rule that failed
//   npx tsx scripts/gates/rr460.tsx --red=all    → each injected fault must turn the gate RED by its own rule
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import type { OetTaskType } from "@prisma/client";
import { OetComposer } from "../../src/components/oet/OetComposer";
import { HeaderNav } from "../../src/components/HeaderNav";
import { productNavFor, showTrialCta } from "../../src/components/header-nav";
import { pickFromSweep } from "../../src/lib/oet/sweep";
import { MOCK_PLAN, OET_TASKS } from "../../src/lib/oet/registry";
import { attemptLimitSeconds, lateSubmitVerdict, mockStepDeadline, AUTO_SUBMIT_GRACE_SECONDS } from "../../src/lib/oet/deadline";
import { TIMING } from "../../src/lib/oet/exam-shape";
import { listeningAudioPolicy } from "../../src/lib/oet/audio-policy";
import { words } from "../../src/lib/oet/words";
import { MIN_LETTER_WORDS, checkBeforeTranscription } from "../../src/lib/oet/substance";

const ROOT = join(import.meta.dirname, "..", "..");
const rd = (p: string) => (existsSync(join(ROOT, p)) ? readFileSync(join(ROOT, p), "utf8").replace(/\r\n/g, "\n") : "");
const FILES = [
  "src/components/GlobalHeader.tsx",
  "src/components/useSignedIn.ts",
  "src/app/api/me/route.ts",
  "src/lib/oet/session.ts",
  "src/app/(app)/practice/mock/page.tsx",
  "src/app/api/oet/submit/route.ts",
  "src/app/api/oet/restart-clock/route.ts",
  "src/components/oet/OetComposer.tsx",
  "src/app/api/oet/audio/[attemptId]/route.ts",
];

const router = { refresh() {}, push() {}, replace() {}, back() {}, forward() {}, prefetch() {} };
const render = (el: ReturnType<typeof createElement>) =>
  renderToStaticMarkup(createElement(AppRouterContext.Provider, { value: router as never }, el));

type World = {
  files: Map<string, string>;
  nav: typeof productNavFor;
  trial: typeof showTrialCta;
  headerHtml: (signedIn: boolean) => string;
  pick: typeof pickFromSweep;
  plan: OetTaskType[];
  limit: typeof attemptLimitSeconds;
  timing: typeof TIMING;
  listeningOnePassInMock: boolean;
  composerHtml: (taskType: OetTaskType) => string;
  verdict: typeof lateSubmitVerdict;
  stepDeadline: typeof mockStepDeadline;
  count: typeof words;
  minWords: number;
  serverFloor: (text: string) => boolean;
};

function load(): World {
  return {
    files: new Map(FILES.map((p) => [p, rd(p)] as [string, string])),
    nav: productNavFor,
    trial: showTrialCta,
    headerHtml: (signedIn) => render(createElement(HeaderNav, { signedIn, probe: !signedIn, logout: () => {} })),
    pick: pickFromSweep,
    plan: MOCK_PLAN,
    limit: attemptLimitSeconds,
    timing: TIMING,
    listeningOnePassInMock: listeningAudioPolicy({ mode: "MOCK" }).onePass,
    composerHtml: (taskType) =>
      render(
        createElement(OetComposer, {
          attemptId: "gate-rr460",
          taskType,
          prompt: "Gate.",
          payload: taskType === "WRITING_LETTER" ? { caseNotes: "Notes.", wordMin: 180, wordMax: 200 } : { texts: [], questions: [] },
          deadlineAt: null,
        }),
      ),
    verdict: lateSubmitVerdict,
    stepDeadline: mockStepDeadline,
    count: words,
    minWords: MIN_LETTER_WORDS,
    serverFloor: (text) => checkBeforeTranscription({ taskType: "WRITING_LETTER", audio: null, response: { text } }).ok,
  };
}

function check(w: World): [string, string][] {
  const bad: [string, string][] = [];
  const f = (p: string) => w.files.get(p) ?? "";

  // H1
  const inNav = w.nav(true);
  if (!inNav.some((i) => i.label === "Account" && i.href === "/account")) bad.push(["H1", "signed-in nav has no \"Account\" → /account"]);
  if (inNav.some((i) => /log in/i.test(i.label) || i.href === "/login")) bad.push(["H1", "signed-in nav still offers \"Log in\""]);
  if (w.trial(true)) bad.push(["H1", "signed-in header still shows the trial button"]);
  const inHtml = w.headerHtml(true);
  if (/>Log in</.test(inHtml) || /Try free for 48 hours/.test(inHtml) || !/>Account</.test(inHtml) || !/Log out/.test(inHtml))
    bad.push(["H1", "the rendered signed-in header shows Log in / the trial, or lacks Account / Log out"]);
  if (!/<HeaderNav[^>]*probe=\{!signedIn\}/.test(f("src/components/GlobalHeader.tsx")))
    bad.push(["H1", "GlobalHeader does not let the static pages (user null) ask /api/me"]);
  if (!/fetch\("\/api\/me"/.test(f("src/components/useSignedIn.ts"))) bad.push(["H1", "useSignedIn does not ask /api/me"]);
  const me = f("src/app/api/me/route.ts");
  if (!/loggedIn: Boolean\(user\)/.test(me) || /email|user\.id/.test(me.replace(/\/\/[^\n]*/g, "")))
    bad.push(["H1", "/api/me missing, or says more than whether someone is signed in"]);

  // P1
  const ids = Array.from({ length: 12 }, (_, i) => `item-${String(i).padStart(2, "0")}`);
  const diff = new Map(ids.map((id, i) => [id, (["FOUNDATION", "CORE", "STRETCH"] as const)[i % 3]]));
  const walk = (learner: string, n: number) => {
    const history: string[] = [];
    for (let i = 0; i < n; i++) {
      const id = w.pick({ ids, difficultyOf: diff, difficulty: "CORE", history, excludeIds: [], seedKey: `${learner}|READING_PART_A|common|` });
      if (id) history.push(id);
    }
    return history;
  };
  const a = walk("learner-a", ids.length);
  if (new Set(a).size !== ids.length) bad.push(["P1", `${ids.length} picks served only ${new Set(a).size} distinct items (repeats before all were seen)`]);
  const b = walk("learner-b", ids.length);
  if (a.join() === b.join()) bad.push(["P1", "two learners get the same order"]);
  const again = walk("learner-a", ids.length + 1);
  if (again.slice(0, ids.length).join() !== a.join()) bad.push(["P1", "one learner's order is not stable"]);
  const ex = w.pick({ ids, difficultyOf: diff, difficulty: "CORE", history: [], excludeIds: ids.slice(0, 11), seedKey: "x" });
  if (ex !== ids[11]) bad.push(["P1", "an item this session already holds was served while another was free"]);
  const session = f("src/lib/oet/session.ts");
  const pickBody = session.slice(session.indexOf("async function pickItemId("), session.indexOf("async function pickPracticeStart(")).replace(/\/\/[^\n]*/g, "");
  if (!/pickFromSweep\(/.test(pickBody) || /Math\.random\(\)/.test(pickBody)) bad.push(["P1", "pickItemId does not use the learner's sweep (or still draws Math.random())"]);

  // M1
  if (w.plan.length === 0) bad.push(["M1", "OET has no mock plan"]);
  const mockPage = f("src/app/(app)/practice/mock/page.tsx");
  if (!/Resume mock/.test(mockPage) || !/Start a new mock/.test(mockPage)) bad.push(["M1", "the mock start page does not offer \"Resume mock\" and \"Start a new mock\""]);
  for (const t of new Set(w.plan)) {
    const sub = OET_TASKS[t].subTest;
    const minutes =
      sub === "READING" ? (w.limit(t, 0) ?? 0) / 60
      : sub === "WRITING" ? (w.timing.writingReadingSeconds + w.timing.writingWritingSeconds) / 60
      : sub === "SPEAKING" ? (w.timing.speakingPrepSecondsMin + w.timing.speakingSpeakSeconds) / 60
      : w.listeningOnePassInMock ? 1 : 0; // Listening: paced by the recordings, each played once in a mock
    if (!(minutes > 0)) bad.push(["M1", `mock section ${t} has no minutes`]);
  }

  // M2
  for (const t of ["READING_PART_A", "READING_PART_B", "WRITING_LETTER"] as OetTaskType[])
    if (!/role="timer"/.test(w.composerHtml(t))) bad.push(["M2", `the ${t} screen renders no countdown`]);

  // M3
  const now = new Date("2026-12-18T12:00:00Z");
  const past = new Date(now.getTime() - 10 * 60_000);
  const justPast = new Date(now.getTime() - 30_000);
  const future = new Date(now.getTime() + 60_000);
  const cases: [Date | null, unknown, "OK" | "REFUSE", string][] = [
    [past, undefined, "REFUSE", "a plain submit after the deadline (away) is accepted without the learner's choice"],
    [past, "auto", "REFUSE", `a screen "auto" submit ${10} min late (beyond the ${AUTO_SUBMIT_GRACE_SECONDS}s grace) is accepted`],
    [past, "chosen", "OK", "the learner's explicit \"Submit what I had\" is refused"],
    [justPast, "auto", "OK", "the screen's own submit at zero (within the grace) is refused — the dead end RR-460 fixed"],
    [future, undefined, "OK", "a submit before the deadline is refused"],
    [null, undefined, "OK", "an attempt with no server clock is refused"],
  ];
  for (const [d, at, want, why] of cases) if (w.verdict(d, at, now) !== want) bad.push(["M3", why]);
  const submitRoute = f("src/app/api/oet/submit/route.ts");
  if (!/lateSubmitVerdict\(attempt\.deadlineAt, afterTime\) === "REFUSE"/.test(submitRoute) || /if \(isPastDeadline\(attempt\.deadlineAt\)\)/.test(submitRoute))
    bad.push(["M3", "the submit route does not apply lateSubmitVerdict"]);
  const comp = f("src/components/oet/OetComposer.tsx");
  for (const k of ["CLOCK_COPY.away", "CLOCK_COPY.submitWhatIHad", "CLOCK_COPY.startAgain", '"chosen"', '"auto"'])
    if (!comp.includes(k)) bad.push(["M3", `the screen lacks ${k}`]);
  if (!/isPastDeadline\(attempt\.deadlineAt\)/.test(f("src/app/api/oet/restart-clock/route.ts"))) bad.push(["M3", "\"Start this section again\" has no route, or it can stretch a running clock"]);

  // M4
  const d = new Date("2026-12-18T13:00:00Z");
  const shared = w.stepDeadline("READING_PART_C", 0, [{ taskType: "READING_PART_B", deadlineAt: d }], now);
  if (!shared || shared.getTime() !== d.getTime()) bad.push(["M4", "a mock's Reading Part C does not run on the clock Part B started"]);
  const own = w.stepDeadline("READING_PART_A", 0, [{ taskType: "READING_PART_B", deadlineAt: d }], now);
  if (!own || own.getTime() !== now.getTime() + w.timing.readingPartASeconds * 1000) bad.push(["M4", "Reading Part A does not get its own 15 minutes"]);
  if (!/earlier: session\.mode === "MOCK" \? session\.attempts : undefined/.test(session) || !/closeTimedOutStep\(ok\.id, userId\)/.test(session))
    bad.push(["M4", "advanceSession does not carry the section clock, or never closes a step whose clock ran out"]);

  // W1
  const wc: [string, number][] = [["", 0], ["— – - … • *", 0], ["The patient — a 54-year-old man — was seen.", 7], ["Dear Dr Smith,\nRe: Mr Jones", 6], ["92% 4.5 1:1000", 3], ["é 日本 ½", 3]];
  for (const [t, n] of wc) if (w.count(t) !== n) bad.push(["W1", `words(${JSON.stringify(t)}) = ${w.count(t)}, expected ${n}`]);

  // W2
  if (w.minWords < 1) bad.push(["W2", "no real-words minimum"]);
  if (w.serverFloor("— — — — — — — —")) bad.push(["W2", "the server sends a letter of dashes to AI feedback"]);
  if (!w.serverFloor("Dear Doctor, I am writing to refer Mr Smith.")) bad.push(["W2", "the server refuses a real letter"]);
  if (!/const tooShort = words < MIN_LETTER_WORDS;/.test(comp) || !/disabled=\{submitting \|\| reading \|\| expired \|\| tooShort\}/.test(comp))
    bad.push(["W2", "the screen does not hold Submit shut below the real-words minimum"]);

  // A1
  const audio = f("src/app/api/oet/audio/[attemptId]/route.ts");
  if (/synthesizeSpeech|synthesizeDialogue|@\/lib\/ai\/openai/.test(audio)) bad.push(["A1", "the Listening audio route can still fall back to runtime TTS"]);

  return bad;
}

type Fault = { rule: string; name: string; apply: (w: World) => World };
const withFile = (w: World, p: string, fn: (s: string) => string): World => ({ ...w, files: new Map([...w.files, [p, fn(w.files.get(p) ?? "")]]) });
const FAULTS: Fault[] = [
  { rule: "H1", name: "signed-in nav says Log in again", apply: (w) => ({ ...w, nav: () => [{ label: "Practice", href: "/practice" }, { label: "Log in", href: "/login" }] }) },
  { rule: "P1", name: "picker with no memory of what was served", apply: (w) => ({ ...w, pick: (i) => i.ids[0] ?? null }) },
  { rule: "M1", name: "Writing loses its minutes", apply: (w) => ({ ...w, timing: { ...w.timing, writingReadingSeconds: 0, writingWritingSeconds: 0 } as typeof TIMING }) },
  { rule: "M2", name: "screens render no countdown", apply: (w) => ({ ...w, composerHtml: () => "<div>no clock</div>" }) },
  { rule: "M3", name: "late submits accepted silently", apply: (w) => ({ ...w, verdict: () => "OK" }) },
  { rule: "M4", name: "each Reading B/C item gets its own 45 minutes", apply: (w) => ({ ...w, stepDeadline: (t, s, _e, n) => new Date((n ?? new Date()).getTime() + (attemptLimitSeconds(t, s) ?? 0) * 1000) }) },
  { rule: "W1", name: "old whitespace split counts a dash", apply: (w) => ({ ...w, count: (s) => (typeof s === "string" ? (s.match(/\S+/g) ?? []).length : 0) }) },
  { rule: "W2", name: "screen lets an empty letter be submitted", apply: (w) => withFile(w, "src/components/oet/OetComposer.tsx", (s) => s.replace("disabled={submitting || reading || expired || tooShort}", "disabled={submitting || reading}")) },
  { rule: "A1", name: "runtime TTS fallback restored", apply: (w) => withFile(w, "src/app/api/oet/audio/[attemptId]/route.ts", (s) => 'import { synthesizeSpeech } from "@/lib/ai/openai";\n' + s) },
];

const arg = process.argv.find((x) => x.startsWith("--red="))?.slice(6);
const world = load();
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
  console.log(ok ? "[gate:rr460] --red: every injected fault turned the gate RED by its own rule" : "[gate:rr460] --red: a fault was NOT caught by its own rule");
  process.exit(ok ? 0 : 1);
}
const bad = check(world);
for (const r of ["H1", "P1", "M1", "M2", "M3", "M4", "W1", "W2", "A1"]) {
  const mine = bad.filter(([x]) => x === r);
  console.log(`  ${mine.length ? "FAIL" : "PASS"}  ${r}${mine.length ? `  ${mine.map(([, m]) => m).join(" | ")}` : ""}`);
}
if (bad.length) {
  console.error(`[gate:rr460] RED — ${bad.length} problem(s)`);
  process.exit(1);
}
console.log("[gate:rr460] all clear — header, picker, mock clock, word rule, real-words minimum and no runtime TTS hold");

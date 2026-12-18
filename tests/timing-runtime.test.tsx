/**
 * TIMING — RUNTIME BEHAVIOUR, WITH THE CLOCK UNDER TEST CONTROL.
 *
 * WHAT THIS EXISTS TO COVER, AND WHY IT IS A SECOND FILE.
 *
 * `scripts/gates/timing.tsx` renders the composers with `renderToStaticMarkup`.
 * That runs component bodies and useState initialisers, so it proves what the
 * FIRST FRAME contains — 15:00, 05:00, 02:00, a disabled textarea. It runs no
 * effects at all. Every countdown in this product lives in a `useEffect` +
 * `setInterval`, so after that first frame the static gate proves nothing:
 *
 *   - a clock that renders 15:00 and never decrements passes it
 *   - inputs that never lock at zero pass it
 *   - a Writing reading-phase that never ends pass it
 *   - a Speaking prep phase that never releases the record button passes it
 *
 * Every one of those is a shipped-looking product with a dead timer. So these
 * tests mount into a real DOM (jsdom), run the real effects, and DRIVE THE CLOCK
 * with vitest's fake timers — advancing time by an exact number of seconds and
 * asserting what changed.
 *
 * ⚠️ NO BROWSER EXECUTED THIS CODE. jsdom is a DOM implementation in Node, not a
 * browser: no layout, no paint, no real rAF scheduling, and — relevant here —
 * MediaRecorder and getUserMedia do not exist. What is proven below is React
 * state, effects and rendered DOM under a controlled clock. What is NOT proven
 * is anything a browser does. See the report; this must not be described as a
 * browser check.
 *
 * EXPECTED VALUES ARE HAND-TYPED from OET's published timings — 15 minutes, 5
 * then 40, 2 minutes — never imported from TIMING or read back off the
 * component. The number of seconds each test advances is likewise typed here.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { createElement, type ReactElement } from "react";
import type { OetTaskType } from "@prisma/client";
import { OetComposer } from "@/components/oet/OetComposer";

declare global {
  // eslint-disable-next-line no-var
  var IS_REACT_ACT_ENVIRONMENT: boolean;
}

const router = {
  refresh() {},
  push() {},
  replace() {},
  back() {},
  forward() {},
  prefetch() {},
};

let container: HTMLDivElement;
let root: Root;
// RR-460: the screen submits by itself at zero; every submit is recorded here, never sent.
let posts: { url: string; body: Record<string, unknown> }[] = [];

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  vi.useFakeTimers();
  window.localStorage.clear();
  posts = [];
  vi.stubGlobal("fetch", (url: string, init?: { body?: string }) => {
    posts.push({ url: String(url), body: init?.body ? JSON.parse(init.body) : {} });
    return Promise.resolve({ ok: true, json: () => Promise.resolve({ ok: true }) });
  });
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function mount(el: ReactElement) {
  act(() => {
    root.render(createElement(AppRouterContext.Provider, { value: router as never }, el));
  });
}

function composer(taskType: string, payload: unknown, allowSkipPreparation?: boolean, deadlineAt?: string | null) {
  return (
    <OetComposer
      attemptId="runtime-test"
      taskType={taskType as OetTaskType}
      prompt="Runtime test."
      payload={payload}
      allowSkipPreparation={allowSkipPreparation}
      deadlineAt={deadlineAt}
    />
  );
}

/** Advance the fake clock by whole seconds and let React flush. */
function tick(seconds: number) {
  act(() => {
    vi.advanceTimersByTime(seconds * 1000);
  });
}

const text = () => container.textContent ?? "";
const timer = () => container.querySelector('[role="timer"]')?.textContent ?? "";
const buttonNamed = (label: string) =>
  [...container.querySelectorAll("button")].find((b) => (b.textContent ?? "").includes(label));

const READING_PAYLOAD = {
  texts: [{ id: "A", heading: "Text A", body: "Body." }],
  questions: [{ id: "q1", stem: "A question stem." }],
};
const WRITING_PAYLOAD = {
  caseNotes: "Case notes.",
  recipient: "Dr Test",
  taskInstruction: "Write a referral letter.",
  wordMin: 180,
  wordMax: 200,
};
const SPEAKING_PAYLOAD = {
  setting: "A ward.",
  candidateRole: "You are the nurse.",
  patientRole: "The patient is anxious.",
  candidateCard: "Task card.",
  prepSeconds: 120,
  speakSeconds: 300,
};

describe("the countdown actually decrements", () => {
  it("Reading Part A goes 15:00 → 14:59 → 14:00 → 10:00", () => {
    mount(composer("READING_PART_A", READING_PAYLOAD));
    expect(timer()).toContain("15:00");

    tick(1);
    expect(timer()).toContain("14:59");

    tick(59);
    expect(timer()).toContain("14:00");

    // 15 minutes minus 5 minutes = 10:00. Hand-typed, not computed from TIMING.
    tick(4 * 60);
    expect(timer()).toContain("10:00");
  });
});

describe("Reading Part A expires at 15 minutes", () => {
  it("RR-460: at 00:00 the section ends by itself — inputs lock, the notice shows, the answers given are submitted", () => {
    mount(composer("READING_PART_A", READING_PAYLOAD));

    const input = () => container.querySelector("input[type=text]") as HTMLInputElement | null;
    const submit = () => buttonNamed("Submit answers") as HTMLButtonElement | undefined;

    expect(input()?.disabled).toBe(false);
    expect(submit()?.disabled).toBe(false);

    // One second before the limit: still open.
    tick(15 * 60 - 1);
    expect(input()?.disabled).toBe(false);
    expect(text()).not.toContain("Time is up");

    expect(posts).toHaveLength(0);

    // The limit.
    tick(1);
    expect(timer()).toContain("Time is up");
    expect(input()?.disabled).toBe(true);
    expect(text()).toContain("Time is up for this section");
    expect(text()).not.toContain("while you were away");

    // RR-460: the learner was here, so the answers given are submitted by the screen ("auto"), once.
    expect(posts.filter((p) => p.url === "/api/oet/submit")).toHaveLength(1);
    expect(posts[0].body.afterTime).toBe("auto");
    expect((container.querySelector('[data-testid="submit-answers"]') as HTMLButtonElement).disabled).toBe(true);

    // And it does not keep counting into negative time, or submit twice.
    tick(120);
    expect(timer()).toContain("Time is up");
    expect(posts.filter((p) => p.url === "/api/oet/submit")).toHaveLength(1);
  });

  it("RR-460: a section that ran out while the learner was away is NEVER submitted without their choice", () => {
    mount(composer("READING_PART_A", READING_PAYLOAD, undefined, new Date(Date.now() - 60_000).toISOString()));
    tick(5);
    expect(text()).toContain("Time ran out for this section while you were away");
    expect(posts).toHaveLength(0);
    const choose = buttonNamed("Submit what I had") as HTMLButtonElement;
    expect(buttonNamed("Start this section again")).toBeDefined();
    act(() => choose.click());
    expect(posts).toHaveLength(1);
    expect(posts[0].body.afterTime).toBe("chosen");
  });
});

describe("Writing crosses from reading time into writing time", () => {
  it("unlocks the composer at 5 minutes, then runs a 40-minute countdown to zero", () => {
    mount(composer("WRITING_LETTER", WRITING_PAYLOAD));

    const textarea = () => container.querySelector("textarea") as HTMLTextAreaElement | null;
    const submit = () => buttonNamed("Submit letter") as HTMLButtonElement | undefined;

    // Reading phase: case notes readable, composer shut, submit shut.
    expect(timer()).toContain("05:00");
    expect(text()).toContain("Case notes");
    expect(textarea()?.disabled).toBe(true);
    expect(submit()?.disabled).toBe(true);

    tick(4 * 60 + 59);
    expect(textarea()?.disabled).toBe(true);

    // 5 minutes: the phase flips on its own, with no interaction.
    tick(1);
    expect(textarea()?.disabled).toBe(false);
    // RR-460: the real-words minimum is on screen too — an empty letter cannot be submitted.
    expect(submit()?.disabled).toBe(true);
    expect(text()).toContain("Write at least 5 words");
    expect(timer()).toContain("40:00");
    expect(text()).toContain("Case notes"); // still readable while writing

    tick(60);
    expect(timer()).toContain("39:00");

    // 40 minutes of writing: time up, composer shut. RR-465: the letter is EMPTY (under the 5 real words the server
    // needs), so nothing is sent and the screen says so honestly — never "being submitted", never "while you were away".
    expect(posts).toHaveLength(0);
    tick(39 * 60);
    expect(timer()).toContain("Time is up");
    expect(textarea()?.disabled).toBe(true);
    expect(text()).toContain("Time is up: at least 5 words are needed for feedback");
    expect(text()).not.toContain("being submitted");
    expect(text()).not.toContain("while you were away");
    expect(buttonNamed("Try again")).toBeDefined();
    expect(posts).toHaveLength(0);
  });

  it("RR-465: a letter of 5+ real words is still submitted by the screen at zero (\"auto\")", () => {
    window.localStorage.setItem("oet-draft:runtime-test", JSON.stringify("Dear Doctor, I am writing to refer Mr Smith."));
    mount(composer("WRITING_LETTER", WRITING_PAYLOAD));
    tick(45 * 60);
    expect(text()).toContain("Time is up for this section");
    expect(text()).not.toContain("while you were away");
    expect(posts).toHaveLength(1);
    expect(posts[0].body.afterTime).toBe("auto");
  });

  it("RR-460: a reload keeps the clock (no fresh 45 minutes), and time that ran out while away asks first", () => {
    window.localStorage.setItem("oet-clock:runtime-test", String(Date.now() - 10 * 60 * 1000));
    mount(composer("WRITING_LETTER", WRITING_PAYLOAD));
    tick(1);
    expect(timer()).toContain("34:5"); // 45 − 10 minutes, not 05:00 again
    act(() => root.unmount());
    root = createRoot(container);
    window.localStorage.setItem("oet-clock:runtime-test", String(Date.now() - 50 * 60 * 1000));
    mount(composer("WRITING_LETTER", WRITING_PAYLOAD));
    tick(2);
    expect(text()).toContain("Time ran out for this section while you were away");
    expect(posts).toHaveLength(0);
  });
});

describe("Speaking preparation releases recording on its own", () => {
  it("opens the record button at 2 minutes with no click", () => {
    mount(composer("SPEAKING_ROLEPLAY", SPEAKING_PAYLOAD));

    const record = () => buttonNamed("Start recording") as HTMLButtonElement | undefined;

    expect(timer()).toContain("02:00");
    expect(record()?.disabled).toBe(true);
    expect(text()).toContain("Preparation time.");

    tick(60);
    expect(timer()).toContain("01:00");
    expect(record()?.disabled).toBe(true);

    tick(59);
    expect(record()?.disabled).toBe(true);

    // 2 minutes. Nothing was clicked.
    tick(1);
    expect(record()?.disabled).toBe(false);
    expect(text()).not.toContain("Preparation time.");
  });

  it("reads prepSeconds from the payload at runtime, not a constant", () => {
    mount(composer("SPEAKING_ROLEPLAY", { ...SPEAKING_PAYLOAD, prepSeconds: 173 }));
    const record = () => buttonNamed("Start recording") as HTMLButtonElement | undefined;

    expect(timer()).toContain("02:53");
    tick(172);
    expect(record()?.disabled).toBe(true);
    tick(1);
    expect(record()?.disabled).toBe(false);
  });
});

describe("the practice skip button ends preparation immediately", () => {
  it("releases recording on click in practice, and does not exist in a mock", () => {
    mount(composer("SPEAKING_ROLEPLAY", SPEAKING_PAYLOAD, true));
    const record = () => buttonNamed("Start recording") as HTMLButtonElement | undefined;
    const skip = () => buttonNamed("Skip preparation") as HTMLButtonElement | undefined;

    expect(record()?.disabled).toBe(true);
    expect(skip()).toBeDefined();

    act(() => skip()!.click());
    expect(record()?.disabled).toBe(false);
    expect(skip()).toBeUndefined();
    // Skipping must not leave the clock running behind the screen.
    tick(300);
    expect(record()?.disabled).toBe(false);
  });

  it("has no skip button at all when preparation is mandatory", () => {
    mount(composer("SPEAKING_ROLEPLAY", SPEAKING_PAYLOAD, undefined));
    expect(buttonNamed("Skip preparation")).toBeUndefined();
    tick(119);
    expect((buttonNamed("Start recording") as HTMLButtonElement).disabled).toBe(true);
    tick(1);
    expect((buttonNamed("Start recording") as HTMLButtonElement).disabled).toBe(false);
  });
});

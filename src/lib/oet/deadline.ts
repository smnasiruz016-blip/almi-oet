/**
 * THE SERVER'S CLOCK FOR A TIMED ATTEMPT.
 *
 * ── THE DEFECT ──────────────────────────────────────────────────────────────
 *
 * The countdown lived entirely in OetComposer, so it restarted on every render
 * of a fresh page. A candidate who pressed F5 got a new fifteen minutes, and
 * "Part A is strictly timed and you must complete all 20 question items within
 * 15 minutes" — the line PR #19 built a sealed section around — was decoration.
 * A clock that only exists in the browser is not a clock.
 *
 * `OetAttempt.deadlineAt` is now stamped by the SERVER when the attempt is
 * created, and both the countdown and the submit route read it. A reload
 * recomputes the remaining time from it instead of restarting it.
 *
 * ── 🔴 WHERE THE LIMIT COMES FROM, AND WHY NOT `timeLimitSeconds` ───────────
 *
 * The command that asked for this said `deadlineAt = now + timeLimitSeconds`.
 * That is wrong against this repo, and measurably so: of 516 seeded items, 336
 * carry `timeLimitSeconds: 0` — including EVERY Reading item, the ones this
 * change exists for. Only the 180 Writing items carry a non-zero value (2700).
 * `now + 0` would have expired every Reading attempt the instant it was created.
 *
 * The countdown the candidate actually sees comes from `TIMING` in exam-shape.ts,
 * which is sourced (see TIMING_SOURCES). So the deadline is derived from the
 * SAME constants the UI counts down from — otherwise the server and the browser
 * would be enforcing two different clocks, which is the bug in a new costume.
 * `timeLimitSeconds` is honoured when an item actually sets one, so per-item
 * overrides keep working.
 *
 * ── 🔴 WHY ONLY READING HAS A DEADLINE ──────────────────────────────────────
 *
 * A wrong deadline is worse than none: it refuses work the UI never warned
 * about. Measured against the composers on 2 September 2026:
 *
 *   ReadingComposer    ONE countdown, started at mount, limit fixed by task
 *                      type. A wall-clock deadline from attempt creation is
 *                      exactly what it displays.          -> deadline set
 *   ListeningComposer  no countdown at all; the audio paces it.  -> null
 *   WritingComposer    TWO learner-driven phases (5 min reading, then 40 min
 *                      writing). The writing clock starts when the candidate
 *                      chooses to start it, so wall-clock time from creation is
 *                      not what the screen shows.                -> null
 *   SpeakingComposer   a preparation timer only, then a recording. There is no
 *                      overall limit on screen to enforce.        -> null
 *
 * Null means "no server deadline", which is what every attempt had before this
 * column existed. Nothing is enforced that the candidate was not shown.
 */
import type { OetTaskType } from "@prisma/client";
import { TIMING } from "@/lib/oet/exam-shape";

/**
 * Seconds this attempt may take, or null when no server deadline applies.
 *
 * @param itemTimeLimitSeconds `OetItem.timeLimitSeconds` — honoured when an item
 *        sets one; 0 (the seeded default for every Reading item) means "use the
 *        published limit for the task type".
 */
export function attemptLimitSeconds(
  taskType: OetTaskType,
  itemTimeLimitSeconds: number,
): number | null {
  if (taskType === "READING_PART_A") {
    return itemTimeLimitSeconds > 0 ? itemTimeLimitSeconds : TIMING.readingPartASeconds;
  }
  if (taskType === "READING_PART_B" || taskType === "READING_PART_C") {
    return itemTimeLimitSeconds > 0 ? itemTimeLimitSeconds : TIMING.readingPartsBandCSeconds;
  }
  return null;
}

/** The instant this attempt stops accepting a submission, or null. */
export function attemptDeadline(
  taskType: OetTaskType,
  itemTimeLimitSeconds: number,
  now: Date = new Date(),
): Date | null {
  const seconds = attemptLimitSeconds(taskType, itemTimeLimitSeconds);
  return seconds === null ? null : new Date(now.getTime() + seconds * 1000);
}

/** Has this attempt's server deadline passed? Null deadline never expires. */
export function isPastDeadline(deadlineAt: Date | null | undefined, now: Date = new Date()): boolean {
  return deadlineAt instanceof Date && deadlineAt.getTime() <= now.getTime();
}

/** Whole seconds left, floored at 0. Null deadline yields null — the caller
 *  falls back to whatever it did before there was a server clock. */
export function secondsRemaining(
  deadlineAt: Date | string | null | undefined,
  now: Date = new Date(),
): number | null {
  if (!deadlineAt) return null;
  const end = deadlineAt instanceof Date ? deadlineAt : new Date(deadlineAt);
  if (Number.isNaN(end.getTime())) return null;
  return Math.max(0, Math.floor((end.getTime() - now.getTime()) / 1000));
}

// ── RR-460 · THE MOCK COUNTDOWN STANDARD ────────────────────────────────────
//
// Before RR-460, three things were wrong with the clock, measured in this repo:
//   1. At zero the Reading screen locked the answers and said "submit to see how you did" — and the submit route then
//      refused every submit past deadlineAt with 422. A learner who was there when the clock ran out could neither
//      submit nor move on: in a mock that was a dead end.
//   2. A learner who came back after the deadline (reload or new visit) got the same 422, with no choice offered.
//   3. A mock's Reading Parts B and C (6 + 2 items) each got their own 45 minutes, so the "45 minutes in total" section
//      could run for six hours.
// Now: zero while present → the answers given are submitted by the screen itself ("auto", accepted for a short grace
// after the deadline); away → the learner chooses "Submit what I had" ("chosen") or "Start this section again" (a fresh
// clock, /api/oet/restart-clock); a mock's Reading B and C share one clock (mockStepDeadline).

/** How the late submit was made. Absent = an ordinary submit. */
export type AfterTime = "auto" | "chosen";

/** Seconds after the deadline in which the screen's own submit at zero is still accepted (network and a slow tab). */
export const AUTO_SUBMIT_GRACE_SECONDS = 120;

/** The server's answer to a submit. Past the deadline, only the screen's own submit at zero (within the grace) or the
 *  learner's explicit "Submit what I had" is accepted; anything else is refused, so a section that ran out while the
 *  learner was away is NEVER submitted without their choice. */
export function lateSubmitVerdict(
  deadlineAt: Date | null | undefined,
  afterTime: unknown,
  now: Date = new Date(),
): "OK" | "REFUSE" {
  if (!isPastDeadline(deadlineAt, now)) return "OK";
  if (afterTime === "chosen") return "OK";
  if (afterTime === "auto" && now.getTime() - (deadlineAt as Date).getTime() <= AUTO_SUBMIT_GRACE_SECONDS * 1000) return "OK";
  return "REFUSE";
}

/** Task types that share ONE section clock inside a mock: OET's "45 minutes in total to complete Reading Parts B and C"
 *  (TIMING_SOURCES.readingBandC). */
export const SHARED_SECTION_TASKS: readonly OetTaskType[] = ["READING_PART_B", "READING_PART_C"];

/** The deadline of a MOCK step: a Reading B/C step takes the section clock already running (the latest deadline of the
 *  earlier B/C steps — "Start this section again" moves it), otherwise its own limit as in practice. */
export function mockStepDeadline(
  taskType: OetTaskType,
  itemTimeLimitSeconds: number,
  earlier: readonly { taskType: OetTaskType; deadlineAt: Date | null }[],
  now: Date = new Date(),
): Date | null {
  if (SHARED_SECTION_TASKS.includes(taskType)) {
    const running = earlier
      .filter((a) => SHARED_SECTION_TASKS.includes(a.taskType) && a.deadlineAt instanceof Date)
      .map((a) => (a.deadlineAt as Date).getTime());
    if (running.length) return new Date(Math.max(...running));
  }
  return attemptDeadline(taskType, itemTimeLimitSeconds, now);
}

/** The Writing clock, kept in the browser (localStorage, keyed by attempt): the 5 minutes of reading time, then 40 of
 *  writing, from the moment the task was first opened — so a reload never hands out a fresh 45 minutes. */
export function writingClock(
  startedAtMs: number,
  nowMs: number,
  t: { readingSeconds: number; writingSeconds: number },
): { phase: "reading" | "writing"; readingLeft: number; writingLeft: number; over: boolean } {
  const elapsed = Math.max(0, Math.floor((nowMs - startedAtMs) / 1000));
  const readingLeft = Math.max(0, t.readingSeconds - elapsed);
  const writingLeft = Math.max(0, t.readingSeconds + t.writingSeconds - elapsed);
  return { phase: readingLeft > 0 ? "reading" : "writing", readingLeft, writingLeft: readingLeft > 0 ? t.writingSeconds : writingLeft, over: writingLeft <= 0 };
}

/** The words every timed screen uses (the standard's own wording). */
export const CLOCK_COPY = {
  timeUp: "Time is up for this section",
  away: "Time ran out for this section while you were away",
  submitWhatIHad: "Submit what I had",
  startAgain: "Start this section again",
} as const;

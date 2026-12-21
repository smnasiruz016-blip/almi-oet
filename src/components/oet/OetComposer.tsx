"use client";

// In-progress composer for every OET task type, dispatched by task family:
//   Listening Part A/B/C → ListeningComposer (play-once audio + questions)
//   Reading Part A/B/C    → ReadingComposer (texts/passages + questions + timer)
//   Writing clinical letter → WritingComposer (case notes + letter; AI grade Phase 2)
//   Speaking role-play      → SpeakingComposer (card + transcript; audio Phase 3)
//
// The server passes a SANITIZED payload (answer keys + audio scripts stripped).
// Objective answers post as { answers: { [questionId]: value } }.

import { useCallback, useEffect, useRef, useState } from "react";
import { words as countWords } from "@/lib/oet/words";
import { useRouter } from "next/navigation";
import type { OetTaskType } from "@prisma/client";
import { LETTER_TYPE_LABEL, type LetterType } from "@/lib/oet/types";
import { PatientVoice } from "@/components/oet/PatientVoice";
import type { PatientCue } from "@/lib/oet/patient-cue";
import { TIMING } from "@/lib/oet/exam-shape";
import { CLOCK_COPY, secondsRemaining, writingClock, type AfterTime } from "@/lib/oet/deadline";
import { MIN_LETTER_WORDS } from "@/lib/oet/substance";
import { usePublishTimer } from "@/components/oet/ExamChrome";

const SUBMIT_BTN =
  "inline-flex min-h-[44px] items-center justify-center rounded-full bg-almi-coral px-6 py-3 text-sm font-semibold text-almi-ink hover:bg-almi-coral-deep disabled:opacity-60";
const FIELD =
  "w-full rounded-lg border border-almi-bg-peach bg-almi-bg px-3 py-2 text-sm text-almi-ink";

function useSubmit(attemptId: string) {
  const router = useRouter();
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const startedAt = useState(() => Date.now())[0];

  async function submit(response: unknown, afterTime?: AfterTime): Promise<boolean> {
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch("/api/oet/submit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          attemptId,
          response,
          timeSpentSeconds: Math.round((Date.now() - startedAt) / 1000),
          ...(afterTime ? { afterTime } : {}),
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setError(data.error ?? "Something went wrong. Try again.");
        setSubmitting(false);
        return false;
      }
      clearDraft(attemptId);
      router.refresh();
      return true;
    } catch {
      setError("Network error. Try again.");
      setSubmitting(false);
      return false;
    }
  }
  return { submit, submitting, error, clearError: () => setError(null) };
}

// ---- RR-460 · drafts and the away choice ------------------------------------
//
// A timed section's answers are kept in this browser while the learner works (localStorage, keyed by attempt), so the
// "Submit what I had" choice has something to submit after a reload, and the Writing clock is kept the same way.
const draftKey = (attemptId: string) => `oet-draft:${attemptId}`;
const clockKey = (attemptId: string) => `oet-clock:${attemptId}`;
function readDraft<T>(attemptId: string): T | null {
  try {
    const raw = typeof window === "undefined" ? null : window.localStorage.getItem(draftKey(attemptId));
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}
function writeDraft(attemptId: string, value: unknown): void {
  try {
    window.localStorage.setItem(draftKey(attemptId), JSON.stringify(value));
  } catch {
    /* storage full or blocked: the section still works, only the draft is not kept */
  }
}
function clearDraft(attemptId: string): void {
  try {
    window.localStorage.removeItem(draftKey(attemptId));
    window.localStorage.removeItem(clockKey(attemptId));
  } catch {
    /* nothing to clear */
  }
}

/** Shown when the section's time ran out while the learner was away (reload or a new visit). Never submits by itself:
 *  the learner chooses. */
function AwayChoice({
  onSubmitWhatIHad,
  onStartAgain,
  busy,
}: {
  onSubmitWhatIHad: () => void;
  onStartAgain: () => void;
  busy: boolean;
}) {
  return (
    <div data-testid="clock-away" role="alert" className="space-y-3 rounded-xl border border-almi-coral/40 bg-almi-coral/10 px-4 py-4">
      <p className="text-sm font-semibold text-almi-ink">{CLOCK_COPY.away}.</p>
      <div className="flex flex-wrap gap-3">
        <button type="button" data-testid="clock-submit-what-i-had" onClick={onSubmitWhatIHad} disabled={busy} className={SUBMIT_BTN}>
          {CLOCK_COPY.submitWhatIHad}
        </button>
        <button
          type="button"
          data-testid="clock-start-again"
          onClick={onStartAgain}
          disabled={busy}
          className="inline-flex min-h-[44px] items-center justify-center rounded-full border border-almi-ink/20 px-6 py-3 text-sm font-semibold text-almi-ink hover:border-almi-coral disabled:opacity-60"
        >
          {CLOCK_COPY.startAgain}
        </button>
      </div>
    </div>
  );
}

// ---- Timing ----------------------------------------------------------------
//
// 🔴 THESE COUNTDOWNS ARE THE POINT OF THIS FILE'S 2026-08-31 CHANGE.
//
// Measured on 2026-08-31, before any of this existed:
//   - `timeLimitSeconds` was stored on every seed item and read NOWHERE in src/.
//   - Reading's only timer was `ElapsedTimer`, which counted UP from 00:00 and
//     was therefore not a limit at all.
//   - `prepSeconds` was stored on all 507 items, validated by a schema and
//     guarded by gate G6 — and never destructured by SpeakingComposer. Of the
//     five payload fields the Speaking composer read, prepSeconds was not one.
//   - Only `speakSeconds` reached a learner.
//
// A stored number the product never reads is not a feature. G6 was green for
// weeks over a value nothing rendered, which is why scripts/gates/timing.tsx
// asserts what the RENDERED MARKUP contains rather than what the payload holds.
//
// Every duration below comes from TIMING in src/lib/oet/exam-shape.ts, where each
// number sits beside the OET sentence and URL it was read from. None is written
// as a literal here.
function mmss(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
}

/** Counts DOWN from `totalSeconds`, and stops at zero. Paused when !running. */
/**
 * 🔴 A COUNTDOWN THAT SURVIVES F5.
 *
 * useCountdown below starts at `totalSeconds` every time the component mounts,
 * which is why a reload used to hand the candidate a fresh fifteen minutes. This
 * one recomputes from `OetAttempt.deadlineAt`, stamped by the server when the
 * attempt was created, so a reload shows LESS time rather than more.
 *
 * `deadlineAt` is null for every attempt made before the column existed and for
 * every task type whose screen shows no overall clock — in that case this falls
 * back to `fallbackSeconds`, i.e. exactly the old behaviour, rather than
 * inventing a deadline nobody was shown.
 */
function useDeadlineCountdown(deadlineAt: string | null | undefined, fallbackSeconds: number): number {
  const fromServer = secondsRemaining(deadlineAt);
  const [left, setLeft] = useState(fromServer ?? fallbackSeconds);
  useEffect(() => {
    setLeft(secondsRemaining(deadlineAt) ?? fallbackSeconds);
    const t = setInterval(() => {
      const next = secondsRemaining(deadlineAt);
      setLeft((prev) => (next === null ? Math.max(0, prev - 1) : next));
    }, 1000);
    return () => clearInterval(t);
  }, [deadlineAt, fallbackSeconds]);
  return left;
}

function useCountdown(totalSeconds: number, running = true): number {
  const [left, setLeft] = useState(totalSeconds);
  useEffect(() => setLeft(totalSeconds), [totalSeconds]);
  useEffect(() => {
    if (!running) return;
    const t = setInterval(() => setLeft((s) => (s <= 0 ? 0 : s - 1)), 1000);
    return () => clearInterval(t);
  }, [running, totalSeconds]);
  return left;
}

/**
 * ONE CLOCK PER SECTION, DISPLAYED WHEREVER THE FRAME WANTS IT.
 *
 * The composer owns the countdown because the composer knows the phase — Writing
 * runs five minutes of reading time and then forty of writing, and a frame that
 * recomputed that would be a second implementation free to disagree with this
 * one. So the value is PUBLISHED upward and ExamChrome renders it in the fixed
 * top bar, labelled by what it counts.
 *
 * With no frame mounted, `usePublishTimer` returns false and this draws itself
 * inline exactly as before. The timing gates gate the composer, and they must
 * keep passing whether or not the frame is around it.
 */
function Countdown({ secondsLeft, label }: { secondsLeft: number; label: string }) {
  const takenByChrome = usePublishTimer({ label, secondsLeft });
  const out = secondsLeft <= 0;
  if (takenByChrome) return null;
  const low = !out && secondsLeft <= 60;
  return (
    <span
      role="timer"
      aria-live="off"
      className={`rounded-full px-3 py-1 text-xs font-semibold ${
        out
          ? "bg-almi-coral text-almi-ink"
          : low
            ? "bg-almi-coral/15 text-almi-coral-deep"
            : "bg-almi-bg-peach text-almi-text-muted"
      }`}
    >
      {out ? `⏱ Time is up — ${label}` : `⏱ ${mmss(secondsLeft)} ${label}`}
    </span>
  );
}

// RR-460 · THE MOCK COUNTDOWN STANDARD. At zero, while the learner is on the page, the section ends by itself: the
// inputs lock, this notice shows, and the answers already given are submitted ("auto") so the mock moves on. Before
// RR-460 the inputs locked and the note said "submit to see how you did" — and the server then refused that submit
// (PAST_DEADLINE), a dead end. A section that ran out while the learner was AWAY is never submitted for them: they get
// the explicit choice in AwayChoice.
const TIME_UP_NOTE = `${CLOCK_COPY.timeUp}. Your answers so far are being submitted.`;

// RR-465 · WRITING AT ZERO, ON THE PAGE, UNDER THE REAL-WORDS MINIMUM. Before, the screen sent the letter anyway, the
// server refused it (substance.ts), and the page then said "being submitted" AND "while you were away" at once — both
// untrue. Now nothing is sent below the minimum, the screen says so, and offers "Try again" (a fresh clock).
// A letter at or above the minimum is still submitted at zero; if that submit fails, the screen says it was not
// submitted and offers both choices. "While you were away" belongs ONLY to a deadline that passed while the page was
// closed (decided on load).
const TIME_UP_UNDER_FLOOR =
  `Time is up: at least ${MIN_LETTER_WORDS} words are needed for feedback, so nothing was submitted.`;
const TIME_UP_NOT_SENT = `${CLOCK_COPY.timeUp}. Your letter was not submitted.`;
const TRY_AGAIN = "Try again";
// RR-467 · READING AT ZERO, ON THE PAGE, WHEN THE SCREEN'S OWN SUBMIT FAILS. Before, the page kept saying "being
// submitted" with the error under it. "Being submitted" is shown only while that submit is in flight.
const TIME_UP_ANSWERS_NOT_SENT = `${CLOCK_COPY.timeUp}. Your answers were not submitted.`;

/** Shown when the Writing clock reached zero while the learner was ON the page and nothing was (or could be)
 *  submitted. Never uses the away wording. */
function TimeUpChoice({
  message,
  onTryAgain,
  onSubmitWhatIHad,
  busy,
}: {
  message: string;
  onTryAgain: () => void;
  onSubmitWhatIHad?: () => void;
  busy: boolean;
}) {
  return (
    <div data-testid="clock-time-up" role="alert" className="space-y-3 rounded-xl border border-almi-coral/40 bg-almi-coral/10 px-4 py-4">
      <p className="text-sm font-semibold text-almi-ink">{message}</p>
      <div className="flex flex-wrap gap-3">
        <button type="button" data-testid="clock-try-again" onClick={onTryAgain} disabled={busy} className={SUBMIT_BTN}>
          {TRY_AGAIN}
        </button>
        {onSubmitWhatIHad && (
          <button
            type="button"
            data-testid="clock-submit-what-i-had"
            onClick={onSubmitWhatIHad}
            disabled={busy}
            className="inline-flex min-h-[44px] items-center justify-center rounded-full border border-almi-ink/20 px-6 py-3 text-sm font-semibold text-almi-ink hover:border-almi-coral disabled:opacity-60"
          >
            {CLOCK_COPY.submitWhatIHad}
          </button>
        )}
      </div>
    </div>
  );
}

// ---- Shared question types (sanitized — no answer keys) ----
type Option = { id: string; text: string };
type Question = { id: string; stem?: string; label?: string; options?: Option[] };

function QuestionField({
  q,
  value,
  onChange,
  disabled = false,
}: {
  q: Question;
  value: string;
  onChange: (v: string) => void;
  disabled?: boolean;
}) {
  return (
    <div className="rounded-xl border border-almi-bg-peach bg-almi-paper px-4 py-3">
      <p className="text-sm font-medium text-almi-ink">{q.stem ?? q.label ?? q.id}</p>
      {q.options && q.options.length > 0 ? (
        <div className="mt-2 space-y-1.5">
          {q.options.map((o, i) => (
            <label key={o.id} className="flex items-start gap-2 text-sm text-almi-text">
              <input
                type="radio"
                name={q.id}
                value={o.id}
                checked={value === o.id}
                onChange={() => onChange(o.id)}
                disabled={disabled}
                className="mt-1"
              />
              {/* RR-495: the instruction says "choose the answer (A, B or C)", so the options carry those letters, by
                  position. Ids stay what the key and the explanations use; the review shows option text, never a letter. */}
              <span className="font-semibold text-almi-ink">{String.fromCharCode(65 + i)}</span>
              <span>{o.text}</span>
            </label>
          ))}
        </div>
      ) : (
        <input
          type="text"
          // The radio branch above has always carried name={q.id}; this one did
          // not, so a free-text answer could not be addressed by its question id
          // from outside React — the browser walk could reach a matching
          // question and not a gap. There is no <form> here, so a name changes
          // nothing a learner can see; it makes the field identifiable.
          name={q.id}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          disabled={disabled}
          className={`mt-2 ${FIELD}`}
          placeholder="Type your answer"
        />
      )}
    </div>
  );
}

// ---- Listening: play-once audio + questions ----
/**
 * Listening audio.
 *
 * THE ELEMENT STREAMS THE ROUTE. It used to fetch() the route, build a Blob, make
 * an object URL and play that. The blob round-trip bought nothing — the route is
 * cookie-authenticated and a same-origin <audio src> carries the same cookie, so
 * the paywall and the ownership check are unchanged — and it put a whole transfer
 * and decode step between the bytes and the speaker that nothing could observe.
 *
 * 🔴 THE STATE IS DERIVED FROM ELEMENT EVENTS, NEVER FROM `await play()`.
 *
 * The previous version did this:
 *
 *     audio.onended = () => setState("done");
 *     await audio.play();
 *     setState("playing");
 *
 * If the audio ended BEFORE `play()` resolved, "done" was written and then
 * immediately overwritten by "playing" — and the badge sat on "Playing…"
 * forever. If it ended after, the badge read "Played". SAME DEFECT, TWO
 * SYMPTOMS, decided by a race. Both were reported from production on the same
 * item within a day of each other, which is why the observed symptom changed
 * without anything being deployed. `setState` after an await is not a state
 * machine; the element's own events are.
 *
 * 🔴 SILENCE MUST NOT CONSUME THE PLAY. OET's rule is that a recording is heard
 * once, and the button disables to honour it. But a learner who heard nothing has
 * lost the item with no way back, so "played" now requires EVIDENCE of playback:
 * the element must report progress past PROGRESS_SECONDS. An element that ends
 * without ever advancing is a failed play, the button stays live, and it says so.
 *
 * ── 🔴 GAP-047 · THE PLAYER USED TO CONTRADICT ITS OWN SENTENCE ────────────
 *
 * This printed "Plays once, like the real test." and rendered a full native
 * <audio controls> directly beneath it — pause, a SEEK BAR, and Chrome's ⋮ menu
 * with Download and playback speed. In a MOCK a candidate could scrub back and
 * replay any part as often as they liked, and take the mp3. OET Listening is
 * one-pass and that constraint IS the skill, so the score of anyone who rewound
 * meant nothing and they had no way to know. Found by the owner, with his eyes,
 * inside a real mock on the live product. No gate reads a rendered control
 * against a rendered sentence, so none of them could have seen it.
 *
 * `onePass` decides, and it comes from listeningAudioPolicy(session) — never
 * from a mode threaded down here. MOCK: one Play button, no seek, no pause, no
 * download. PRACTICE: exactly what it always was, because replaying a section is
 * how a section is learned.
 *
 * ⚠️ SEEKING IS PREVENTED IN BEHAVIOUR, NOT BY HIDING A CONTROL. A hidden seek
 * bar is still reachable by keyboard, by the media keys and by script, so the
 * element itself refuses to move: `seeking` snaps the clock back to the furthest
 * point actually reached, and a pause that is not the end resumes. Not rendering
 * the controls is the second layer, not the first.
 */
const PROGRESS_SECONDS = 1;

/** How far the clock may drift from the furthest point reached before it counts
 *  as a seek. Wide enough that ordinary timeupdate jitter is not fought, narrow
 *  enough that no useful amount of audio can be re-heard. */
const SEEK_TOLERANCE_SECONDS = 0.75;

function ListeningAudio({ attemptId, onePass, played = false }: { attemptId: string; onePass: boolean; played?: boolean }) {
  // RR-345 (D1): a one-pass recording the server has already handed out reads as played after a reload — no second Play
  const [state, setState] = useState<"idle" | "loading" | "playing" | "done" | "error">(onePass && played ? "done" : "idle");
  const [message, setMessage] = useState<string | null>(null);
  const [src, setSrc] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const progressedRef = useRef(false);
  // The furthest point playback has actually reached. In one-pass mode the clock
  // is snapped back to this on any seek, so rewinding returns nothing.
  const furthestRef = useRef(0);

  // Ask the route why it refused, so a paywall reads as a paywall rather than as
  // "audio could not be played". The element only tells us that it failed.
  async function explainFailure() {
    try {
      const res = await fetch(`/api/oet/audio/${attemptId}`);
      if (!res.ok) {
        const data = (await res.json().catch(() => null)) as { error?: string } | null;
        setMessage(data?.error ?? `Audio unavailable (HTTP ${res.status}).`);
        return;
      }
      setMessage("The audio downloaded but could not be played. Press Retry.");
    } catch {
      setMessage("Network error while loading the audio. Press Retry.");
    }
  }

  async function play() {
    setMessage(null);
    progressedRef.current = false;
    furthestRef.current = 0;
    setState("loading");
    // Setting src starts the load; preload="none" means nothing is fetched until
    // this point, so the audio is never pulled before the learner asks for it.
    const url = `/api/oet/audio/${attemptId}?t=${Date.now()}`;
    setSrc(url);
    const el = audioRef.current;
    if (!el) return;
    el.src = url;
    try {
      await el.play();
    } catch {
      setState("error");
      void explainFailure();
    }
  }

  return (
    <div data-testid="listening-audio" className="rounded-xl border border-almi-teal/30 bg-almi-teal/5 px-4 py-4">
      <div className="flex items-center gap-3">
        <span aria-hidden className="text-xl">🎧</span>
        <div className="flex-1">
          <p className="text-sm font-semibold text-almi-ink">Audio</p>
          {/* 🔴 THE SENTENCE MUST MATCH THE CONTROL UNDERNEATH IT. In practice the
              seek bar works, so "Plays once, like the real test." was false there —
              reported on #107 rather than rewritten, and ruled on 9 September: the
              CONTROLS stay exactly as they are, the sentence changes. */}
          <p data-testid="listening-audio-note" className="text-xs text-almi-text-muted">
            {onePass
              ? "Plays once, like the real test. Read the questions first."
              : "Replay as often as you like. In the mock and the real test it plays once."}
          </p>
        </div>
        <button
          type="button"
          data-testid="listening-play"
          data-state={state}
          onClick={play}
          disabled={state === "loading" || state === "playing" || state === "done"}
          className="inline-flex min-h-[40px] items-center justify-center rounded-full bg-almi-teal px-4 py-2 text-sm font-semibold text-white hover:opacity-90 disabled:opacity-60"
        >
          {state === "idle" && "Play audio"}
          {state === "loading" && "Loading…"}
          {state === "playing" && "Playing…"}
          {state === "done" && "Played"}
          {state === "error" && "Retry"}
        </button>
      </div>

      <audio
        ref={audioRef}
        data-testid="listening-audio-el"
        data-one-pass={onePass ? "true" : "false"}
        preload="none"
        // 🔴 NO NATIVE CONTROLS IN ONE-PASS MODE. There is no seek bar to hide,
        // no ⋮ menu to police and no Download item, because the control strip is
        // never rendered. The behavioural guards below are what actually enforce
        // it; this only removes the obvious door.
        controls={!onePass && (state === "playing" || state === "done")}
        // Belt and braces for any surface that shows controls anyway — a browser
        // extension, a cast target, a future default. Harmless where there are none.
        controlsList={onePass ? "nodownload noplaybackrate noremoteplayback" : undefined}
        // The context menu is the other route to "Save audio as", and it is not
        // part of the controls strip, so removing the strip does not remove it.
        onContextMenu={onePass ? (e) => e.preventDefault() : undefined}
        className={
          !onePass && (state === "playing" || state === "done") ? "mt-3 w-full" : "hidden"
        }
        // 🔴 THE SEEK REFUSAL. Not CSS: this runs whoever asked, including the
        // keyboard, the media keys and any script. The clock is put back to the
        // furthest point actually reached, so a rewind returns nothing to hear.
        onSeeking={(e) => {
          if (!onePass) return;
          const el = e.currentTarget;
          if (Math.abs(el.currentTime - furthestRef.current) > SEEK_TOLERANCE_SECONDS) {
            el.currentTime = furthestRef.current;
          }
        }}
        // A pause is a rewind with extra steps: it buys thinking time the real
        // test does not give. `ended` also fires a pause, and that one is final.
        onPause={(e) => {
          if (!onePass) return;
          const el = e.currentTarget;
          if (el.ended) return;
          void el.play().catch(() => undefined);
        }}
        // Terminal states are FINAL. `playing` can arrive after `ended` — that
        // ordering is exactly what buried the old state machine — so a late one
        // must not resurrect a finished play.
        onPlaying={() => setState((s) => (s === "done" || s === "error" ? s : "playing"))}
        onTimeUpdate={(e) => {
          const t = e.currentTarget.currentTime;
          if (t > PROGRESS_SECONDS) progressedRef.current = true;
          if (t > furthestRef.current) furthestRef.current = t;
        }}
        onEnded={() => {
          if (progressedRef.current) {
            setState("done");
            return;
          }
          // It "ended" without ever playing anything. That is the silent-play
          // failure: do NOT spend the one play on it.
          setState("error");
          setMessage(
            "That played back silently — no audio actually ran, so it hasn't been counted. Press Retry.",
          );
        }}
        onError={() => {
          setState("error");
          void explainFailure();
        }}
      >
        {src ? <source src={src} type="audio/mpeg" /> : null}
      </audio>

      {/* A disabled button with no explanation is GAP-042 again. In one-pass mode
          there is no player left on screen to look at either, so the finished state
          says in words what happened and why. */}
      {onePass && state === "done" && (
        <p data-testid="listening-spent" className="mt-2 text-xs text-almi-text-muted">
          This recording has been played. Like the real test, it is heard once — you can
          still answer the questions below.
        </p>
      )}

      {state === "error" && (
        <p className="mt-2 text-xs font-medium text-almi-coral-deep">
          {message ?? "Audio could not be played. Press Retry."}
        </p>
      )}
    </div>
  );
}

function ListeningComposer({
  attemptId,
  prompt,
  payload,
  onePass,
  played,
}: {
  attemptId: string;
  prompt: string;
  payload: unknown;
  onePass: boolean;
  played?: boolean;
}) {
  const { submit, submitting, error } = useSubmit(attemptId);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const p = (payload ?? {}) as { questions?: Question[]; gaps?: Question[] };
  const questions: Question[] = p.questions ?? p.gaps ?? [];

  return (
    <div className="space-y-5">
      <p className="text-sm text-almi-text">{prompt}</p>
      <ListeningAudio attemptId={attemptId} onePass={onePass} played={played} />
      <div data-testid="listening-questions" className="space-y-3">
        {questions.map((q) => (
          <QuestionField
            key={q.id}
            q={q}
            value={answers[q.id] ?? ""}
            onChange={(v) => setAnswers((a) => ({ ...a, [q.id]: v }))}
          />
        ))}
      </div>
      {error && <p className="text-sm font-medium text-almi-coral-deep">{error}</p>}
      <button type="button" data-testid="submit-answers" onClick={() => submit({ answers })} disabled={submitting} className={SUBMIT_BTN}>
        {submitting ? "Checking…" : "Submit answers"}
      </button>
    </div>
  );
}

/**
 * READING TEXTS THE CANDIDATE CAN HIGHLIGHT.
 *
 * OET tells candidates to practise highlighting, and we had nothing — a
 * candidate who practises here and then meets a highlightable text on the day is
 * learning the tool during the exam.
 *
 * Selection-based, not click-per-word: that is how highlighting works everywhere
 * else, and a candidate should not have to learn OUR interaction. Select text and
 * press Highlight; press Clear to drop them all.
 *
 * 🔴 THE MARKS ARE LOCAL AND DISPOSABLE. They are never submitted, never scored
 * and never stored — they are a reading aid, and a highlight posted to the server
 * would be answer-shaped data we have no use for. They are lost on reload, which
 * matches the exam and is one fewer thing to explain.
 */
function HighlightableTexts({ texts }: { texts: ReadingText[] }) {
  // Offsets into each text body, kept sorted and non-overlapping.
  const [marks, setMarks] = useState<Record<string, [number, number][]>>({});
  const hostRef = useRef<HTMLDivElement | null>(null);

  function addFromSelection() {
    const sel = typeof window !== "undefined" ? window.getSelection() : null;
    if (!sel || sel.isCollapsed || sel.rangeCount === 0) return;
    const range = sel.getRangeAt(0);
    // Only accept a selection that sits inside ONE text body, so a drag across
    // two passages cannot produce offsets that belong to neither.
    const host = (range.commonAncestorContainer as HTMLElement)?.parentElement?.closest?.(
      "[data-reading-body]",
    ) as HTMLElement | null;
    if (!host || !hostRef.current?.contains(host)) return;
    const id = host.getAttribute("data-reading-body");
    if (!id) return;

    const pre = document.createRange();
    pre.selectNodeContents(host);
    pre.setEnd(range.startContainer, range.startOffset);
    const start = pre.toString().length;
    const end = start + range.toString().length;
    if (end <= start) return;

    setMarks((m) => {
      const next = [...(m[id] ?? []), [start, end] as [number, number]].sort((a, b) => a[0] - b[0]);
      // Merge overlaps, so highlighting the same phrase twice does not nest.
      const merged: [number, number][] = [];
      for (const r of next) {
        const last = merged[merged.length - 1];
        if (last && r[0] <= last[1]) last[1] = Math.max(last[1], r[1]);
        else merged.push([...r] as [number, number]);
      }
      return { ...m, [id]: merged };
    });
    sel.removeAllRanges();
  }

  function render(id: string, body: string) {
    const ranges = marks[id] ?? [];
    if (ranges.length === 0) return body;
    const out: React.ReactNode[] = [];
    let cursor = 0;
    ranges.forEach(([a, b], i) => {
      if (a > cursor) out.push(body.slice(cursor, a));
      out.push(
        <mark key={i} data-testid="reading-highlight" className="rounded bg-almi-accent/40 px-0.5">
          {body.slice(a, b)}
        </mark>,
      );
      cursor = b;
    });
    if (cursor < body.length) out.push(body.slice(cursor));
    return out;
  }

  const total = Object.values(marks).reduce((n, r) => n + r.length, 0);

  return (
    <div className="space-y-3" data-testid="reading-texts">
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          data-testid="highlight-add"
          onClick={addFromSelection}
          className="inline-flex min-h-[36px] items-center rounded-full border border-almi-ink/15 bg-almi-paper px-4 py-1.5 text-xs font-semibold text-almi-ink hover:border-almi-coral"
        >
          Highlight selection
        </button>
        <button
          type="button"
          data-testid="highlight-clear"
          onClick={() => setMarks({})}
          disabled={total === 0}
          className="inline-flex min-h-[36px] items-center rounded-full border border-almi-bg-peach px-4 py-1.5 text-xs font-semibold text-almi-text-muted hover:border-almi-coral disabled:opacity-50"
        >
          Clear {total > 0 ? `(${total})` : ""}
        </button>
        <span className="text-xs text-almi-text-muted">
          Select any part of a text, then Highlight. Marks are yours only — never submitted or
          scored.
        </span>
      </div>

      <div ref={hostRef} className="space-y-3">
        {texts.map((t) => (
          <div key={t.id} className="rounded-xl border border-almi-bg-peach bg-almi-paper px-4 py-3">
            {t.heading && (
              <p className="text-xs font-bold uppercase tracking-wider text-almi-accent-deep">
                {t.id}. {t.heading}
              </p>
            )}
            <p
              data-reading-body={t.id}
              className="mt-1 whitespace-pre-wrap text-sm text-almi-text selection:bg-almi-accent/40"
            >
              {render(t.id, t.body)}
            </p>
          </div>
        ))}
      </div>
    </div>
  );
}

// ---- Reading: texts/passages + questions + a COUNTDOWN ----
//
// This replaces `ElapsedTimer`, which counted UP from 00:00. A stopwatch tells a
// learner how long they took; it never tells them they have run out, which is
// the only thing Reading Part A's timing actually is:
//
//   "Part A is strictly timed and you must complete all 20 question items
//    within 15 minutes."
//   — https://oet.com/en-us/post/reading-part-a-the-complete-guide
//
//   "You have 45 minutes in total to complete Reading Parts B and C."
//   — https://oet.com/en-us/post/reading-part-b-the-complete-guide
//
// ⚠️ SCOPE, STATED RATHER THAN HIDDEN. OET's 45 minutes covers Parts B and C
// TOGETHER — six Part B extracts plus two Part C texts, in one sitting. This
// composer serves ONE item at a time, so it gives each B or C item the whole 45
// minutes. That is more generous than the exam, not less, and it is the honest
// shape available until sessions carry a sub-test-wide clock. Part A's 15 minutes
// is exact, because one Part A item IS the whole of Part A.
type ReadingText = { id: string; heading?: string; body: string };

function ReadingComposer({
  attemptId,
  taskType,
  prompt,
  payload,
  deadlineAt,
}: {
  attemptId: string;
  taskType: OetTaskType;
  prompt: string;
  payload: unknown;
  /** The server's clock for this attempt, ISO, or null. */
  deadlineAt?: string | null;
}) {
  const { submit, submitting, error } = useSubmit(attemptId);
  const router = useRouter();
  const [answers, setAnswersState] = useState<Record<string, string>>({});
  // RR-460: the answers are kept in this browser as they are given, for "Submit what I had" after a reload.
  const setAnswers = (fn: (a: Record<string, string>) => Record<string, string>) =>
    setAnswersState((a) => {
      const next = fn(a);
      writeDraft(attemptId, next);
      return next;
    });
  useEffect(() => {
    const saved = readDraft<Record<string, string>>(attemptId);
    if (saved) setAnswersState(saved);
  }, [attemptId]);
  const p = (payload ?? {}) as {
    texts?: ReadingText[];
    passages?: ReadingText[];
    questions?: Question[];
  };
  const texts = p.texts ?? p.passages ?? [];
  const questions: Question[] = p.questions ?? [];

  const limitSeconds =
    taskType === "READING_PART_A" ? TIMING.readingPartASeconds : TIMING.readingPartsBandCSeconds;
  // The server's deadline decides; limitSeconds is only the fallback for an
  // attempt created before OetAttempt.deadlineAt existed.
  const secondsLeft = useDeadlineCountdown(deadlineAt, limitSeconds);
  const expired = secondsLeft <= 0;
  // RR-460: AWAY = the server clock had already run out when this page opened; PRESENT = it reached zero while open.
  // Decided once, when the page opens (in the browser at hydration), so the submit-at-zero below can never fire for a
  // section that had already run out before the learner arrived.
  const [away, setAway] = useState(() => Boolean(deadlineAt) && secondsRemaining(deadlineAt) === 0);
  const [restarting, setRestarting] = useState(false);
  const autoSent = useRef(false);
  useEffect(() => {
    if (!expired || away || autoSent.current) return;
    autoSent.current = true;
    void submit({ answers: readDraft<Record<string, string>>(attemptId) ?? answers }, "auto");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [expired, away]);
  async function startAgain() {
    setRestarting(true);
    const res = await fetch("/api/oet/restart-clock", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ attemptId }),
    }).catch(() => null);
    if (res?.ok) {
      clearDraft(attemptId);
      setAnswersState({});
      router.refresh(); // the fresh deadline arrives as a prop; the effect below then leaves the away state
    }
    setRestarting(false);
  }
  useEffect(() => {
    if (deadlineAt && (secondsRemaining(deadlineAt) ?? 0) > 0) {
      setAway(false);
      autoSent.current = false;
    }
  }, [deadlineAt]);

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm text-almi-text">{prompt}</p>
        <Countdown
          secondsLeft={secondsLeft}
          label={taskType === "READING_PART_A" ? "left (Part A)" : "left (Parts B & C)"}
        />
      </div>
      {expired && away && (
        <AwayChoice
          busy={submitting || restarting}
          onSubmitWhatIHad={() => void submit({ answers }, "chosen")}
          onStartAgain={() => void startAgain()}
        />
      )}
      {expired && !away && !error && (
        <p className="rounded-xl border border-almi-coral/40 bg-almi-coral/10 px-4 py-3 text-sm font-semibold text-almi-ink">
          {TIME_UP_NOTE}
        </p>
      )}
      {/* RR-467: the screen's own submit at zero failed → say so, and "Try again" sends the same answers again (the
          learner's explicit choice, accepted past the deadline). Never "being submitted", never the away wording. */}
      {expired && !away && error && (
        <TimeUpChoice
          busy={submitting}
          message={TIME_UP_ANSWERS_NOT_SENT}
          onTryAgain={() => void submit({ answers: readDraft<Record<string, string>>(attemptId) ?? answers }, "chosen")}
        />
      )}

      <HighlightableTexts texts={texts} />

      <div data-testid="listening-questions" className="space-y-3">
        {questions.map((q) => (
          <QuestionField
            key={q.id}
            q={q}
            value={answers[q.id] ?? ""}
            onChange={(v) => setAnswers((a) => ({ ...a, [q.id]: v }))}
            disabled={expired}
          />
        ))}
      </div>
      {error && <p className="text-sm font-medium text-almi-coral-deep">{error}</p>}
      <button type="button" data-testid="submit-answers" onClick={() => submit({ answers })} disabled={submitting || expired} className={SUBMIT_BTN}>
        {submitting ? "Checking…" : "Submit answers"}
      </button>
    </div>
  );
}

// ---- Writing (Phase 2 grades it) ----
// OET Writing is TWO timed phases, not one 45-minute block:
//
//   "The five minutes of reading time at the start of the Writing sub-test…"
//   "…the remaining 40 minutes to write a response of the required length and
//    check over what you have written."
//   — https://oet.com/ready/writing
//
// 5 + 40 = 45, which is why two OET pages appeared to disagree about 45 vs 40.
// Both were right. Case notes are readable throughout; only the composer is
// held shut during the reading phase, which is what the reading time IS.
const WRITING_T = { readingSeconds: TIMING.writingReadingSeconds, writingSeconds: TIMING.writingWritingSeconds };

function WritingComposer({ attemptId, prompt, payload }: { attemptId: string; prompt: string; payload: unknown }) {
  const { submit, submitting, error, clearError } = useSubmit(attemptId);
  const [text, setTextState] = useState("");
  // RR-460: the letter is kept in this browser as it is written, for "Submit what I had" after a reload.
  const setText = (v: string) => {
    setTextState(v);
    writeDraft(attemptId, v);
  };
  const p = payload as { caseNotes?: string; recipient?: string; taskInstruction?: string; letterType?: LetterType; wordMin?: number; wordMax?: number };
  const letterLabel = p.letterType ? LETTER_TYPE_LABEL[p.letterType] : undefined;
  // 🔴 THE NUMBER THE LEARNER WATCHES WHILE THEY WRITE. It must be the same
  // number the grader uses, or the counter on screen argues with the mark. It
  // used to split on whitespace and count a bare dash as a word.
  const words = countWords(text);

  // RR-460: ONE clock from the moment the task was first opened, kept in this browser (localStorage, keyed by attempt).
  // Before, both countdowns restarted on every mount, so a reload handed out a fresh 5 + 40 minutes.
  const [startedAtMs, setStartedAtMs] = useState<number | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [away, setAway] = useState(false);
  const autoSent = useRef(false);
  useEffect(() => {
    let start = Number(window.localStorage.getItem(clockKey(attemptId)) ?? "");
    if (!Number.isFinite(start) || start <= 0) {
      start = Date.now();
      try {
        window.localStorage.setItem(clockKey(attemptId), String(start));
      } catch {
        /* blocked storage: the clock still runs for this visit */
      }
    }
    const saved = readDraft<string>(attemptId);
    if (typeof saved === "string") setTextState(saved);
    if (writingClock(start, Date.now(), WRITING_T).over) setAway(true);
    setStartedAtMs(start);
    const t = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(t);
  }, [attemptId]);
  const clock = writingClock(startedAtMs ?? nowMs, nowMs, WRITING_T);
  const readingLeft = clock.readingLeft;
  const writingLeft = clock.writingLeft;
  const reading = clock.phase === "reading";
  const expired = startedAtMs !== null && clock.over;
  const tooShort = words < MIN_LETTER_WORDS;
  // RR-465: zero on the page below the real-words minimum → nothing is sent (the server would refuse it).
  const [shortAtZero, setShortAtZero] = useState(false);
  useEffect(() => {
    if (!expired || away || autoSent.current) return;
    autoSent.current = true;
    const letter = readDraft<string>(attemptId) ?? text;
    if (countWords(letter) < MIN_LETTER_WORDS) {
      setShortAtZero(true);
      return;
    }
    void submit({ text: letter }, "auto");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [expired, away]);
  function startAgain() {
    clearDraft(attemptId);
    const start = Date.now();
    try {
      window.localStorage.setItem(clockKey(attemptId), String(start));
    } catch {
      /* blocked storage */
    }
    setTextState("");
    setStartedAtMs(start);
    setNowMs(start);
    setAway(false);
    setShortAtZero(false);
    clearError();
    autoSent.current = false;
  }

  return (
    <div className="space-y-5">
      {letterLabel && (
        <p data-testid="letter-type" className="text-xs font-bold uppercase tracking-wider text-almi-accent-deep">
          {letterLabel}
        </p>
      )}
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm text-almi-text">{prompt}</p>
        {reading ? (
          <Countdown secondsLeft={readingLeft} label="reading time" />
        ) : (
          <Countdown secondsLeft={writingLeft} label="left to write" />
        )}
      </div>
      {reading && (
        <p className="rounded-xl border border-almi-teal/30 bg-almi-teal/5 px-4 py-3 text-sm text-almi-text">
          {/* 🔴 EVERY SPACE HERE IS AN EXPLICIT {" "}. Seen on a 430px screenshot
              on 4 September 2026, this paragraph rendered "Reading time.Read the
              case notes" and "the first 5minutes" — the source had both spaces
              and the bundler dropped them. It is the same class of defect this
              project has already paid for once: a space that is correct in the
              file and absent on the page. Source proof is not render proof, so
              the spaces are now values, not whitespace. */}
          <span className="font-semibold text-almi-ink">Reading time.</span>{" "}
          Read the case notes. You can&apos;t start writing yet — that matches the exam, where the
          first{" "}
          {Math.round(TIMING.writingReadingSeconds / 60)}{" "}
          minutes are for reading only. You&apos;ll then have{" "}
          {mmss(TIMING.writingWritingSeconds)} to write.
        </p>
      )}
      {expired && away && (
        <AwayChoice busy={submitting} onSubmitWhatIHad={() => void submit({ text }, "chosen")} onStartAgain={startAgain} />
      )}
      {expired && !away && !shortAtZero && !error && (
        <p className="rounded-xl border border-almi-coral/40 bg-almi-coral/10 px-4 py-3 text-sm font-semibold text-almi-ink">
          {TIME_UP_NOTE}
        </p>
      )}
      {expired && !away && shortAtZero && (
        <TimeUpChoice busy={submitting} message={TIME_UP_UNDER_FLOOR} onTryAgain={startAgain} />
      )}
      {expired && !away && !shortAtZero && error && (
        <TimeUpChoice
          busy={submitting}
          message={TIME_UP_NOT_SENT}
          onTryAgain={startAgain}
          onSubmitWhatIHad={() => void submit({ text }, "chosen")}
        />
      )}
      {p.caseNotes && (
        <div className="rounded-xl border border-almi-bg-peach bg-almi-paper p-4">
          <p className="text-xs font-bold uppercase tracking-wider text-almi-text-muted">Case notes</p>
          <pre data-testid="writing-case-notes" className="mt-1 whitespace-pre-wrap font-sans text-sm text-almi-text">{p.caseNotes}</pre>
          {p.recipient && <p className="mt-3 text-sm text-almi-text"><span className="font-semibold">Write to:</span> {p.recipient}</p>}
          {p.taskInstruction && <p className="mt-1 text-sm text-almi-text">{p.taskInstruction}</p>}
        </div>
      )}
      <textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        rows={12}
        disabled={reading || expired}
        className="w-full rounded-xl border border-almi-bg-peach bg-almi-bg px-4 py-3 text-sm disabled:cursor-not-allowed disabled:opacity-60"
        placeholder={reading ? "Writing opens when the reading time ends…" : "Write your letter here…"}
      />
      <p className="text-xs text-almi-text-muted">
        {words} words{p.wordMin ? ` · OET expects ${p.wordMin}–${p.wordMax ?? p.wordMin}` : ""}. You&apos;ll get honest feedback against the six OET writing criteria.
      </p>
      {!reading && tooShort && (
        <p data-testid="letter-min-words" className="text-xs text-almi-text-muted">
          Write at least {MIN_LETTER_WORDS} words (words with a letter or a number) before you submit.
        </p>
      )}
      {error && <p className="text-sm font-medium text-almi-coral-deep">{error}</p>}
      <button
        data-testid="submit-letter"
        type="button"
        onClick={() => submit({ text })}
        disabled={submitting || reading || expired || tooShort}
        className={SUBMIT_BTN}
      >
        {submitting ? "Submitting…" : "Submit letter"}
      </button>
    </div>
  );
}

/** Whole minutes read as "2 minutes"; anything else falls back to mm:ss so the
 *  sentence can never claim a duration the timer beside it is not counting. */
function humanPrep(totalSeconds: number): string {
  if (totalSeconds > 0 && totalSeconds % 60 === 0) {
    const m = totalSeconds / 60;
    return `${m} ${m === 1 ? "minute" : "minutes"}`;
  }
  return mmss(totalSeconds);
}

/** The sentence shown beside the skip button, in the owner's words. Built as ONE
 *  string rather than JSX fragments: React's server renderer inserts `<!-- -->`
 *  between adjacent text nodes, which would split the sentence in the rendered
 *  markup and make it unassertable by scripts/gates/timing.tsx. */
export function skipPreparationExplanation(prepSeconds: number): string {
  return (
    `You have got this skip option only in practice. In a full mock test — and in the real OET — you get ` +
    `${humanPrep(prepSeconds)} to prepare and there is no skip.`
  );
}

// ---- Speaking: record the role-play → Whisper transcript → AI grade ----
function SpeakingComposer({
  attemptId,
  prompt,
  payload,
  allowSkipPreparation,
  patientCues = [],
}: {
  attemptId: string;
  prompt: string;
  payload: unknown;
  allowSkipPreparation?: boolean;
  patientCues?: PatientCue[];
}) {
  const router = useRouter();
  // 🔴 `prepSeconds` IS READ HERE. It was not, until 2026-08-31.
  //
  // The destructured payload shape below used to be
  // { setting, candidateRole, patientRole, candidateCard, speakSeconds } — five
  // fields, and prepSeconds was not one of them. So the number was stored on all
  // 507 items, schema-validated, and guarded by gate G6 against OET's published
  // published preparation time, while the learner got no preparation phase at all: the
  // "Start recording" button was live the moment the card appeared.
  //
  // It is taken FROM THE PAYLOAD, per item, never written as a literal — which
  // is why the two sentences on this screen ("OET gives you 03:00 to prepare",
  // "you get 3 minutes to prepare and there is no skip") needed no edit on
  // 4 September 2026 when the number was corrected. They were never wrong copy;
  // they were correct copy printing a wrong number. The fallback is
  // TIMING.speakingPrepSecondsMin, which is now 180 on both ends — see
  // exam-shape.ts for OET's own "three minutes to prepare" and why it supersedes
  // the "2-3 minutes" range we had taken the bottom of.
  const p = payload as {
    setting?: string;
    candidateRole?: string;
    patientRole?: string;
    candidateCard?: string;
    prepSeconds?: number;
    speakSeconds?: number;
  };
  const cap = p.speakSeconds ?? TIMING.speakingSpeakSeconds;
  const prepTotal =
    typeof p.prepSeconds === "number" && Number.isFinite(p.prepSeconds) && p.prepSeconds >= 0
      ? p.prepSeconds
      : TIMING.speakingPrepSecondsMin;
  const startedAt = useState(() => Date.now())[0];

  const [phase, setPhase] = useState<"idle" | "recording" | "recorded" | "submitting">("idle");
  const [secs, setSecs] = useState(0);
  const [error, setError] = useState<string | null>(null);

  // The preparation phase runs before recording can start, exactly as the exam
  // does.
  //
  // ── SKIPPABLE IN PRACTICE, MANDATORY IN A MOCK ──────────────────────────────
  //
  // 🔴 `allowSkipPreparation` DEFAULTS TO NO SKIP, AND THE `=== true` IS LOAD-BEARING.
  // The prop is optional, so a caller that forgets it, passes undefined, or
  // passes a value that is merely truthy gets the EXAM-LIKE behaviour. Nothing
  // here can turn a mock into a practice run by omission — the only way to get a
  // skip button is to positively ask for one.
  //
  // The decision itself is not made here. It is derived from the session record
  // by speakingPrepPolicy() in src/lib/oet/prep-policy.ts, which every caller
  // shares, so the rule cannot be right on one screen and wrong on another.
  const allowSkip = allowSkipPreparation === true;
  const [skipped, setSkipped] = useState(false);
  const prepLeft = useCountdown(prepTotal, phase === "idle" && !skipped);
  const preparing = phase === "idle" && !skipped && prepLeft > 0;
  const [typed, setTyped] = useState("");
  const [showType, setShowType] = useState(false);

  const recorderRef = useRef<MediaRecorder | null>(null);
  // 🔴 RR-472: the recorder PAUSES while the patient speaks. Otherwise the phone's own speaker is recorded, transcribed as the
  // candidate's words, and marked. The clock keeps running: in the real test the five minutes cover both speakers.
  const patientSpeaks = useCallback((speaking: boolean) => {
    const rec = recorderRef.current;
    if (!rec) return;
    if (speaking && rec.state === "recording") rec.pause();
    if (!speaking && rec.state === "paused") rec.resume();
  }, []);
  const chunksRef = useRef<Blob[]>([]);
  const blobRef = useRef<Blob | null>(null);
  const durationRef = useRef(0);
  const tickRef = useRef<ReturnType<typeof setInterval> | null>(null);

  function stopTick() {
    if (tickRef.current) clearInterval(tickRef.current);
    tickRef.current = null;
  }

  async function startRecording() {
    setError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const rec = new MediaRecorder(stream);
      recorderRef.current = rec;
      chunksRef.current = [];
      rec.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };
      rec.onstop = () => {
        blobRef.current = new Blob(chunksRef.current, { type: "audio/webm" });
        stream.getTracks().forEach((t) => t.stop());
        stopTick();
        setPhase("recorded");
      };
      rec.start();
      setSecs(0);
      setPhase("recording");
      tickRef.current = setInterval(() => {
        setSecs((s) => {
          const next = s + 1;
          durationRef.current = next;
          if (next >= cap) stopRecording();
          return next;
        });
      }, 1000);
    } catch {
      setError("Microphone not available. You can type your transcript instead.");
      setShowType(true);
    }
  }

  function stopRecording() {
    if (recorderRef.current && recorderRef.current.state !== "inactive") {
      recorderRef.current.stop();
    }
  }

  async function submitAudio() {
    if (!blobRef.current) return;
    setPhase("submitting");
    setError(null);
    try {
      const form = new FormData();
      form.append("attemptId", attemptId);
      form.append("timeSpentSeconds", String(Math.round((Date.now() - startedAt) / 1000)));
      form.append("durationSeconds", String(durationRef.current));
      form.append("audio", blobRef.current, "speech.webm");
      const res = await fetch("/api/oet/submit", { method: "POST", body: form });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setError(data.error ?? "Could not submit. Try again.");
        setPhase("recorded");
        return;
      }
      router.refresh();
    } catch {
      setError("Network error. Try again.");
      setPhase("recorded");
    }
  }

  async function submitTyped() {
    setPhase("submitting");
    setError(null);
    try {
      const res = await fetch("/api/oet/submit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          attemptId,
          response: { transcript: typed },
          timeSpentSeconds: Math.round((Date.now() - startedAt) / 1000),
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setError(data.error ?? "Could not submit. Try again.");
        setPhase("idle");
        return;
      }
      router.refresh();
    } catch {
      setError("Network error. Try again.");
      setPhase("idle");
    }
  }

  const mm = String(Math.floor(secs / 60)).padStart(2, "0");
  const ss = String(secs % 60).padStart(2, "0");

  return (
    <div className="space-y-5">
      <p className="text-sm text-almi-text">{prompt}</p>
      {p.candidateCard && (
        <div data-testid="speaking-card" className="rounded-xl border border-almi-bg-peach bg-almi-paper p-4">
          {p.setting && <p className="text-sm text-almi-text"><span className="font-semibold">Setting:</span> {p.setting}</p>}
          {p.candidateRole && <p className="mt-1 text-sm text-almi-text"><span className="font-semibold">Your role:</span> {p.candidateRole}</p>}
          {p.patientRole && <p className="mt-1 text-sm text-almi-text"><span className="font-semibold">You are speaking with:</span> {p.patientRole}</p>}
          <p className="mt-2 text-xs font-bold uppercase tracking-wider text-almi-text-muted">Your task card</p>
          <pre className="mt-1 whitespace-pre-wrap font-sans text-sm text-almi-text">{p.candidateCard}</pre>
        </div>
      )}

      <p className="text-xs text-almi-text-muted">
        {patientCues.length > 0
          ? "You start the conversation. After you speak, press the button to hear the patient's reply. "
          : ""}
        Speak your part of the consultation aloud (up to {Math.round(cap / 60)} min). We transcribe
        what you say and grade the words only — never your accent or audio.
      </p>

      {!showType && (
        <div className="rounded-xl border border-almi-teal/30 bg-almi-teal/5 px-4 py-4">
          {phase === "idle" && (
            <div className="space-y-3">
              <div className="flex items-center gap-3">
                <Countdown
                  secondsLeft={preparing ? prepLeft : 0}
                  label={preparing ? "preparation time" : "— recording can start"}
                />
              </div>
              {preparing && (
                <p className="text-sm text-almi-text">
                  <span className="font-semibold text-almi-ink">Preparation time.</span> Read your
                  task card and plan how you&apos;ll open. Recording starts when this reaches zero —
                  OET gives you {mmss(prepTotal)} to prepare for each role-play.
                </p>
              )}
              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={startRecording}
                  disabled={preparing}
                  className={SUBMIT_BTN}
                >
                  ● Start recording
                </button>
                {preparing && allowSkip && (
                  <button
                    data-testid="skip-preparation"
                    type="button"
                    onClick={() => setSkipped(true)}
                    className="inline-flex min-h-[44px] items-center justify-center rounded-full border border-almi-ink/15 bg-almi-paper px-5 py-3 text-sm font-semibold text-almi-ink hover:border-almi-coral"
                  >
                    Skip preparation
                  </button>
                )}
              </div>
              {/* Always visible while preparing — never a tooltip, never behind an
                  info icon. A learner who skips has to be told, in the same
                  glance, what they are opting out of. */}
              {preparing && allowSkip && (
                <p className="text-sm font-medium text-almi-coral-deep">
                  {skipPreparationExplanation(prepTotal)}
                </p>
              )}
            </div>
          )}
          {phase === "recording" && patientCues.length > 0 && (
            <div className="mb-4"><PatientVoice attemptId={attemptId} cues={patientCues} onSpeaking={patientSpeaks} /></div>
          )}
          {phase === "recording" && (
            <div className="flex items-center gap-3">
              <span className="inline-block h-3 w-3 animate-pulse rounded-full bg-almi-coral" aria-hidden />
              <span className="text-sm font-semibold text-almi-ink">Recording {mm}:{ss}</span>
              <button
                type="button"
                onClick={stopRecording}
                className="ml-auto inline-flex min-h-[40px] items-center rounded-full border border-almi-ink/15 bg-almi-paper px-4 py-2 text-sm font-semibold text-almi-ink hover:border-almi-coral"
              >
                ■ Stop
              </button>
            </div>
          )}
          {(phase === "recorded" || phase === "submitting") && (
            <div className="flex flex-wrap items-center gap-3">
              <span className="text-sm text-almi-text">Recorded {mm}:{ss}.</span>
              <button type="button" onClick={() => setPhase("idle")} className="text-sm font-semibold text-almi-text-muted underline">
                Re-record
              </button>
              <button type="button" onClick={submitAudio} disabled={phase === "submitting"} className={`ml-auto ${SUBMIT_BTN}`}>
                {phase === "submitting" ? "Transcribing & grading…" : "Submit role-play →"}
              </button>
            </div>
          )}
        </div>
      )}

      {showType && (
        <div className="space-y-3">
          {patientCues.length > 0 && (
            <div className="rounded-xl border border-almi-teal/30 bg-almi-teal/5 px-4 py-4"><PatientVoice attemptId={attemptId} cues={patientCues} /></div>
          )}
          <textarea
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            rows={8}
            className="w-full rounded-xl border border-almi-bg-peach bg-almi-bg px-4 py-3 text-sm"
            placeholder="Type a transcript of your role-play…"
          />
          <button data-testid="submit-transcript" type="button" onClick={submitTyped} disabled={phase === "submitting"} className={SUBMIT_BTN}>
            {phase === "submitting" ? "Grading…" : "Submit transcript"}
          </button>
        </div>
      )}

      {/* 🔴 `!preparing` closes a BYPASS, not a cosmetic case. Without it this
          link opened the transcript box and its Submit button during the
          preparation phase — so in a MOCK, where there is deliberately no skip,
          a learner could click here and start composing immediately. A mandatory
          phase with an unlocked side door is not mandatory. */}
      {!showType && phase === "idle" && !preparing && (
        <button data-testid="type-transcript-instead" type="button" onClick={() => setShowType(true)} className="text-xs font-semibold text-almi-text-muted underline">
          No microphone? Type your transcript instead
        </button>
      )}

      {error && <p className="text-sm font-medium text-almi-coral-deep">{error}</p>}
    </div>
  );
}

export function OetComposer({
  attemptId,
  taskType,
  prompt,
  payload,
  allowSkipPreparation,
  listeningOnePass,
  listeningPlayed,
  patientCues,
  deadlineAt,
}: {
  attemptId: string;
  taskType: OetTaskType;
  prompt: string;
  payload: unknown;
  /** `OetAttempt.deadlineAt` as an ISO string, or null when the attempt has no
   *  server clock. Passed straight through; never computed in the browser. */
  deadlineAt?: string | null;
  /** Speaking only. OPTIONAL AND SAFE-BY-DEFAULT: omitted or undefined means the
   *  preparation phase is mandatory. Callers must not compute this themselves —
   *  pass speakingPrepPolicy(session).allowSkip from src/lib/oet/prep-policy.ts. */
  allowSkipPreparation?: boolean;
  /** Listening only. OPTIONAL AND SAFE-BY-DEFAULT: omitted or undefined means the
   *  recording plays ONCE — no seek, no pause, no download — because a mock that
   *  quietly allows a rewind looks exactly like a working screen (GAP-047).
   *  Callers must not compute this themselves — pass
   *  listeningAudioPolicy(session).onePass from src/lib/oet/audio-policy.ts. */
  listeningOnePass?: boolean;
  /** Speaking only (RR-472): one entry per reply of the patient. Empty = this card has no recorded patient. */
  patientCues?: PatientCue[];
  /** Listening only (RR-345, D1): the server already handed out this one-pass recording (OetAttempt.audioPlayedAt). */
  listeningPlayed?: boolean;
}) {
  if (taskType === "WRITING_LETTER") {
    return <WritingComposer attemptId={attemptId} prompt={prompt} payload={payload} />;
  }
  if (taskType === "SPEAKING_ROLEPLAY") {
    return (
      <SpeakingComposer
        attemptId={attemptId}
        prompt={prompt}
        payload={payload}
        allowSkipPreparation={allowSkipPreparation}
        patientCues={patientCues}
      />
    );
  }
  if (taskType.startsWith("LISTENING")) {
    return (
      <ListeningComposer
        attemptId={attemptId}
        prompt={prompt}
        payload={payload}
        // Omitted means one pass: see the prop's own note, and audio-policy.ts.
        onePass={listeningOnePass ?? true}
        played={listeningPlayed ?? false}
      />
    );
  }
  return (
    <ReadingComposer
      attemptId={attemptId}
      taskType={taskType}
      prompt={prompt}
      payload={payload}
      deadlineAt={deadlineAt}
    />
  );
}

export type ComposerArgs = { attemptId: string; prompt: string; payload: unknown };

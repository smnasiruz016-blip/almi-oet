"use client";

// RR-472 · THE PATIENT TALKS BACK. The learner speaks first; then each press plays the patient's next reply, in order.
// The words are never on the screen: a candidate in the real test hears the patient and reads only their own card.
import { useEffect, useRef, useState } from "react";
import type { PatientCue } from "@/lib/oet/patient-cue";

const SOFT_BTN =
  "inline-flex min-h-[44px] items-center rounded-full border border-almi-ink/15 bg-almi-paper px-4 py-2 text-sm font-semibold text-almi-ink hover:border-almi-coral disabled:opacity-60";

export function PatientVoice({ attemptId, cues, onSpeaking }: { attemptId: string; cues: PatientCue[]; onSpeaking?: (speaking: boolean) => void }) {
  const [heard, setHeard] = useState(0); // replies played so far
  const [speaking, setSpeaking] = useState(false);
  const [error, setError] = useState(false);
  const ref = useRef<HTMLAudioElement | null>(null);
  const url = (n: number) => `/api/oet/patient-line/${attemptId}/${n}`;

  // Leaving the screen mid-reply must not leave the recorder paused.
  useEffect(() => {
    const el = ref.current;
    return () => {
      el?.pause();
      onSpeaking?.(false);
    };
  }, [onSpeaking]);

  function stopped(failed = false) {
    setSpeaking(false);
    setError(failed);
    onSpeaking?.(false);
  }

  async function play(n: number) {
    const el = ref.current;
    if (!el || speaking) return;
    setError(false);
    setSpeaking(true);
    onSpeaking?.(true);
    el.src = url(n);
    try {
      await el.play();
      setHeard((h) => Math.max(h, n));
    } catch {
      stopped(true);
    }
  }

  const done = heard >= cues.length;
  const hint = cues[heard]?.hint ?? null;

  return (
    <div data-testid="patient-voice" data-heard={heard} className="space-y-3">
      <p className="text-sm text-almi-text" aria-live="polite">
        {speaking
          ? "The patient is speaking. Your recording is paused."
          : heard === 0
            ? "Start the conversation: greet the patient and introduce yourself. Then hear the patient's reply."
            : done
              ? "The patient has finished. Close the conversation, then press Stop."
              : "Your turn. Answer the patient, then hear the next reply."}
      </p>
      {!speaking && hint && (
        <p data-testid="patient-hint" className="text-sm text-almi-text">
          <span className="font-semibold text-almi-ink">Before the next reply:</span> {hint}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          data-testid="patient-next"
          onClick={() => play(heard + 1)}
          disabled={speaking || done}
          className="inline-flex min-h-[44px] items-center rounded-full bg-almi-teal px-5 py-2 text-sm font-semibold text-white hover:opacity-90 disabled:opacity-60"
        >
          {speaking ? "Patient speaking…" : "Hear the patient"}
        </button>
        {heard > 0 && (
          <button type="button" data-testid="patient-again" onClick={() => play(heard)} disabled={speaking} className={SOFT_BTN}>
            Hear that again
          </button>
        )}
        <span className="text-xs text-almi-text-muted">{heard} of {cues.length} replies heard</span>
      </div>
      {error && <p className="text-sm font-medium text-almi-coral-deep">The patient&apos;s voice could not be played. Try again, or carry on from your task card.</p>}
      <audio ref={ref} data-testid="patient-audio" preload="none" className="hidden" onEnded={() => stopped()} onError={() => speaking && stopped(true)} />
      {/* The next reply is fetched while the learner talks, so it starts at once. */}
      {!done && heard > 0 && <audio key={heard} preload="auto" className="hidden" src={url(heard + 1)} />}
    </div>
  );
}

"use client";

// RR-472 · One round of vocabulary flashcards. "Understand" words show the word and ask for its meaning; "Use" phrases show the
// plain English and ask for the professional phrase. Each answer is saved as it is given, so closing the page loses nothing.
import { useState } from "react";
import { useRouter } from "next/navigation";
import type { VocabEntry } from "@/lib/oet/vocabulary";

export function Flashcards({ profession, cards }: { profession: string; cards: VocabEntry[] }) {
  const router = useRouter();
  const [i, setI] = useState(0);
  const [open, setOpen] = useState(false);
  const [knewCount, setKnewCount] = useState(0);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const card = cards[i];

  async function answer(knew: boolean) {
    setSaving(true);
    setError(null);
    try {
      const res = await fetch("/api/oet/vocab-review", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ profession, term: card.term, knew }),
      });
      if (!res.ok) throw new Error();
      if (knew) setKnewCount((n) => n + 1);
      setOpen(false);
      setI((n) => n + 1);
    } catch {
      setError("This answer was not saved. Check your connection and press again.");
    } finally {
      setSaving(false);
    }
  }

  if (!card) {
    return (
      <section data-testid="round-done" className="rounded-2xl border border-almi-bg-peach bg-almi-paper p-6 text-center">
        <p className="text-lg font-semibold text-almi-ink">Round finished: you knew {knewCount} of {cards.length}.</p>
        <p className="mt-1 text-sm text-almi-text">The words you missed come back in ten minutes. The ones you knew rest for longer each time.</p>
        <button type="button" onClick={() => { setI(0); setKnewCount(0); router.refresh(); }} className="mt-4 min-h-[48px] rounded-full bg-almi-coral px-6 text-sm font-semibold text-almi-ink hover:bg-almi-coral-deep">
          Next round
        </button>
      </section>
    );
  }

  const use = card.layer === "use" && Boolean(card.plain);
  return (
    <section data-testid="flashcard" className="space-y-4">
      <p className="text-xs text-almi-text-muted" aria-live="polite">Card {i + 1} of {cards.length}</p>
      <div className="min-h-[260px] rounded-2xl border border-almi-bg-peach bg-almi-paper p-6">
        <p className="text-xs font-bold uppercase tracking-wider text-almi-text-muted">{use ? "Say this in professional English" : "What does this mean?"}</p>
        <p data-testid="card-front" className="mt-2 text-2xl font-semibold text-almi-ink">{use ? card.plain : card.term}</p>
        {open && (
          <div data-testid="card-back" className="mt-5 space-y-2 border-t border-almi-bg-peach pt-4 text-[15px] text-almi-text">
            {use && <p className="text-xl font-semibold text-almi-ink">{card.term}</p>}
            <p>{card.definition}</p>
            <p className="italic text-almi-ink">“{card.example}”</p>
            <p className="text-xs font-semibold text-almi-text-muted">{card.cefr} · {card.pos}</p>
          </div>
        )}
      </div>
      {open ? (
        <div className="grid grid-cols-2 gap-3">
          <button type="button" data-testid="missed" disabled={saving} onClick={() => answer(false)} className="min-h-[52px] rounded-full border border-almi-ink/15 bg-almi-paper text-sm font-semibold text-almi-ink hover:border-almi-coral disabled:opacity-60">I missed it</button>
          <button type="button" data-testid="knew" disabled={saving} onClick={() => answer(true)} className="min-h-[52px] rounded-full bg-almi-teal text-sm font-semibold text-white hover:opacity-90 disabled:opacity-60">I knew it</button>
        </div>
      ) : (
        <button type="button" data-testid="show-answer" onClick={() => setOpen(true)} className="min-h-[52px] w-full rounded-full bg-almi-coral text-sm font-semibold text-almi-ink hover:bg-almi-coral-deep">Show the answer</button>
      )}
      {error && <p role="alert" className="text-sm font-medium text-almi-coral-deep">{error}</p>}
    </section>
  );
}

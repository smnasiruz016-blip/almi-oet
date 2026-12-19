// RR-472 · Spaced review of the vocabulary bank. Pure. Six boxes: a word you know moves up one and comes back later; a word
// you miss goes back to the first box, comes back in ten minutes, and joins "my mistakes" until you know it twice running.
import { OFFER } from "@/lib/billing/offer";
import type { VocabEntry } from "@/lib/oet/vocabulary";

const MINUTE = 60_000;
const DAY = 86_400_000;
/** How long a word rests after it is known, by the box it moves into. */
export const REST_DAYS = [0, 1, 3, 7, 14, 30] as const;
export const AGAIN_MINUTES = 10;
export const NEW_PER_ROUND = 10;
export const ROUND_SIZE = 20;

export type ReviewState = { box: number; reviews: number; lapses: number; missed: boolean; dueAt: Date };

export function nextReview(prev: ReviewState | null, knew: boolean, now: Date): ReviewState {
  const box = prev?.box ?? 0;
  const reviews = (prev?.reviews ?? 0) + 1;
  const lapses = prev?.lapses ?? 0;
  if (!knew) return { box: 0, reviews, lapses: lapses + 1, missed: true, dueAt: new Date(now.getTime() + AGAIN_MINUTES * MINUTE) };
  const up = Math.min(box + 1, REST_DAYS.length - 1);
  return { box: up, reviews, lapses, missed: (prev?.missed ?? false) && up < 2, dueAt: new Date(now.getTime() + REST_DAYS[up] * DAY) };
}

/** The words this learner may be asked about: all of them, or the short sample the plan page already shows without a plan. */
export function reviewable(all: VocabEntry[], paid: boolean): VocabEntry[] {
  if (paid) return all;
  const firsts = (layer: "understand" | "use") =>
    all.filter((e) => e.layer === layer).sort((a, b) => a.term.localeCompare(b.term, "en", { sensitivity: "base" })).slice(0, OFFER.tasteVocabularySample);
  return [...firsts("understand"), ...firsts("use")];
}

export type Round = { cards: VocabEntry[]; due: number; fresh: number; mistakes: number; nextDue: Date | null };

/** One round: the words that are due, longest overdue first, then up to ten new ones. `onlyMistakes` = every missed word,
 *  due or not, because the learner asked for exactly those. */
export function buildRound(bank: VocabEntry[], states: Map<string, ReviewState>, now: Date, onlyMistakes = false): Round {
  const seen = bank.filter((e) => states.has(e.term));
  const at = (e: VocabEntry) => states.get(e.term)!.dueAt.getTime();
  const missed = seen.filter((e) => states.get(e.term)!.missed).sort((a, b) => at(a) - at(b));
  const due = seen.filter((e) => at(e) <= now.getTime()).sort((a, b) => at(a) - at(b));
  const fresh = bank.filter((e) => !states.has(e.term));
  const later = seen.filter((e) => at(e) > now.getTime()).map(at);
  const cards = onlyMistakes ? missed.slice(0, ROUND_SIZE) : [...due, ...fresh.slice(0, NEW_PER_ROUND)].slice(0, ROUND_SIZE);
  return { cards, due: due.length, fresh: fresh.length, mistakes: missed.length, nextDue: later.length ? new Date(Math.min(...later)) : null };
}

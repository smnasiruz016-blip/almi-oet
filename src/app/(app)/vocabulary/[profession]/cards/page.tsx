// RR-472 · Flashcards with spaced review, and the "my mistakes" list, over the same bank as the vocabulary page. Behind VOCABULARY_ON.
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { hasPaidAccess } from "@/lib/billing/plans";
import { prisma } from "@/lib/prisma";
import { Paywall } from "@/components/oet/Paywall";
import { Flashcards } from "@/components/oet/Flashcards";
import { professionBySlug } from "@/lib/oet/professions";
import { vocabularyOn, VOCABULARY } from "@/lib/oet/vocabulary";
import { buildRound, reviewable } from "@/lib/oet/vocab-review";

export const dynamic = "force-dynamic";
export const metadata = { title: "Vocabulary flashcards" };

const tab = (on: boolean) =>
  `inline-flex min-h-[44px] items-center rounded-full px-5 text-sm font-semibold ${on ? "bg-almi-coral text-almi-ink" : "border border-almi-bg-peach bg-almi-paper text-almi-text"}`;

export default async function CardsPage({ params, searchParams }: { params: Promise<{ profession: string }>; searchParams: Promise<{ show?: string }> }) {
  if (!vocabularyOn()) notFound();
  const user = await requireUser();
  const prof = professionBySlug((await params).profession);
  if (!prof || !VOCABULARY[prof.profession]) notFound();
  const mistakes = (await searchParams).show === "mistakes";
  const paid = hasPaidAccess(user);
  const bank = reviewable(VOCABULARY[prof.profession], paid);
  const rows = await prisma.oetVocabReview.findMany({ where: { userId: user.id, profession: prof.profession } });
  const states = new Map(rows.map((r) => [r.term, r]));
  const round = buildRound(bank, states, new Date(), mistakes);
  const missed = bank.filter((e) => states.get(e.term)?.missed);
  const base = `/vocabulary/${prof.slug}`;

  return (
    <div className="mx-auto max-w-2xl space-y-5" data-testid="cards-page">
      <header>
        <p className="text-xs font-bold uppercase tracking-wider text-almi-accent-deep"><Link href={base} className="underline">Vocabulary</Link> · {prof.label}</p>
        <h1 className="mt-1 text-2xl font-semibold text-almi-ink">{mistakes ? "My mistakes" : "Flashcards"}</h1>
        <p className="mt-2 text-sm text-almi-text-muted" data-testid="cards-counts">
          {round.due} due now · {round.fresh} new · {missed.length} on your mistakes list
        </p>
      </header>
      <nav aria-label="Flashcards" className="flex flex-wrap gap-2">
        <Link href={`${base}/cards`} className={tab(!mistakes)} aria-current={mistakes ? undefined : "page"}>Review</Link>
        <Link href={`${base}/cards?show=mistakes`} className={tab(mistakes)} aria-current={mistakes ? "page" : undefined}>My mistakes ({missed.length})</Link>
      </nav>

      {round.cards.length > 0 ? (
        <Flashcards key={`${mistakes}-${round.cards.map((c) => c.term).join("|")}`} profession={prof.profession} cards={round.cards} />
      ) : (
        <p data-testid="nothing-due" className="rounded-2xl border border-almi-bg-peach bg-almi-paper p-6 text-sm text-almi-text">
          {mistakes ? "Nothing here. A word you miss is kept on this list until you know it twice in a row." : "You are up to date. Come back later for the next words."}
        </p>
      )}

      {mistakes && missed.length > 0 && (
        <ul data-testid="mistakes-list" className="space-y-2">
          {missed.map((e) => (
            <li key={e.term} className="rounded-2xl border border-almi-bg-peach bg-almi-paper p-4">
              <p className="font-semibold text-almi-ink">{e.term}</p>
              <p className="mt-1 text-sm text-almi-text">{e.definition}</p>
            </li>
          ))}
        </ul>
      )}
      {!paid && <Paywall reason="VOCABULARY" />}
    </div>
  );
}

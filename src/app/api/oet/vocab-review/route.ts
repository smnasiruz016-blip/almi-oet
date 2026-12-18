// RR-472 · One flashcard answer: knew it, or not. The next date is decided here, from the stored state, never by the browser.
import { NextResponse } from "next/server";
import { z } from "zod";
import { OetProfession } from "@prisma/client";
import { getCurrentUser } from "@/lib/auth";
import { hasPaidAccess } from "@/lib/billing/plans";
import { prisma } from "@/lib/prisma";
import { vocabularyOn, VOCABULARY } from "@/lib/oet/vocabulary";
import { nextReview, reviewable } from "@/lib/oet/vocab-review";

export const runtime = "nodejs";
const bodySchema = z.object({ profession: z.nativeEnum(OetProfession), term: z.string().min(1).max(120), knew: z.boolean() });

export async function POST(req: Request): Promise<NextResponse> {
  if (!vocabularyOn()) return NextResponse.json({ ok: false, error: "Not found" }, { status: 404 });
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ ok: false, error: "Not authenticated" }, { status: 401 });
  const body = bodySchema.safeParse(await req.json().catch(() => null));
  if (!body.success) return NextResponse.json({ ok: false, error: "Invalid request" }, { status: 400 });
  const { profession, term, knew } = body.data;
  if (!reviewable(VOCABULARY[profession] ?? [], hasPaidAccess(user)).some((e) => e.term === term))
    return NextResponse.json({ ok: false, error: "This word is not in your list" }, { status: 404 });

  const where = { userId_profession_term: { userId: user.id, profession, term } };
  const next = nextReview(await prisma.oetVocabReview.findUnique({ where }), knew, new Date());
  await prisma.oetVocabReview.upsert({ where, create: { userId: user.id, profession, term, ...next }, update: next });
  return NextResponse.json({ ok: true, missed: next.missed, dueAt: next.dueAt });
}

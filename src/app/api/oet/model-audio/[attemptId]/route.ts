// RR-472 · The model role-play, spoken by two voices. It is an answer, so it has the doors of the written model
// (ModelAnswer.tsx): the learner's own attempt, the full plan, only after submit, and for a mock only once the mock is over.
import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { hasPaidAccess } from "@/lib/billing/plans";
import { unlockLabel } from "@/lib/billing/offer";
import { prisma } from "@/lib/prisma";
import { modelKey } from "@/lib/oet/audio";
import { storedClip } from "@/lib/oet/audio-store";
import { getPatientScript } from "@/lib/oet/patient-script";
import { serveAudio } from "@/lib/oet/serve-audio";

export const runtime = "nodejs";

const fail = (status: number, error: string, extra: object = {}) =>
  NextResponse.json({ ok: false, error, ...extra }, { status, headers: { "Cache-Control": "no-store" } });

export async function GET(req: Request, ctx: { params: Promise<{ attemptId: string }> }): Promise<Response> {
  const user = await getCurrentUser();
  if (!user) return fail(401, "Not authenticated");
  if (!hasPaidAccess(user)) return fail(402, `Model role-plays are part of the full plan. ${unlockLabel()}.`, { upgradeUrl: "/pricing" });
  const { attemptId } = await ctx.params;

  const attempt = await prisma.oetAttempt.findFirst({
    where: { id: attemptId, userId: user.id },
    select: { subTest: true, status: true, item: { select: { slug: true, payload: true } }, session: { select: { mode: true, status: true } } },
  });
  if (!attempt || attempt.subTest !== "SPEAKING" || !attempt.item.slug) return fail(404, "Not found");
  if (attempt.status !== "SCORED" || (attempt.session?.mode === "MOCK" && attempt.session.status !== "COMPLETED"))
    return fail(403, "The model role-play opens after you submit.");

  const turns = (attempt.item.payload as { modelScript?: { turns?: { who: string; text: string }[] } } | null)?.modelScript?.turns;
  const script = await getPatientScript(attempt.item.slug);
  if (!turns?.length || !script) return fail(404, "Not found");

  const file = await storedClip(modelKey(script, turns));
  if (file) return serveAudio(file, req);
  console.error(`[oet.model] no rendered file for ${attempt.item.slug}`);
  return fail(503, "This recording is not available right now.");
}

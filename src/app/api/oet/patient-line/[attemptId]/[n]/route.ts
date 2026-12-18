// RR-472 · One spoken reply of the patient in a Speaking role-play: the pre-rendered file, and nothing else.
// Same doors as the Listening route: signed in, the learner's own attempt, and the plan (or, in the 48-hour taste, the free
// practice set it opened). A reply may be heard again: in the real test the candidate may ask the patient to repeat.
import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { hasPaidAccess } from "@/lib/billing/plans";
import { isTasteActive } from "@/lib/billing/taste";
import { unlockLabel } from "@/lib/billing/offer";
import { prisma } from "@/lib/prisma";
import { patientLineKey } from "@/lib/oet/audio";
import { storedClip } from "@/lib/oet/audio-store";
import { getPatientScript } from "@/lib/oet/patient-script";
import { serveAudio } from "@/lib/oet/serve-audio";

export const runtime = "nodejs";

const fail = (status: number, error: string, extra: object = {}) =>
  NextResponse.json({ ok: false, error, ...extra }, { status, headers: { "Cache-Control": "no-store" } });

export async function GET(req: Request, ctx: { params: Promise<{ attemptId: string; n: string }> }): Promise<Response> {
  const user = await getCurrentUser();
  if (!user) return fail(401, "Not authenticated");
  const { attemptId, n } = await ctx.params;

  const paid = hasPaidAccess(user);
  const locked = () => fail(402, `This role-play is part of the full plan. ${unlockLabel()}.`, { upgradeUrl: "/pricing" });
  if (!paid && !isTasteActive(user)) return locked();

  const attempt = await prisma.oetAttempt.findFirst({
    where: { id: attemptId, userId: user.id },
    select: { subTest: true, item: { select: { slug: true } }, session: { select: { mode: true } } },
  });
  if (!attempt || attempt.subTest !== "SPEAKING" || !attempt.item.slug) return fail(404, "Not found");
  if (!paid && attempt.session?.mode !== "PRACTICE_SET") return locked();

  const script = await getPatientScript(attempt.item.slug);
  const line = /^[1-9]\d?$/.test(n) ? script?.lines[Number(n) - 1] : undefined;
  if (!script || !line) return fail(404, "Not found");

  const file = await storedClip(patientLineKey(script, line));
  if (file) return serveAudio(file, req);
  console.error(`[oet.patient] no rendered file for ${attempt.item.slug} line ${n}`);
  return fail(503, "The patient's voice is not available right now.");
}

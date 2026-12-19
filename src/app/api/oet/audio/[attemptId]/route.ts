// Listening audio for an attempt. Serves the PRE-RENDERED file, and nothing else: the transcript (which carries the
// answers) never reaches the client. Ownership-scoped to the requesting user's attempt.
//
// RR-472: the files are Edge neural voices rendered offline (scripts/audio/) and stored in a private Blob store; audio-store.ts
// reads them. There is no runtime TTS (network rule, RR-460): a missing file is an honest 503 and a log line, and gate:audio
// keeps an item without a rendered file from shipping.

import { NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth";
import { hasPaidAccess } from "@/lib/billing/plans";
import { isTasteActive } from "@/lib/billing/taste";
import { unlockLabel } from "@/lib/billing/offer";
import { prisma } from "@/lib/prisma";
import { listeningKey } from "@/lib/oet/audio";
import { storedClip } from "@/lib/oet/audio-store";
import { serveAudio } from "@/lib/oet/serve-audio";
import { listeningAudioPolicy } from "@/lib/oet/audio-policy";
import { onePassDecision, PLAYED_ONCE_MESSAGE } from "@/lib/oet/one-pass";

export const runtime = "nodejs";

// Every Listening payload (Part A/B/C) carries an audioScript; Part A also
// carries the two speakers, so we render it as an alternating-voice dialogue.
const audioPayloadSchema = z.object({
  audioScript: z.string().min(1),
  speakers: z.array(z.object({ role: z.string(), voice: z.string() })).optional(),
});

export async function GET(
  _req: Request,
  ctx: { params: Promise<{ attemptId: string }> },
): Promise<Response> {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ ok: false, error: "Not authenticated" }, { status: 401 });
  }
  const { attemptId } = await ctx.params;

  // Card-first: the audio IS the Listening content. Ownership alone used to be
  // enough, so a free account holding an attempt could stream the whole bank.
  // Pre-rendering it removed the marginal cost, not the paywall.
  // 48-hour taste (31 Oct 2026): an unpaid learner hears only the recordings of
  // a PRACTICE set the taste door opened, while the 48 hours run.
  const paid = hasPaidAccess(user);
  const locked = () =>
    NextResponse.json(
      { ok: false, error: `This recording is part of the full plan. ${unlockLabel()}.`, upgradeUrl: "/pricing" },
      { status: 402 },
    );
  if (!paid && !isTasteActive(user)) return locked();

  const attempt = await prisma.oetAttempt.findFirst({
    where: { id: attemptId, userId: user.id },
    include: { item: true, session: { select: { mode: true } } },
  });
  if (!paid && attempt?.session?.mode !== "PRACTICE_SET") return locked();
  if (!attempt || attempt.subTest !== "LISTENING") {
    return NextResponse.json({ ok: false, error: "Not found" }, { status: 404 });
  }

  // RR-345 (D1): a mock recording is heard once — decided here, on the server, from the session it belongs to
  const onePass = attempt.sessionId ? listeningAudioPolicy(attempt.session).onePass : listeningAudioPolicy(null).onePass;
  const decision = onePassDecision({ onePass, playedAt: attempt.audioPlayedAt, now: Date.now() });
  if (!decision.serve) {
    return NextResponse.json({ ok: false, error: PLAYED_ONCE_MESSAGE, played: true }, { status: 410, headers: { "Cache-Control": "no-store" } });
  }
  if (decision.markPlayed) {
    // only the first stamp counts: a second request racing this one leaves the earlier time
    await prisma.oetAttempt.updateMany({ where: { id: attempt.id, audioPlayedAt: null }, data: { audioPlayedAt: new Date() } });
  }

  const parsed = audioPayloadSchema.safeParse(attempt.item.payload);
  if (!parsed.success) {
    return NextResponse.json({ ok: false, error: "Bad item" }, { status: 500 });
  }

  const file = await storedClip(listeningKey(parsed.data, attempt.taskType));
  if (file) return serveAudio(file, _req, { noStore: onePass });

  console.error(`[oet.audio] no rendered file for item ${attempt.item.id} (${attempt.item.slug}) — no runtime TTS, 503`);
  return NextResponse.json(
    { ok: false, error: "This recording is not available right now. Please try another exercise." },
    { status: 503, headers: { "Cache-Control": "no-store" } },
  );
}

// RR-460 · "Start this section again". A timed section whose server clock ran out while the learner was away is never
// submitted for them (src/lib/oet/deadline.ts, lateSubmitVerdict); this is the other half of the choice they are offered:
// a fresh clock for the same exercise, from now. Only the learner's own attempt, only while it is still unanswered, and
// only once its clock has actually run out — so it cannot be used to stretch a clock that is still running.
import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { attemptDeadline, isPastDeadline } from "@/lib/oet/deadline";

export const runtime = "nodejs";

export async function POST(req: Request): Promise<NextResponse> {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ ok: false, error: "Not authenticated" }, { status: 401 });
  let attemptId = "";
  try {
    const body = (await req.json()) as { attemptId?: unknown };
    attemptId = typeof body.attemptId === "string" ? body.attemptId : "";
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid JSON" }, { status: 400 });
  }
  const attempt = await prisma.oetAttempt.findFirst({
    where: { id: attemptId, userId: user.id },
    include: { item: { select: { timeLimitSeconds: true } } },
  });
  if (!attempt) return NextResponse.json({ ok: false, error: "Attempt not found" }, { status: 404 });
  if (attempt.status !== "IN_PROGRESS" || !isPastDeadline(attempt.deadlineAt)) {
    return NextResponse.json({ ok: false, error: "This section's clock is still running." }, { status: 409 });
  }
  await prisma.oetAttempt.update({
    where: { id: attempt.id },
    data: { deadlineAt: attemptDeadline(attempt.taskType, attempt.item.timeLimitSeconds) },
  });
  return NextResponse.json({ ok: true });
}

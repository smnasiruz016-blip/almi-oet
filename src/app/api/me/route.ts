import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";

// RR-460 · session probe for the header on the static pages (src/components/useSignedIn.ts), as in AlmiGoethe RR-452.
// Those pages render the signed-out header so they stay cached, and before RR-460 a signed-in learner saw "Log in" and
// the trial button there. Reading the session cookie in those layouts would make them dynamic, so the header asks here.
// Says only whether someone is signed in: no email, no id, nothing else about the account.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const user = await getCurrentUser();
  return NextResponse.json({ loggedIn: Boolean(user) }, { headers: { "Cache-Control": "no-store" } });
}

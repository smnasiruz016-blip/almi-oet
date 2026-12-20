"use client";

// RR-495 · the home page is STATIC (cached hourly), so it cannot read the session. Its offer lines and buttons said
// "Try free for 48 hours" and "Already have an account? Log in" to signed-in learners, whose 48 hours started at sign-up.
// This shows `signedOut` until /api/me answers (the same single probe the header uses), then `signedIn` for a learner who
// is signed in. The server HTML is the signed-out version, so there is no hydration mismatch.
import type { ReactNode } from "react";
import { useSignedIn } from "@/components/useSignedIn";

export function BySignIn({ signedOut, signedIn }: { signedOut: ReactNode; signedIn: ReactNode }) {
  return <>{useSignedIn(true) ? signedIn : signedOut}</>;
}

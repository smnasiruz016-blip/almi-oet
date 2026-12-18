"use client";

// RR-460 · whether the visitor is signed in, for the header on the STATIC pages (/, the 404, the auth pages and the
// AlmiVisibility pages), which render without reading the session so they stay cached. The AlmiGoethe RR-452 pattern:
// one request to /api/me per page load, shared by the desktop nav and the mobile menu. Until it answers (and on the
// server) the answer is "signed out", which matches the static HTML, so there is no hydration mismatch.
import { useEffect, useState } from "react";

let probe: Promise<boolean> | null = null;

function ask(): Promise<boolean> {
  probe ??= fetch("/api/me", { cache: "no-store" })
    .then((r) => (r.ok ? r.json() : { loggedIn: false }))
    .then((d: { loggedIn?: unknown }) => d.loggedIn === true)
    .catch(() => false);
  return probe;
}

/** `enabled` false (the layout already knows the answer) sends no request. */
export function useSignedIn(enabled: boolean): boolean {
  const [signedIn, setSignedIn] = useState(false);
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    void ask().then((v) => {
      if (alive) setSignedIn(v);
    });
    return () => {
      alive = false;
    };
  }, [enabled]);
  return signedIn;
}

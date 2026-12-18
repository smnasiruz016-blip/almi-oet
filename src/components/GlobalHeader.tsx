// AlmiOET header. RR-398: on top, the AlmiWorld family bar (logo + Home to almiworld.com, and the same menus as
// almiworld.com) from the one generated kit (src/components/almiworld/, made by almiworld-site/tools/make-family-kit.mjs);
// under it AlmiOET's own wordmark, Practice, Log in and its own button. The old family strip (with its eBooks and
// WordPress links) is gone.
//
// ── 🔴 THE HEADER NOW KNOWS WHETHER SOMEONE IS SIGNED IN ────────────────────
//
// It used to be a plain, sync, argument-less function with a hard-coded nav:
//
//     PRODUCT_NAV = [{ "Practice", "/practice" }, { "Log in", "/login" }]
//     + a "Start 7-day free trial" button
//
// It never read the session, on any page. So /practice — which sits behind
// requireUser() AND hasPaidAccess() — rendered correctly for the learner inside
// a header inviting them to log in and start a trial they are already paying
// past. Nasir screenshotted it twice, once beside his own progress.
//
// ── WHY THE SESSION IS READ ONE LEVEL DOWN, NOT IN THE ROOT LAYOUT ──────────
//
// The obvious fix is to make this component async and call getCurrentUser().
// That would put a cookie read in the ROOT layout, and a cookie read makes every
// route under it dynamic. Measured before touching anything: `/` builds as
// `○ (Static)` with `Revalidate 1h`, and src/app/page.tsx carries an explicit
// `export const revalidate = 3600`. Reading cookies above it would silently make
// that line do nothing and turn the marketing homepage into a function
// invocation — with a prisma.review.findMany — on every visit.
//
// So this component stays SYNC and takes the user as a prop, and the read is
// done by whichever layout already has it:
//
//   (app)/layout.tsx        requireUser()      already dynamic
//   admin/layout.tsx        getCurrentUser()   already dynamic
//   pricing|[profession]|register/layout.tsx   SiteChrome, already dynamic
//   (auth)/layout.tsx       user={null}        auth pages are for signed-out people
//   page.tsx, not-found.tsx user={null}        the two static pages, ISR preserved
//
// RR-460: THE RESIDUAL IS CLOSED. `/`, the auth pages, the 404 and the AlmiVisibility pages still render the
// signed-out nav in their static HTML (they stay cached), and the header then asks /api/me once in the browser
// (HeaderNav + useSignedIn, the AlmiGoethe RR-452 pattern) and swaps "Log in" and the trial button for "Account" and
// "Log out". tests/header-session asserts the split so nobody has to guess which pages are which.

import Link from "next/link";
import { logoutAction } from "@/lib/auth/logout-action";
import { AlmiWorldBar } from "@/components/almiworld/AlmiWorldBar";
import { HeaderNav } from "./HeaderNav";
import { PRODUCT_NAV_SIGNED_OUT } from "./header-nav";

// RR-460: the nav rule lives in header-nav.ts (shared with the client HeaderNav); re-exported here unchanged.
export {
  GET_STARTED_HREF,
  PRODUCT_NAV_SIGNED_IN,
  PRODUCT_NAV_SIGNED_OUT,
  productNavFor,
  showTrialCta,
  type NavItem,
} from "./header-nav";

// Back-compat for anything still importing the old flat constant. The signed-out
// nav IS what that name always meant.
export const PRODUCT_NAV = PRODUCT_NAV_SIGNED_OUT;

export function GlobalHeader({
  user,
}: {
  /** The signed-in learner, or null. Passed in — never read here; see the note
   *  at the top of this file for why the read belongs to the layout. */
  user?: { email: string } | null;
}) {
  const signedIn = Boolean(user);

  return (
    <header
      data-testid="global-header"
      data-signed-in={signedIn ? "true" : "false"}
      className="sticky top-0 z-40 border-b border-almi-bg-peach bg-almi-bg/95 backdrop-blur"
    >
      <AlmiWorldBar />
      <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-3 sm:px-6">
        <Link
          href="/"
          aria-label="AlmiOET home"
          className="inline-flex shrink-0 items-center gap-2 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-almi-coral focus-visible:ring-offset-2 focus-visible:ring-offset-almi-bg"
        >
          <span aria-hidden className="flex h-9 w-9 items-center justify-center rounded-lg bg-almi-coral text-lg font-bold text-white">A</span>
          <span className="text-xl font-semibold tracking-tight text-almi-ink">AlmiOET</span>
        </Link>

        {/* RR-460: the actions, by sign-in state. A layout that read the session passes it; a static page (user null)
            lets the header ask /api/me in the browser. */}
        <HeaderNav signedIn={signedIn} probe={!signedIn} logout={logoutAction} />
      </div>
    </header>
  );
}

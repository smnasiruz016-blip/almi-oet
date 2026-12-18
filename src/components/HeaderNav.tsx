"use client";

// RR-460 · AlmiOET's own header actions (desktop row + mobile drawer), by sign-in state.
//
// `signedIn` is what the layout knows: the dynamic layouts ((app), admin, /pricing) read the session and pass the real
// answer. The STATIC pages (/, the 404, the auth pages, the AlmiVisibility pages) cannot read it without becoming
// dynamic, so they pass `probe`: the header then asks /api/me once (useSignedIn) and swaps "Log in" and the trial button
// for "Account" and "Log out". Before RR-460 those pages always showed "Log in" and "Try free for 48 hours" to a
// signed-in learner.
import Link from "next/link";
import { HeaderMobileMenu } from "./HeaderMobileMenu";
import { GET_STARTED_HREF, productNavFor, showTrialCta } from "./header-nav";
import { useSignedIn } from "./useSignedIn";

export function HeaderNav({
  signedIn: known,
  probe,
  logout,
}: {
  signedIn: boolean;
  probe: boolean;
  logout: () => void | Promise<void>;
}) {
  const probed = useSignedIn(probe && !known);
  const signedIn = known || probed;
  const productNav = productNavFor(signedIn);
  const trialCta = showTrialCta(signedIn);

  return (
    <>
      {/* Desktop: AlmiOET's own actions (the family menus are in the AlmiWorld bar above). */}
      <div className="hidden flex-1 flex-col items-end gap-2 lg:flex" data-header-signed-in={signedIn ? "true" : "false"}>
        <div className="flex items-center gap-x-4">
          {productNav.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className="rounded-sm text-base font-semibold text-almi-ink hover:text-almi-coral focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-almi-coral focus-visible:ring-offset-2 focus-visible:ring-offset-almi-bg"
            >
              {item.label}
            </Link>
          ))}
          {trialCta ? (
            <Link
              href={GET_STARTED_HREF}
              className="inline-flex min-h-[40px] items-center justify-center bg-almi-coral px-5 py-2 text-sm font-semibold text-almi-ink hover:bg-almi-coral-deep focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-almi-coral/30"
              style={{ borderRadius: 9999 }}
            >
              Try free for 48 hours
            </Link>
          ) : (
            <form action={logout}>
              <button
                type="submit"
                className="inline-flex min-h-[40px] items-center justify-center rounded-full border border-almi-ink/20 px-5 py-2 text-sm font-semibold text-almi-ink hover:border-almi-coral focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-almi-coral"
              >
                Log out
              </button>
            </form>
          )}
        </div>
      </div>

      <div className="lg:hidden">
        {/* The drawer is handed the SAME derived nav and the same flag, not a second copy of the rule. */}
        <HeaderMobileMenu productNav={[...productNav]} trialCta={trialCta} logout={logout} />
      </div>
    </>
  );
}

// The header's own links, by sign-in state — ONE derivation, shared by the desktop row and the mobile drawer (both live
// in HeaderNav). Moved here from GlobalHeader.tsx in RR-460 so the client component can use it; GlobalHeader re-exports
// every name for the code and tests that import them from there.

export type NavItem = { label: string; href: string };

// Product entry points into AlmiOET's own practice product.
export const PRODUCT_NAV_SIGNED_OUT: readonly NavItem[] = [
  { label: "Practice", href: "/practice" },
  { label: "Log in", href: "/login" },
];

// Signed in: no "Log in", and no trial CTA. RR-460: "Account", the network's word (was "My account").
export const PRODUCT_NAV_SIGNED_IN: readonly NavItem[] = [
  { label: "Practice", href: "/practice" },
  { label: "Account", href: "/account" },
];

/** 🔴 ONE derivation, shared by the desktop row and the mobile drawer. Two copies of this decision would be two things
 *  that can disagree, and the mobile menu disagreeing is exactly as wrong as the desktop one. */
export function productNavFor(signedIn: boolean): readonly NavItem[] {
  return signedIn ? PRODUCT_NAV_SIGNED_IN : PRODUCT_NAV_SIGNED_OUT;
}

/** The trial CTA is for people who could still start a trial. Someone signed in cannot. */
export function showTrialCta(signedIn: boolean): boolean {
  return !signedIn;
}

// Primary CTA → create an account and start practising.
export const GET_STARTED_HREF = "/signup";

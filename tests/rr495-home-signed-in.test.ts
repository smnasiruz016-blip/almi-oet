// RR-495 A4/A5 · the STATIC home page showed "Try free for 48 hours" and "Already have an account? Log in" to signed-in
// learners. Every such text in its JSX must now sit in the signed-out branch of <BySignIn>, which swaps it once /api/me says
// the visitor is signed in. The constants (the FAQ answer, the pricing line) are rendered through BySignIn too.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const src = (p: string) => readFileSync(join(process.cwd(), p), "utf8");

/** Each occurrence of `re` after `from` must be inside a BySignIn `signedOut` value. */
function outsideSignedOut(text: string, re: RegExp, from: number): string[] {
  const bad: string[] = [];
  for (const m of text.matchAll(re)) {
    const i = m.index ?? 0;
    if (i < from) continue;
    const seg = text.slice(text.lastIndexOf("<BySignIn", i), i);
    const tail = seg.slice(seg.lastIndexOf("signedOut="));
    if (text.lastIndexOf("<BySignIn", i) < from || !seg.includes("signedOut=") || tail.includes("signedIn=") || tail.includes("/>"))
      bad.push(text.slice(Math.max(0, i - 60), i + 40).replace(/\s+/g, " "));
  }
  return bad;
}

describe("RR-495 · no trial offer and no Log in for a signed-in learner on the home page", () => {
  it("home page JSX: every 'Try free' and 'Log in' is in a signed-out branch", () => {
    const page = src("src/app/page.tsx");
    const jsx = page.indexOf("export default");
    expect(jsx).toBeGreaterThan(0);
    expect(outsideSignedOut(page, /Try free|Log in/g, jsx)).toEqual([]);
  });

  it("the pricing line and the cost answer are swapped, not printed raw", () => {
    const page = src("src/app/page.tsx");
    expect(page).toMatch(/line === TASTE_LINE \? <BySignIn/);
    expect(page).toMatch(/How much does AlmiOET cost\?" \? <BySignIn/);
  });

  it("pricing h1 and the comparison price cell depend on the visitor", () => {
    expect(src("src/app/pricing/page.tsx")).toMatch(/<h1[^>]*>\{user \? /);
    expect(src("src/components/home/CompareSection.tsx")).toMatch(/r\.key === "price" \? <BySignIn/);
  });

  // RR-495b: the comparison button under the table still said "Try free for 48 hours — then $15/month" to a signed-in learner
  it("comparison: the trial button is only in the signed-out branch", () => {
    const c = src("src/components/home/CompareSection.tsx");
    const jsx = c.indexOf("export async function CompareSection");
    expect(jsx).toBeGreaterThan(0);
    expect(outsideSignedOut(c, /\{tasteThenPriceLabel\(\)\}|href="\/signup"/g, jsx)).toEqual([]);
  });
});

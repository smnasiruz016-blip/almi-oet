/**
 * RR-493: the profession guides must stay different from each other. Two pages count as near-copies when they share three quarters of their word
 * pairs (the measure AlmiVisibility's site check uses). And an answer that left a page must really stand on the page its link names.
 */
import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";

const DIR = "public/guides", guides = readdirSync(DIR).filter((n) => /^oet-for-.*\.html$/.test(n));
const words = (f: string) => (/<main\b[^>]*>([\s\S]*?)<\/main>/.exec(readFileSync(`${DIR}/${f}`, "utf8"))?.[1] ?? "").replace(/<[^>]+>/g, " ").toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
const pairs = (w: string[]) => { const m = new Map<string, number>(); for (let i = 0; i + 1 < w.length; i++) { const k = `${w[i]} ${w[i + 1]}`; m.set(k, (m.get(k) ?? 0) + 1); } return m; };
export const alike = (a: string[], b: string[]) => { const x = pairs(a), y = pairs(b); let same = 0, all = 0; for (const n of x.values()) all += n; for (const n of y.values()) all += n; for (const [k, n] of x) same += 2 * Math.min(n, y.get(k) ?? 0); return all ? same / all : 0; };

describe("RR-493 · the guides are not copies of each other", () => {
  it("the measure sees a copy: the same page with another profession's name", () => { const w = words("oet-for-dentists.html"); expect(alike(w, w.map((x) => (x === "dentists" ? "pharmacists" : x)))).toBeGreaterThan(0.75); });
  it("no two guides share three quarters of their words", () => { const t = guides.map((f) => [f, words(f)] as const), bad: string[] = []; for (let i = 0; i < t.length; i++) for (let j = i + 1; j < t.length; j++) { const v = alike(t[i][1], t[j][1]); if (v >= 0.75) bad.push(`${t[i][0]} and ${t[j][0]}: ${Math.round(v * 100)}%`); } expect(guides.length).toBeGreaterThan(9); expect(bad).toEqual([]); });
  it("each guide's markup holds exactly the questions the page shows, six or more", () => { for (const f of guides) { const h = readFileSync(`${DIR}/${f}`, "utf8"), n = [...h.matchAll(/<details data-need-id=/g)].length, d = [...h.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1])).find((x) => x["@type"] === "FAQPage"); expect(d.mainEntity.length, f).toBe(n); expect(n, f).toBeGreaterThanOrEqual(6); } });
  it("the facts that left the guides stand on the pages they link to", () => { const at = (p: string) => readFileSync(p, "utf8"), pk = at(`${DIR}/oet-pakistan.html`); for (const s of ["45 minutes", "48 hours", "passport", "two days before", "Lahore", "IELTS"]) expect(pk, s).toContain(s); expect(at("visibility-pages/oet-exam-price/index.html")).toContain("587"); expect(at("visibility-pages/what-is-oet-the-test-its-fee-and-the-scores-asked/index.html")).toMatch(/20 minutes/); });
});

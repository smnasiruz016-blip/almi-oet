/**
 * RR-493 (owner, 20 Dec 2026: "the 26 OET near-copy pages: make them truly unique or merge them; never delete without listing").
 *
 * The profession guides in public/guides shared 75 to 90 percent of their words: the same answers on fees, results, booking and test day on each. Those answers have
 * their own pages on this site, so here they are MERGED there: the block leaves the page, a link to the shared page takes its place. Each guide
 * gets what only it can say: the letters and role-plays this site's practice really has for that profession (titles read from the seed bank).
 * No page and no address is removed. The country pages in visibility-pages/ are written by AlmiVisibility, so AlmiVisibility handles those. Run:  npx tsx scripts/content/unique-guides-2026-12-20.mts [--write]   (without --write it only reports)
 */
import { readFileSync, writeFileSync } from "node:fs";
import { PROFESSIONS } from "../../src/lib/oet/professions";

const WRITE = process.argv.includes("--write");
const GUIDES: Record<string, [string, keyof typeof PROFESSIONS]> = {
  dentists: ["dentists", "DENTISTRY"], dietitians: ["dietitians", "DIETETICS"], doctors: ["doctors", "MEDICINE"], "occupational-therapists": ["occupational therapists", "OCCUPATIONAL_THERAPY"],
  optometrists: ["optometrists", "OPTOMETRY"], pharmacists: ["pharmacists", "PHARMACY"], physiotherapists: ["physiotherapists", "PHYSIOTHERAPY"], podiatrists: ["podiatrists", "PODIATRY"],
  radiographers: ["radiographers", "RADIOGRAPHY"], veterinarians: ["veterinarians", "VETERINARY_SCIENCE"],
} as Record<string, [string, keyof typeof PROFESSIONS]>;
/** a shared question → the page that answers it for everyone */
const SHARED: [RegExp, string, string][] = [
  [/^How long (do|does it take).*results|^How long is an OET result valid|^For how long are OET Test results valid/i, "/guides/oet-pakistan", "How long results take and stay valid"],
  [/book the OET\?|on OET test day\?|move their OET test to another date/i, "/guides/oet-pakistan", "Booking, changing the date, and ID on test day"],
  [/^How much does (the|an) OET (cost|exam cost)/i, "/oet-exam-price", "What the OET costs"],
  [/^Where can .* take the OET in Pakistan/i, "/guides/oet-pakistan", "Where to take the OET in Pakistan"],
  [/^How does the OET Writing sub-test work/i, "/guides/oet-pakistan", "How the Writing sub-test works"],
  [/^How long is (the OET Speaking sub-test|OET speaking)/i, "/what-is-oet-the-test-its-fee-and-the-scores-asked", "How the Speaking sub-test works"],
  [/^Is the OET harder than IELTS/i, "/guides/oet-pakistan", "OET or IELTS"],
];
const LEAST = 6; // RR-378: a page with fewer answers is not shown to Google; what is added here counts

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const unesc = (s: string) => s.replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
const bank = async (p: keyof typeof PROFESSIONS) => {
  const slug = PROFESSIONS[p].slug.replace(/-/g, "_"), out: { kind: string; title: string }[] = [];
  for (const kind of ["writing", "speaking"]) { const m = (await import(`../seed/gen/${kind}_${slug}.ts`)) as { ITEMS: { title: string; active?: boolean }[] }; for (const i of m.ITEMS) if (i.active !== false) out.push({ kind, title: i.title.replace(/^[^—]+—\s*/, "").trim() }); }
  return out;
};

function merge(file: string, shared: [RegExp, string, string][], own: { summary: string; html: string; text: string }[]) {
  let h = readFileSync(file, "utf8"); if (h.includes("rr493-own-practice")) return console.log(`${file}: done before, left as it is`); const blocks = [...h.matchAll(/<details data-need-id="[^"]*"[^>]*>\s*<summary>([\s\S]*?)<\/summary>[\s\S]*?<\/details>/g)], gone: { q: string; to: string; say: string }[] = [];
  for (const b of blocks) { const q = unesc(b[1].replace(/<[^>]+>/g, "").trim()), s = shared.find(([r]) => r.test(q)); if (s && blocks.length + own.length - gone.length > LEAST) { gone.push({ q, to: s[1], say: s[2] }); h = h.replace(b[0], () => ""); } }
  const questions = new Set(gone.map((g) => g.q));
  h = h.replace(/<li class="card"[^>]*>[\s\S]*?<\/li>/g, (li) => (questions.has(unesc(/<span class="k">([\s\S]*?)<\/span>/.exec(li)?.[1] ?? "")) ? "" : li));
  const links = [...new Map(gone.map((g) => [g.say, g])).values()];
  const also = links.length ? `<p class="also">The same for everyone, on its own page: ${links.map((l) => `<a href="${l.to}">${esc(l.say)}</a>`).join(" · ")}.</p>\n` : "";
  const add = own.map((o, n) => `<details data-need-id="rr493-own-practice-${n + 1}" open>\n<summary>${esc(o.summary)}</summary>\n${o.html}\n</details>\n`).join("") + also;
  const last = h.lastIndexOf("</details>", h.indexOf("</section>", h.indexOf("<h2>Questions and answers</h2>"))); if (last < 0) throw new Error(`${file}: no questions section`); h = `${h.slice(0, last + 10)}\n${add}${h.slice(last + 10)}`;
  let left = 0; h = h.replace(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g, (all, j) => { const d = JSON.parse(j); if (d["@type"] !== "FAQPage") return all; d.mainEntity = d.mainEntity.filter((e: { name: string }) => !questions.has(unesc(e.name))); for (const o of own) d.mainEntity.push({ "@type": "Question", name: o.summary, acceptedAnswer: { "@type": "Answer", text: o.text } }); left = d.mainEntity.length; return `<script type="application/ld+json">${JSON.stringify(d).replace(/</g, "\\u003c")}</script>`; });
  const visible = [...h.matchAll(/<details data-need-id=/g)].length; h = h.replace(/\b\d+ questions answered below/, `${visible} questions answered below`);
  if (gone.length && WRITE) writeFileSync(file, h); console.log(`${file}: ${blocks.length} answers → ${visible} (FAQ markup ${left}); merged: ${gone.map((g) => `${g.q} → ${g.to}`).join("; ") || "nothing"}`)
}

for (const [slug, [who, key]] of Object.entries(GUIDES)) {
  const items = await bank(key), w = items.filter((i) => i.kind === "writing").slice(0, 10).map((i) => i.title), s = items.filter((i) => i.kind === "speaking").slice(0, 10).map((i) => i.title); if (w.length < 3 || s.length < 3) throw new Error(`${slug}: too few practice titles`);
  const list = (x: string[]) => `<ul>${x.map((y) => `<li>${esc(y)}</li>`).join("")}</ul>`, label = PROFESSIONS[key].label, open = `<p>It is AlmiOET's own practice, not OET's. <a href="/practice/${PROFESSIONS[key].slug}">Open the ${esc(label)} practice</a>.</p>`;
  merge(`public/guides/oet-for-${slug}.html`, SHARED, [
    { summary: `Which letters do ${who} practise on AlmiOET?`, html: `<p>Letters from case notes set in ${esc(label.toLowerCase())}, such as:</p>\n${list(w)}\n${open}`, text: `Letters from case notes such as: ${w.join("; ")}. It is AlmiOET's own practice, not OET's.` },
    { summary: `Which role-plays do ${who} practise for OET Speaking?`, html: `<p>Conversations with a patient, client, owner or carer, such as:</p>\n${list(s)}\n${open}`, text: `Role-plays such as: ${s.join("; ")}. It is AlmiOET's own practice, not OET's.` },
  ]);
}

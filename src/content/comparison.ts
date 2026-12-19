/**
 * THE HOME-PAGE COMPARISON — owner GREEN, 31 Oct 2026 (named providers).
 *
 * 🔴 EVERY OTHER PROVIDER'S CELL IS WHAT THEIR OWN PAGE SAYS. Each cell carries the page it was read on and the day (`read`). Nothing is guessed: where their page does not
 * clearly say it, the cell is NOT_STATED. The quotes behind each cell are in the owner's file
 * Desktop\oet test\Comparison_Sources_2026-10-31.md; the December re-check is _handoffs/factory/AlmiOET/OET_market_comparison_2026-12.md
 * (RR-472: both prices opened in a browser on 19 Dec 2026). Re-check monthly: `npm run check:comparison` prints every URL below.
 * Facts only — no judging words about anyone (gate:claims refuses "guarantee" and a missing or stale date here).
 *
 * 🔴 ALMIOET'S OWN COLUMN IS NOT TYPED HERE. Counts come from the live bank at render time (liveCounts — the same query as the home
 * page's counts line); the explanation coverage is declared below and gate:claims re-counts it from the seed and refuses a mismatch.
 */

/** gate:claims and gate:rr472 refuse the section when any cell was read longer ago than this. */
export const MAX_AGE_DAYS = 62;

export const NOT_STATED = "Not stated";

export type RowKey = "price" | "tests" | "professions" | "writing" | "speaking" | "explanations" | "feedback";

export const ROWS: { key: RowKey; label: string }[] = [
  { key: "price", label: "Price" },
  { key: "tests", label: "Full tests and mocks" },
  { key: "professions", label: "Professions" },
  { key: "writing", label: "Writing model answers" },
  { key: "speaking", label: "Speaking practice" },
  { key: "explanations", label: "Answer explanations" },
  { key: "feedback", label: "Feedback" },
];

/** Where a cell was read, and the day. */
export type Read = { url: string; on: string };
export type Provider = { id: string; name: string; sources: string[]; cells: Record<RowKey, string>; read: Record<RowKey, Read> };

const readOn = (on: string, urls: Record<RowKey, string>): Record<RowKey, Read> =>
  Object.fromEntries(Object.entries(urls).map(([k, url]) => [k, { url, on }])) as Record<RowKey, Read>;

export const PROVIDERS: Provider[] = [
  {
    id: "benchmark",
    name: "Benchmark Education",
    sources: ["https://edubenchmark.com/course/oet", "https://edubenchmark.com/oet-mock-tests"],
    cells: {
      price: "From $79 for 3 months (Essentials); currency not stated",
      tests: "20 full tests in the course packages; 10 mock tests sold separately",
      professions: "Writing and Speaking for 4–5 professions (page varies)",
      writing: "Case notes with sample letters",
      speaking: "Role-play cards with sample recordings; Zoom speaking test with a teacher (Pro, Pro Max)",
      explanations: "Listening and Reading answers with explanations",
      feedback: "Teacher marking; written feedback in 24 hours",
    },
    read: readOn("2026-12-18", {
      price: "https://edubenchmark.com/course/oet",
      tests: "https://edubenchmark.com/course/oet",
      professions: "https://edubenchmark.com/course/oet",
      writing: "https://edubenchmark.com/course/oet",
      speaking: "https://edubenchmark.com/course/oet",
      explanations: "https://edubenchmark.com/course/oet",
      feedback: "https://edubenchmark.com/course/oet",
    }),
  },
  {
    id: "e2",
    name: "E2 Language",
    sources: ["https://www.e2language.com/en/oet"],
    cells: {
      price: "From 75.90 USD (Express)",
      tests: "Not stated (Express+ adds one teacher-graded mock test)",
      professions: "Nursing, medicine and pharmacy courses",
      writing: "Writing samples; sample answers on most practice questions",
      speaking: "Speaking samples; live classes and one-to-one online tutorials",
      explanations: NOT_STATED,
      feedback: "Teacher feedback on Writing and Speaking within 48 hours",
    },
    read: readOn("2026-12-18", {
      price: "https://www.e2language.com/en/oet",
      tests: "https://www.e2language.com/en/oet",
      professions: "https://www.e2language.com/en/oet",
      writing: "https://www.e2language.com/en/oet",
      speaking: "https://www.e2language.com/en/oet",
      explanations: "https://www.e2language.com/en/oet",
      feedback: "https://www.e2language.com/en/oet",
    }),
  },
  {
    id: "cambridge",
    name: "Cambridge OET Trainer (book)",
    sources: [
      "https://shop.cambridge.org/english/product/2700225644",
      "https://cambridge.es/en/catalogue/exams/practice-material/trainers/oet-trainers",
    ],
    cells: {
      price: "US$25.50 including tax (Medicine, print and online; shop price varies by country)",
      tests: "6 practice tests per book",
      professions: "Nursing and Medicine editions",
      writing: NOT_STATED,
      speaking: "Speaking paper in each practice test",
      explanations: "Answer keys with explanations",
      feedback: NOT_STATED,
    },
    read: readOn("2026-12-18", {
      price: "https://shop.cambridge.org/english/product/2700225644",
      tests: "https://shop.cambridge.org/english/product/2700225644",
      professions: "https://cambridge.es/en/catalogue/exams/practice-material/trainers/oet-trainers",
      writing: "https://shop.cambridge.org/english/product/2700225644",
      speaking: "https://shop.cambridge.org/english/product/2700225644",
      explanations: "https://shop.cambridge.org/english/product/2700225644",
      feedback: "https://shop.cambridge.org/english/product/2700225644",
    }),
  },
  {
    id: "oplo",
    name: "Oplo",
    sources: ["https://apps.apple.com/us/app/id6772713510"],
    cells: {
      price: "$24.99/month or $149.99/year (US App Store)",
      tests: NOT_STATED,
      professions: "Nurses, midwives and doctors",
      writing: "Model answer with Writing practice",
      speaking: "Patient and colleague role-plays",
      explanations: "Listening explanations; Reading rationales",
      feedback: "AI feedback; Listening and Reading marked instantly",
    },
    read: readOn("2026-12-18", {
      price: "https://apps.apple.com/us/app/id6772713510",
      tests: "https://apps.apple.com/us/app/id6772713510",
      professions: "https://apps.apple.com/us/app/id6772713510",
      writing: "https://apps.apple.com/us/app/id6772713510",
      speaking: "https://apps.apple.com/us/app/id6772713510",
      explanations: "https://apps.apple.com/us/app/id6772713510",
      feedback: "https://apps.apple.com/us/app/id6772713510",
    }),
  },
];

/** The day the section prints: the OLDEST reading in it, so one old cell can never hide behind newer ones. */
export const CHECKED_ON = PROVIDERS.flatMap((p) => ROWS.map((r) => p.read[r.key].on)).sort()[0];

/** Listening and Reading questions with an explanation (payload.explanations[id].why, the way the review screen reads them), counted
 *  over the SERVED items (seed minus scripts/retire). gate:claims re-counts and refuses a mismatch, so this line cannot
 *  outlive the bank it describes. 31 Oct 2026: the first count (1,943 of 2,384) included 46 retired items no learner is ever given. */
export const EXPLAINED = { explained: 1943, questions: 1943 } as const;

export const DISCLAIMER = (on: string) =>
  `Information from each provider's public website, checked ${on}. Names are trademarks of their owners; AlmiOET is not affiliated with them.`;

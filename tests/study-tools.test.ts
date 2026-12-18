/** RR-472 · the weekly plan and the flashcards: the rules behind the two screens, with hand-typed expectations. */
import { describe, expect, it } from "vitest";
import { buildStudyPlan, daysUntil, parseExamDate, shareOut, weekStart } from "@/lib/oet/study-plan";
import { buildRound, nextReview, reviewable, type ReviewState } from "@/lib/oet/vocab-review";
import { VOCABULARY } from "@/lib/oet/vocabulary";

const now = new Date("2026-12-19T10:00:00Z"); // a Saturday
const none = { LISTENING: 0, READING: 0, WRITING: 0, SPEAKING: 0 };
const plan = (examDate: string, estimates: Record<"LISTENING" | "READING" | "WRITING" | "SPEAKING", number | null>) =>
  buildStudyPlan({ examDate: new Date(`${examDate}T00:00:00Z`), target: "B", now, estimates, doneThisWeek: none, mocksThisWeek: 0 });

describe("study plan", () => {
  it("counts whole days, whatever the time of day", () => {
    expect(daysUntil(new Date("2027-02-14T00:00:00Z"), now)).toBe(57);
    expect(daysUntil(new Date("2026-12-19T00:00:00Z"), new Date("2026-12-19T23:59:00Z"))).toBe(0);
  });

  it("the week starts on Monday", () => {
    expect(weekStart(now).toISOString()).toBe("2026-12-14T00:00:00.000Z");
    expect(weekStart(new Date("2026-12-14T00:00:00Z")).toISOString()).toBe("2026-12-14T00:00:00.000Z");
    expect(weekStart(new Date("2026-12-13T23:59:59Z")).toISOString()).toBe("2026-12-07T00:00:00.000Z");
  });

  it("refuses a date that is not a real future day", () => {
    for (const bad of ["", "2026-12-19", "2026-01-01", "2027-02-30", "2029-06-01", "14/02/2027"]) expect(parseExamDate(bad, now), bad).toBeNull();
    expect(parseExamDate("2027-02-14", now)?.toISOString()).toBe("2027-02-14T00:00:00.000Z");
  });

  it("🔴 gives the weakest sub-test the most work, and every sub-test some", () => {
    const p = plan("2027-02-01", { LISTENING: 400, READING: 360, WRITING: 250, SPEAKING: 330 });
    expect(p.rows[0].subTest).toBe("WRITING");
    expect(p.rows[0].gap).toBe(100);
    const n = Object.fromEntries(p.rows.map((r) => [r.subTest, r.sessions]));
    expect(n.WRITING).toBeGreaterThan(n.SPEAKING);
    expect(n.SPEAKING).toBeGreaterThanOrEqual(n.LISTENING);
    expect(Math.min(...Object.values(n))).toBeGreaterThanOrEqual(1);
    expect(p.rows.reduce((a, r) => a + r.sessions, 0)).toBe(12);
  });

  it("changes when the results change", () => {
    const before = plan("2027-02-01", { LISTENING: 250, READING: 400, WRITING: 400, SPEAKING: 400 });
    const after = plan("2027-02-01", { LISTENING: 400, READING: 250, WRITING: 400, SPEAKING: 400 });
    expect(before.rows[0].subTest).toBe("LISTENING");
    expect(after.rows[0].subTest).toBe("READING");
  });

  it("an unpractised sub-test is work to do, not a zero score", () => {
    const p = plan("2027-02-01", { LISTENING: null, READING: 400, WRITING: 400, SPEAKING: 400 });
    expect(p.rows[0]).toMatchObject({ subTest: "LISTENING", estimate: null, gap: null });
    expect(p.rows[0].why).toMatch(/Not practised yet/);
  });

  it("no new mock in the last days", () => {
    const e = { LISTENING: 400, READING: 400, WRITING: 400, SPEAKING: 400 };
    expect(plan("2026-12-21", e).mocks).toBe(0);
    expect(plan("2027-01-10", e).mocks).toBe(1);
  });

  it("shares always add up", () => {
    for (const total of [4, 10, 12, 14]) expect(shareOut(total, [1, 3, 2.2, 7]).reduce((a, b) => a + b, 0)).toBe(total);
  });
});

describe("flashcards", () => {
  const days = (s: ReviewState) => (s.dueAt.getTime() - now.getTime()) / 86_400_000;

  it("a known word rests longer each time: 1, 3, 7, 14, 30, 30 days", () => {
    let s: ReviewState | null = null;
    const rests: number[] = [];
    for (let i = 0; i < 6; i++) rests.push(days((s = nextReview(s, true, now))));
    expect(rests).toEqual([1, 3, 7, 14, 30, 30]);
  });

  it("🔴 a missed word returns in ten minutes and stays a mistake until it is known twice running", () => {
    const missed = nextReview({ box: 4, reviews: 5, lapses: 0, missed: false, dueAt: now }, false, now);
    expect(missed).toMatchObject({ box: 0, lapses: 1, missed: true });
    expect(missed.dueAt.getTime() - now.getTime()).toBe(600_000);
    const once = nextReview(missed, true, now);
    expect(once.missed).toBe(true);
    expect(nextReview(once, true, now).missed).toBe(false);
    expect(nextReview(once, false, now).missed).toBe(true);
  });

  it("a round is what is due, oldest first, then new words", () => {
    const bank = VOCABULARY.NURSING!;
    const at = (ms: number, missed = false): ReviewState => ({ box: 1, reviews: 1, lapses: 0, missed, dueAt: new Date(now.getTime() + ms) });
    const states = new Map([[bank[5].term, at(-1000)], [bank[6].term, at(-5000)], [bank[7].term, at(99999, true)]]);
    const r = buildRound(bank, states, now);
    expect(r.cards.slice(0, 2).map((c) => c.term)).toEqual([bank[6].term, bank[5].term]);
    expect(r.cards).toHaveLength(12);
    expect(r.cards.some((c) => c.term === bank[7].term)).toBe(false);
    expect(buildRound(bank, states, now, true).cards.map((c) => c.term)).toEqual([bank[7].term]);
  });

  it("without a plan the cards are the sample the page already shows", () => {
    const bank = VOCABULARY.NURSING!;
    expect(reviewable(bank, true)).toHaveLength(bank.length);
    expect(reviewable(bank, false)).toHaveLength(16);
  });
});

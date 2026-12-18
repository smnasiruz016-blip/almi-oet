/**
 * RR-472 · the new screens, opened by a learner on a phone (430 px): the patient speaks turn by turn and only after the learner,
 * the study plan is made and changed, a vocabulary card is missed and comes back as a mistake.
 *
 * The recordings here are silent stand-ins of the real length (scripts/e2e/audio-fixture.mts).
 */
import { readFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { test, expect, type Page } from "@playwright/test";

type AiWalk = { taskSlug: string; professionSlug: string; title: string };
const fixture = JSON.parse(readFileSync(process.env.E2E_FIXTURE_FILE!, "utf8")) as { email: string; password: string; speaking: AiWalk };
const SHOTS = join(process.cwd(), "docs", "e2e");
mkdirSync(SHOTS, { recursive: true });

const noSideScroll = async (page: Page, what: string) =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), `${what} scrolls sideways at 430px`).toBeLessThanOrEqual(0);

test.beforeEach(async ({ page }) => {
  await page.goto("/login");
  await page.fill('input[name="email"]', fixture.email);
  await page.fill('input[name="password"]', fixture.password);
  await Promise.all([page.waitForURL((u) => !u.pathname.startsWith("/login")), page.click('button[type="submit"]')]);
  await page.setViewportSize({ width: 430, height: 900 });
});

test("the patient's recordings are served to the learner who owns the card, in order, and to nobody else", async ({ page, browser }) => {
  await page.goto(`/practice/${fixture.speaking.professionSlug}/${fixture.speaking.taskSlug}`);
  await page.getByTestId("exercise-row").first().getByTestId("exercise-start").click();
  await page.waitForURL(/\/practice\/session\//);
  await expect(page.getByTestId("speaking-card")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("patient-voice"), "the patient must not speak before the learner starts").toHaveCount(0);

  await page.getByTestId("skip-preparation").click();
  await page.getByTestId("type-transcript-instead").click();
  const patient = page.getByTestId("patient-voice");
  await expect(patient).toBeVisible();
  await noSideScroll(page, "The role-play");

  const reply = (n: number) => page.waitForResponse((r) => new RegExp(`/api/oet/patient-line/[^/]+/${n}$`).test(r.url()), { timeout: 60_000 });
  const first = reply(1);
  const second = reply(2); // fetched early, while the learner answers reply 1, so it starts at once
  await page.getByTestId("patient-next").click();
  const one = await first;
  expect([200, 206]).toContain(one.status());
  await expect(patient).toHaveAttribute("data-heard", "1");
  await page.screenshot({ path: join(SHOTS, "60-patient-voice-430.png") });

  const stranger = await browser.newContext();
  const refused = await stranger.request.get(one.url());
  expect(refused.status(), "a visitor who is not signed in got the patient's recording").toBe(401);
  await stranger.close();

  await expect(page.getByTestId("patient-next")).toBeEnabled({ timeout: 30_000 });
  await page.getByTestId("patient-next").click();
  expect([200, 206]).toContain((await second).status());
  await expect(patient).toHaveAttribute("data-heard", "2");
  await expect(page.getByText("could not be played")).toHaveCount(0);
});

test("a study plan: a date and a grade in, this week's work and the days left out", async ({ page }) => {
  await page.goto("/plan");
  const in60 = new Date(Date.now() + 60 * 86_400_000).toISOString().slice(0, 10);
  await page.fill('input[name="examDate"]', in60);
  await page.selectOption('select[name="targetGrade"]', "A");
  await page.getByRole("button", { name: "Make my plan" }).click();
  await expect(page.getByTestId("days-left")).toHaveText("60");
  await expect(page.getByTestId("plan-row")).toHaveCount(4);
  await noSideScroll(page, "The study plan");
  await page.screenshot({ path: join(SHOTS, "61-study-plan-430.png"), fullPage: true });

  await page.goto("/progress");
  await expect(page.getByTestId("progress-plan")).toContainText("60 days to your exam");
  await noSideScroll(page, "My Progress");
});

test("flashcards: a missed word is on the mistakes list", async ({ page }) => {
  await page.goto("/vocabulary/nursing/cards");
  await expect(page.getByTestId("flashcard")).toBeVisible();
  await expect(page.getByTestId("card-back")).toHaveCount(0);
  await page.getByTestId("show-answer").click();
  await expect(page.getByTestId("card-back")).toBeVisible();
  await noSideScroll(page, "The flashcard");
  await page.screenshot({ path: join(SHOTS, "62-flashcard-430.png") });
  await page.getByTestId("missed").click();
  await expect(page.getByText("Card 2 of")).toBeVisible();
  await page.goto("/vocabulary/nursing/cards?show=mistakes");
  await expect(page.getByTestId("mistakes-list").locator("li")).toHaveCount(1);
});

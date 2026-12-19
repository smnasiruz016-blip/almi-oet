/**
 * INSERT THE PATIENT SCRIPTS (RR-472) — one OetPatientScript row per role-play card. CREATE-ONLY: a card that already has a
 * row is reported and left as it is, even when its content differs.
 *
 *   npx tsx scripts/content/insert-patient-scripts.ts                          DRY RUN (default)
 *   ALLOW_PROD_WRITE=1 npx tsx scripts/content/insert-patient-scripts.ts --confirm
 *
 * REFUSES before any write: a script out of shape, a card that is not exactly one SPEAKING_ROLEPLAY row in the database, and
 * a count other than 480. After writing, every row is read back and compared by content.
 */
import "../load-env.mjs";
import { isDeepStrictEqual } from "node:util";
import { Prisma, PrismaClient } from "@prisma/client";
import { PATIENT_SCRIPTS } from "../seed/patient-scripts";
import { patientScriptSchema } from "../../src/lib/oet/patient-script";
import { requireProdWrite } from "../prod-write-guard";

const CONFIRM = process.argv.includes("--confirm");
const prisma = new PrismaClient();

async function main() {
  const all = Object.entries(PATIENT_SCRIPTS);
  const stops: string[] = [];
  if (all.length !== 480) stops.push(`${all.length} scripts, expected 480`);
  for (const [slug, s] of all) if (!patientScriptSchema.safeParse(s).success) stops.push(`${slug}: out of shape`);
  const cards = await prisma.oetItem.findMany({ where: { taskType: "SPEAKING_ROLEPLAY" }, select: { slug: true } });
  const count = new Map<string, number>();
  for (const c of cards) count.set(c.slug ?? "", (count.get(c.slug ?? "") ?? 0) + 1);
  for (const [slug] of all) if (count.get(slug) !== 1) stops.push(`${slug}: ${count.get(slug) ?? 0} card(s) in the database`);
  if (stops.length) {
    console.error(`[patients] REFUSING, ${stops.length} stop(s):\n  ${stops.slice(0, 30).join("\n  ")}`);
    process.exit(1);
  }
  const rows = await prisma.oetPatientScript.findMany().catch((e: { code?: string }) => {
    if (e.code !== "P2021" || CONFIRM) throw e;
    console.log("[patients] the table is not there yet (migration 8): counting as empty");
    return [];
  });
  const have = new Map(rows.map((r) => [r.itemSlug, r]));
  const todo = all.filter(([slug]) => !have.has(slug));
  console.log(`[patients] cards ${cards.length}; scripts ${all.length} (${all.reduce((a, [, s]) => a + s.lines.length, 0)} lines); already there ${have.size}; to insert ${todo.length} (${todo.reduce((a, [, s]) => a + s.lines.length, 0)} lines)`);
  if (!CONFIRM) { console.log("[patients] dry run: NOTHING WRITTEN"); return; }
  requireProdWrite("scripts/content/insert-patient-scripts.ts");
  const res = await prisma.oetPatientScript.createMany({
    data: todo.map(([itemSlug, s]) => ({ itemSlug, voice: s.voice, childVoice: s.childVoice ?? Prisma.DbNull, lines: s.lines })),
    skipDuplicates: true,
  });
  const back = new Map((await prisma.oetPatientScript.findMany()).map((r) => [r.itemSlug, r]));
  const differ = todo.filter(([slug, s]) => {
    const r = back.get(slug);
    return !r || !isDeepStrictEqual({ voice: r.voice, childVoice: r.childVoice, lines: r.lines }, { voice: s.voice, childVoice: s.childVoice ?? null, lines: s.lines });
  });
  console.log(`[patients] inserted ${res.count}; read back ${back.size}; ${differ.length} differ`);
  if (res.count !== todo.length || differ.length) process.exit(1);
}
main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); }).finally(() => prisma.$disconnect());

/** Read-only: every OetItem row to one local file, before a content write. No learner table is read.
 *    npx tsx scripts/content/backup-items.mts C:/path/outside/the/repo.json */
import "../load-env.mjs";
import { writeFileSync } from "node:fs";
import { PrismaClient } from "@prisma/client";

const out = process.argv[2];
if (!out) throw new Error("name the file to write");
const prisma = new PrismaClient();
const items = await prisma.oetItem.findMany({ orderBy: { id: "asc" } });
writeFileSync(out, JSON.stringify(items));
console.log(`[backup] ${items.length} item(s) written to ${out}; with a form: ${items.filter((i) => i.form).length}`);
await prisma.$disconnect();

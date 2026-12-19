// The 48 non-referral letter tasks of December 2026 (4 per profession: discharge, transfer, advice, update, request), each
// with its model letter and criterion notes in the payload. Built by _build_pack_dec2026.mts from the verified pack; to
// change an item, change the pack and re-run the builder.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Prisma } from "@prisma/client";
import type { ModelLetter } from "../../../src/lib/oet/tasks/writing-letter";

export const ITEMS: Prisma.OetItemCreateManyInput[] = JSON.parse(
  readFileSync(join(process.cwd(), "scripts", "seed", "gen", "writing_dec.json"), "utf8"),
);

export const MODEL_LETTERS_DEC: Record<string, ModelLetter> = Object.fromEntries(
  ITEMS.map((i) => [i.slug as string, (i.payload as unknown as { modelLetter: ModelLetter }).modelLetter]),
);

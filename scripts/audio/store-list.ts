import { list } from "@vercel/blob";
import { AUDIO_PREFIX } from "../../src/lib/oet/audio";

/** Every recording in the store: pathname → size in bytes. */
export async function storedFiles(): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  let cursor: string | undefined;
  do {
    const page = await list({ prefix: AUDIO_PREFIX, limit: 1000, cursor });
    for (const b of page.blobs) out.set(b.pathname, b.size);
    cursor = page.hasMore ? page.cursor : undefined;
  } while (cursor);
  return out;
}

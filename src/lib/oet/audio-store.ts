// RR-472 · Where a rendered clip is read from: the PRIVATE Vercel Blob store almi-oet-audio (BLOB_READ_WRITE_TOKEN).
//
// The store is private because these files are paid content: the browser never sees a Blob address, only our own routes,
// which check the owner, the plan and the one-pass rule first. The files used to ship inside the function (141 MB against
// Vercel's 250 MB limit); that left no room for the patient's 4,862 lines.
//
// A clip that is not in the store is null, and the route answers 503. Nothing is ever synthesised at request time.
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { get } from "@vercel/blob";
import { audioPath } from "@/lib/oet/audio";

/** An <audio> element asks for one file in several ranges. Keeping the last few whole files means one read of the store,
 *  not one per range. Keys are content hashes, so a kept file can never be out of date. */
const KEEP = 12;
const recent = new Map<string, Buffer>();

function remember(key: string, file: Buffer): Buffer {
  recent.delete(key);
  recent.set(key, file);
  if (recent.size > KEEP) recent.delete(recent.keys().next().value as string);
  return file;
}

export async function storedClip(key: string): Promise<Buffer | null> {
  const kept = recent.get(key);
  if (kept) return remember(key, kept);

  // The end-to-end walk has no network and no token: it reads a folder instead. Never on Vercel.
  const local = process.env.OET_AUDIO_DIR;
  if (local && !process.env.VERCEL) {
    try {
      return remember(key, await readFile(join(/*turbopackIgnore: true*/ local, `${key}.mp3`)));
    } catch {
      return null;
    }
  }

  try {
    const found = await get(audioPath(key), { access: "private" });
    if (!found || found.statusCode !== 200) return null;
    return remember(key, Buffer.from(await new Response(found.stream).arrayBuffer()));
  } catch (e) {
    console.error(`[oet.audio] store read failed for ${key}: ${e instanceof Error ? e.name : "error"}`);
    return null;
  }
}

// RR-472 · Put every rendered clip in the PRIVATE Blob store. Create-only: a key names its own bytes, so a file already there
// is never written again, and nothing is ever deleted here.
//
//   BLOB_READ_WRITE_TOKEN=… npm run audio:upload            dry run: what would go
//   BLOB_READ_WRITE_TOKEN=… npm run audio:upload -- --confirm
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { put } from "@vercel/blob";
import { audioPath } from "../../src/lib/oet/audio";
import { storedFiles } from "./store-list";

const { files } = JSON.parse(readFileSync("audio/manifest.json", "utf8")) as { files: Record<string, { bytes: number; sha256: string }> };
const there = await storedFiles();
const todo = Object.entries(files).filter(([key]) => !there.has(audioPath(key)));
const mib = todo.reduce((a, [, f]) => a + f.bytes, 0) / 1048576;
console.log(`[upload] manifest ${Object.keys(files).length}, in the store ${there.size}, to upload ${todo.length} (${mib.toFixed(1)} MiB)`);
if (!process.argv.includes("--confirm")) {
  console.log("[upload] dry run: nothing uploaded");
  process.exit(0);
}

let done = 0;
const failed: string[] = [];
const queue = [...todo];
async function worker() {
  for (let next = queue.pop(); next; next = queue.pop()) {
    const [key, f] = next;
    const body = readFileSync(`.audio/clips/${key}.mp3`);
    // Only the bytes the manifest describes may go.
    if (createHash("sha256").update(body).digest("hex") !== f.sha256) { failed.push(`${key}: the local file is not the one in the manifest`); continue; }
    for (let attempt = 1; ; attempt++) {
      try {
        await put(audioPath(key), body, { access: "private", addRandomSuffix: false, allowOverwrite: false, contentType: "audio/mpeg", cacheControlMaxAge: 31536000 });
        if (++done % 250 === 0) console.log(`[upload] ${done}/${todo.length}`);
        break;
      } catch (e) {
        const msg = e instanceof Error ? e.message : "error";
        if (/already exists/i.test(msg)) { done++; break; }
        if (attempt === 4) { failed.push(`${key}: ${msg.slice(0, 120)}`); break; }
        await new Promise((r) => setTimeout(r, attempt * 2000));
      }
    }
  }
}
await Promise.all(Array.from({ length: 12 }, worker));
console.log(`[upload] uploaded ${done} of ${todo.length}; failed ${failed.length}${failed.length ? `\n  ${failed.slice(0, 20).join("\n  ")}` : ""}`);
process.exit(failed.length ? 1 : 0);

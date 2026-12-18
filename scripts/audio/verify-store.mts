// RR-472 · Does every recording the product can ask for really come back from the store? Reads only.
//
//   BLOB_READ_WRITE_TOKEN=… npm run audio:verify-store             every file: present, and the size the manifest records
//   BLOB_READ_WRITE_TOKEN=… npm run audio:verify-store -- --full   also downloads every file through the product's own
//                                                                  reader (audio-store.ts) and compares its sha256
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { audioPath, clipKey } from "../../src/lib/oet/audio";
import { storedClip } from "../../src/lib/oet/audio-store";
import { allClips } from "./clips";
import { storedFiles } from "./store-list";

const { files } = JSON.parse(readFileSync("audio/manifest.json", "utf8")) as { files: Record<string, { bytes: number; sha256: string }> };
const there = await storedFiles();
const wanted = [...new Set(allClips().map((c) => clipKey(c.segments)))];
const bad: string[] = [];
for (const key of wanted) {
  if (!files[key]) bad.push(`${key}: not in the manifest`);
  else if (!there.has(audioPath(key))) bad.push(`${key}: not in the store`);
  else if (there.get(audioPath(key)) !== files[key].bytes) bad.push(`${key}: ${there.get(audioPath(key))} bytes in the store, ${files[key].bytes} expected`);
}
let read = 0;
if (process.argv.includes("--full") && bad.length === 0) {
  const queue = [...wanted];
  await Promise.all(Array.from({ length: 12 }, async () => {
    for (let key = queue.pop(); key; key = queue.pop()) {
      let buf = await storedClip(key);
      if (!buf) buf = await storedClip(key); // one retry: the network, not the store
      if (!buf) bad.push(`${key}: the product's reader got nothing`);
      else if (createHash("sha256").update(buf).digest("hex") !== files[key].sha256) bad.push(`${key}: different bytes`);
      if (++read % 500 === 0) console.log(`[verify] ${read}/${wanted.length}`);
    }
  }));
}
console.log(`[verify] wanted ${wanted.length}, in the store ${there.size}, read back ${read}, problems ${bad.length}`);
if (bad.length) { console.error(`  ${bad.slice(0, 20).join("\n  ")}`); process.exit(1); }

// RR-472 · Stand-in recordings for the browser walk: silent MP3 files, each exactly as long as the real one audio/manifest.json
// records. The walk proves the player, the route and the length; that the real files have sound is gate:audio's job (A4), and
// that the store holds them is scripts/audio/verify-store.mts's.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const FRAME_BYTES = 144; // 24 ms at 48 kbps
const SILENT_FRAME = Buffer.concat([Buffer.from("fff364c4", "hex"), Buffer.alloc(FRAME_BYTES - 4)]);

export function writeAudioFixture(dir: string): string {
  mkdirSync(dir, { recursive: true });
  const { files } = JSON.parse(readFileSync("audio/manifest.json", "utf8")) as { files: Record<string, { kind: string; bytes: number }> };
  let n = 0;
  for (const [key, f] of Object.entries(files)) {
    if (f.kind === "model") continue; // no walk plays one
    writeFileSync(join(dir, `${key}.mp3`), Buffer.alloc(f.bytes, SILENT_FRAME));
    n++;
  }
  if (n === 0) throw new Error("[e2e] the audio manifest names no recording");
  console.log(`[e2e] wrote ${n} stand-in recording(s)`);
  return dir;
}

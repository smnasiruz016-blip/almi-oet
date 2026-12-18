// RR-472 · WHAT AUDIO MUST EXIST, computed from the content with the same functions the runtime routes use.
//
//   npm run audio:plan       writes .audio/plan.json for the renderer
//   npm run audio:manifest   after rendering: measures every clip and writes audio/manifest.json
//
// The manifest is the committed record (key → kind, bytes, seconds, sha256). gate:audio reads it with no network, and
// scripts/audio/upload.mts and scripts/audio/verify-store.mts hold the Blob store to it.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { allClips } from "./clips";
import { probeMp3 } from "./mp3-probe";
import { AUDIO_FORMAT, TURN_GAP_FRAMES, clipKey } from "../../src/lib/oet/audio";

const clips = allClips();
const counts: Record<string, number> = {};
for (const c of clips) counts[c.kind] = (counts[c.kind] ?? 0) + 1;

if (process.argv.includes("--manifest")) {
  const files: Record<string, { kind: string; bytes: number; seconds: number; sha256: string; quiet: number }> = {};
  for (const c of clips) {
    const key = clipKey(c.segments);
    if (files[key]) continue;
    const buf = readFileSync(`.audio/clips/${key}.mp3`);
    const p = probeMp3(buf);
    if (p.junkBytes || !p.frames) throw new Error(`${key} (${c.label}) is not clean MP3`);
    files[key] = { kind: c.kind, bytes: buf.length, seconds: p.seconds, sha256: createHash("sha256").update(buf).digest("hex"), quiet: Number(p.quietShare.toFixed(3)) };
  }
  mkdirSync("audio", { recursive: true });
  const lines = Object.keys(files).sort().map((k) => `  ${JSON.stringify(k)}: ${JSON.stringify(files[k])}`);
  writeFileSync("audio/manifest.json", `{\n "engine": "edge", "format": ${JSON.stringify(AUDIO_FORMAT)},\n "files": {\n${lines.join(",\n")}\n }\n}\n`, "utf8");
  const all = Object.values(files);
  console.log(`manifest: ${all.length} file(s), ${(all.reduce((a, f) => a + f.bytes, 0) / 1048576).toFixed(1)} MiB, ${(all.reduce((a, f) => a + f.seconds, 0) / 3600).toFixed(1)} h`, counts);
} else {
  mkdirSync(".audio", { recursive: true });
  writeFileSync(
    ".audio/plan.json",
    JSON.stringify({ gapFrames: TURN_GAP_FRAMES, clips: clips.map((c) => ({ key: clipKey(c.segments), kind: c.kind, label: c.label, segments: c.segments.map((s) => [s.voice, s.rate, s.pitch, s.text]) })) }),
    "utf8",
  );
  console.log("planned:", counts, "stretches:", clips.reduce((a, c) => a + c.segments.length, 0));
}

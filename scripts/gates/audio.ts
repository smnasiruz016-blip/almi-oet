/**
 * AUDIO GATE — `npm run gate:audio` (exit 1 on any breach). `--red=all` injects each fault and needs the gate to catch it.
 *
 * RR-472 (19 Dec 2026): the files no longer sit in this repo. They are Edge neural voices rendered offline and stored in a
 * private Blob store, and audio/manifest.json is the committed record of every one of them: its content key, its seconds,
 * its share of silent frames, its sha256. The manifest is written by opening each rendered file (scripts/audio/plan.mts),
 * and scripts/audio/verify-store.mts proves the store holds exactly those bytes. So this gate needs no network, and it
 * still reads what production consumes: the key is computed from the content by the same functions the routes call.
 *
 *   A1  every Listening item, every patient line and every model role-play has its rendered file
 *   A2  nothing in the manifest is orphaned: a file no item asks for is stale
 *   A3  the encoding is the one the key promises
 *   A4  no file is a click, and none is silence (1 Sep 2026: a silent file played, ended, and cost a learner the item)
 *   A5  every voice is on Edge's list. Edge does not refuse a retired name: it answers in another voice
 *   A6  nothing SPEAKS a speaker label (3 Sep 2026: 22 live items began by reading "Manager:" aloud)
 *   A7  the audio lasts as long as the exam's own audio lasts
 *   A8  Listening is heard in Australian, British AND American voices, and two speakers never share a voice
 *   A9  no Piper and no runtime text-to-speech anywhere in the product or the audio scripts
 *   A10 no recording sits in the repo again: 141 MB once shipped inside the function, against a 250 MB limit
 *
 * ── A7 · the bands are durations and nothing else ───────────────────────────
 * Timed from one sitting of a real sample paper (Part A n=2, Part B n=6, Part C n=2), widened to the sample's MEAN ±15%,
 * because a min and a max taken from two observations tighten as the sample shrinks. No wording of it was read or kept.
 * Two limbs: (a) the MEAN per part sits inside the band, the claim a sample of two can carry; (b) no SINGLE item lies
 * outside the band's edges by more than a quarter. Every item inside its band would be measuring our spread against a
 * sample too small to describe it. The lever is LISTENING_RATE in src/lib/oet/audio.ts, never the script.
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { GEN_ITEMS } from "../seed/gen/index";
import { allClips, type Clip } from "../audio/clips";
import { clipKey } from "../../src/lib/oet/audio";
import { accentOf, EDGE_VOICES } from "../../src/lib/oet/edge-voices";

// Hand-typed expectations, never read from src/lib/oet/audio.ts, so a change there cannot redefine "correct".
const EXPECT_FORMAT = "mp3-24khz-48kbps-mono";
const BYTES_PER_SECOND = 6000; // 48 kbit/s, constant
const EXPECT_COUNT = { listening: 204, patient: 4862, model: 480 };
const DURATION_BAND: Record<string, [number, number]> = {
  LISTENING_PART_A: [205, 277],
  LISTENING_PART_B: [54, 72],
  LISTENING_PART_C: [247, 335],
};
const OUTLIER = 0.25;
const MIN_SECONDS = { listening: 30, patient: 0.5, model: 120 };
const MAX_QUIET_SHARE = 0.5;
const MIN_ACCENT_SHARE = 0.2; // of the Listening items, for each of the three main accents
const MAIN_ACCENTS = ["en-AU", "en-GB", "en-US"];

type Entry = { kind: string; bytes: number; seconds: number; sha256: string; quiet: number };
type Item = { taskType: string; title: string; payload: { audioScript?: string; speakers?: { role: string; voice: string }[] } };
type World = { clips: Clip[]; format: string; files: Record<string, Entry>; items: Item[]; sources: { path: string; text: string }[]; repoMp3: string[] };

const LABEL = /^\s*([^\s:][^:\n]{0,39}):\s/;
const isLabel = (s: string | undefined) => Boolean(s && s.trim().split(/\s+/).length <= 4 && !/[.!?,;]/.test(s));

function check(w: World, log = false): string[] {
  const bad: string[] = [];
  const asked = new Set<string>();
  const seconds: Record<string, number[]> = {};
  const accents: Record<string, number> = {};
  let listening = 0;

  for (const [kind, n] of Object.entries(EXPECT_COUNT)) {
    const got = w.clips.filter((c) => c.kind === kind).length;
    if (got < n) bad.push(`A1 ${got} ${kind} clip(s) asked for, expected at least ${n}`);
  }
  if (w.format !== EXPECT_FORMAT) bad.push(`A3 the manifest says ${w.format}, expected ${EXPECT_FORMAT}`);

  for (const c of w.clips) {
    const key = clipKey(c.segments);
    asked.add(key);
    for (const s of c.segments) {
      if (!EDGE_VOICES.has(s.voice)) bad.push(`A5 ${c.label}: ${s.voice} is not on Edge's list`);
      const said = s.text.match(LABEL)?.[1];
      if (c.kind === "listening" && isLabel(said)) bad.push(`A6 ${c.label} SPEAKS the label "${said}:"`);
    }
    if (c.kind === "listening") {
      listening++;
      for (const a of new Set(c.segments.map((s) => accentOf(s.voice)))) accents[a] = (accents[a] ?? 0) + 1;
    }
    const f = w.files[key];
    if (!f) {
      bad.push(`A1 ${c.label} (${c.kind}) has no rendered file ${key} — its words or voice changed after the render. Run audio:plan, audio:render, audio:manifest and the upload`);
      continue;
    }
    if (Math.abs(f.bytes / BYTES_PER_SECOND - f.seconds) > 0.05) bad.push(`A3 ${c.label}: ${f.bytes} bytes is not ${f.seconds}s at 48 kbps`);
    if (f.seconds < MIN_SECONDS[c.kind]) bad.push(`A4 ${c.label}: only ${f.seconds}s of audio`);
    if (f.quiet > MAX_QUIET_SHARE) bad.push(`A4 ${c.label}: ${(f.quiet * 100).toFixed(0)}% silent frames`);
    if (c.kind === "listening") {
      const band = DURATION_BAND[c.taskType!];
      if (!band) bad.push(`A7 ${c.label}: no duration band for ${c.taskType}`);
      else {
        (seconds[c.taskType!] ??= []).push(f.seconds);
        if (f.seconds < band[0] * (1 - OUTLIER) || f.seconds > band[1] * (1 + OUTLIER)) bad.push(`A7 ${c.label} lasts ${f.seconds.toFixed(1)}s, more than a quarter outside ${band[0]}-${band[1]}s`);
      }
    }
  }
  const orphans = Object.keys(w.files).filter((k) => !asked.has(k));
  if (orphans.length) bad.push(`A2 ${orphans.length} file(s) in the manifest belong to no item, e.g. ${orphans[0]}`);

  for (const [part, [lo, hi]] of Object.entries(DURATION_BAND)) {
    const xs = seconds[part] ?? [];
    const mean = xs.reduce((a, b) => a + b, 0) / (xs.length || 1);
    if (log) console.log(`  A7  ${part.padEnd(17)} n=${String(xs.length).padStart(3)}  mean ${mean.toFixed(1)}s  band ${lo}-${hi}s`);
    if (!(mean >= lo && mean <= hi)) bad.push(`A7 ${part}: mean ${mean.toFixed(1)}s over ${xs.length} item(s), band ${lo}-${hi}s`);
  }
  for (const a of MAIN_ACCENTS) {
    const share = (accents[a] ?? 0) / (listening || 1);
    if (log) console.log(`  A8  ${a} is heard in ${accents[a] ?? 0} of ${listening} Listening items (${(share * 100).toFixed(0)}%)`);
    if (share < MIN_ACCENT_SHARE) bad.push(`A8 ${a} is heard in ${(share * 100).toFixed(0)}% of Listening items, floor ${MIN_ACCENT_SHARE * 100}%`);
  }

  // A6b (GAP-056): a name that labels two or more turns and is not a declared speaker is read aloud in another voice.
  for (const i of w.items.filter((x) => x.taskType.startsWith("LISTENING"))) {
    const speakers = i.payload.speakers ?? [];
    const roles = new Set(speakers.map((s) => s.role.toLowerCase()));
    const turns = new Map<string, number>();
    for (const m of String(i.payload.audioScript ?? "").matchAll(/(?:^|[.!?…"”]\s+)([A-Z][\w'’-]*(?: [A-Z][\w'’-]*)?):\s/g)) turns.set(m[1], (turns.get(m[1]) ?? 0) + 1);
    if (speakers.length >= 2) for (const [name, n] of turns) if (n >= 2 && !roles.has(name.toLowerCase())) bad.push(`A6 ${i.title}: "${name}:" labels ${n} turns but is not a declared speaker`);
    const c = w.clips.find((x) => x.kind === "listening" && x.label === i.title);
    if (speakers.length >= 2 && c && new Set(c.segments.map((s) => s.voice)).size < new Set(speakers.map((s) => s.voice)).size) bad.push(`A8 ${i.title}: two speakers share one voice`);
  }

  for (const f of w.sources) {
    const code = f.text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|\s)(\/\/|#).*$/gm, "");
    if (/piper/i.test(code)) bad.push(`A9 ${f.path} still uses Piper`);
    if (f.path.startsWith("src/") && /audio\/speech|tts-1|speechSynthesis|edge[-_]tts/i.test(code)) bad.push(`A9 ${f.path} synthesises speech at runtime`);
  }
  if (w.repoMp3.length) bad.push(`A10 ${w.repoMp3.length} recording(s) in the repo, e.g. ${w.repoMp3[0]}: they belong in the Blob store`);
  return bad;
}

const mp3Under = (d: string): string[] => (existsSync(d) ? (readdirSync(d, { recursive: true }) as string[]).filter((f) => f.endsWith(".mp3")).map((f) => `${d}/${f}`) : []);

function sourcesUnder(dirs: string[]): World["sources"] {
  const out: World["sources"] = [];
  const walk = (d: string) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = `${d}/${e.name}`;
      if (e.isDirectory()) walk(p);
      else if (/\.(ts|tsx|mts|mjs|py)$/.test(e.name)) out.push({ path: p, text: readFileSync(p, "utf8") });
    }
  };
  for (const d of dirs) walk(d);
  return [...out, { path: "package.json", text: readFileSync("package.json", "utf8") }];
}

const manifestPath = join(process.cwd(), "audio", "manifest.json");
if (!existsSync(manifestPath)) {
  console.error("[gate:audio] audio/manifest.json is missing: nothing proves any file was rendered.");
  process.exit(1);
}
const manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as { format: string; files: Record<string, Entry> };
const real: World = {
  clips: allClips(),
  format: manifest.format,
  files: manifest.files,
  items: GEN_ITEMS as unknown as Item[],
  sources: sourcesUnder(["src", "scripts/audio"]),
  repoMp3: [...mp3Under("audio"), ...mp3Under("public")],
};

const bad = check(real, true);
const secs = Object.values(real.files).reduce((a, f) => a + f.seconds, 0);
console.log(`[gate:audio] ${real.clips.length} clip(s) asked for, ${Object.keys(real.files).length} distinct file(s) recorded, ${(secs / 3600).toFixed(1)} h`);
if (bad.length) {
  console.error(`\n[gate:audio] ${bad.length} breach(es):\n  ${bad.slice(0, 40).join("\n  ")}\n[gate:audio] BUILD BLOCKED.`);
  process.exit(1);
}
console.log("[gate:audio] all clear");

if (process.argv.includes("--red=all")) {
  const first = (k: Clip["kind"]) => real.clips.find((c) => c.kind === k)!;
  const without = (k: Clip["kind"]) => Object.fromEntries(Object.entries(real.files).filter(([key]) => key !== clipKey(first(k).segments)));
  const patch = (k: Clip["kind"], e: Partial<Entry>) => ({ ...real.files, [clipKey(first(k).segments)]: { ...real.files[clipKey(first(k).segments)], ...e } });
  const mapVoices = (fn: (v: string) => string) => real.clips.map((c) => (c.kind === "listening" ? { ...c, segments: c.segments.map((s) => ({ ...s, voice: fn(s.voice) })) } : c));
  const faults: [string, string, World][] = [
    ["a Listening file is missing", "A1", { ...real, files: without("listening") }],
    ["a patient line is missing", "A1", { ...real, files: without("patient") }],
    ["a model role-play is missing", "A1", { ...real, files: without("model") }],
    ["a file belongs to nobody", "A2", { ...real, files: { ...real.files, ffffffffffffffffffffffff: Object.values(real.files)[0] } }],
    ["another encoding", "A3", { ...real, format: "mp3-22khz-40kbps-mono" }],
    ["a truncated patient line", "A4", { ...real, files: patch("patient", { seconds: 0.1, bytes: 600 }) }],
    ["a silent recording", "A4", { ...real, files: patch("listening", { quiet: 1 }) }],
    ["a retired voice", "A5", { ...real, clips: real.clips.map((c, i) => (i ? c : { ...c, segments: [{ ...c.segments[0], voice: "en-GB-SoniaNeural" }] })) }],
    ["a label read aloud", "A6", { ...real, clips: real.clips.map((c, i) => (i ? c : { ...c, segments: [{ ...c.segments[0], text: "Manager: Good morning." }] })) }],
    ["a forty-second consultation", "A7", { ...real, files: patch("listening", { seconds: 40, bytes: 240000 }) }],
    ["only British voices", "A8", { ...real, clips: mapVoices(() => "en-GB-OliverNeural") }],
    ["Piper comes back", "A9", { ...real, sources: [...real.sources, { path: "scripts/audio/x.py", text: "run('piper --model x')" }] }],
    ["a recording is committed", "A10", { ...real, repoMp3: ["audio/oet/x.mp3"] }],
    ["runtime speech comes back", "A9", { ...real, sources: [...real.sources, { path: "src/x.ts", text: "fetch('/v1/audio/speech')" }] }],
  ];
  let missed = 0;
  for (const [name, rule, world] of faults) {
    const hit = check(world).find((b) => b.startsWith(rule));
    if (!hit) missed++;
    console.log(`  ${hit ? "RED as it must be" : "🔴 NOT CAUGHT"}  ${rule} ${name}${hit ? ` → ${hit.slice(0, 110)}` : ""}`);
  }
  if (missed) process.exit(1);
}

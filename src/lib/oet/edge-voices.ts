/**
 * RR-472 · THE EDGE VOICES THIS PRODUCT RENDERS WITH, AND THE ONLY ONES IT MAY NAME.
 *
 * Every name below was on Edge's own voice list on VOICES_CHECKED_ON. That check matters because Edge does NOT refuse a
 * retired name: asked for en-GB-SoniaNeural on 19 Dec 2026 it returned audio with the same frames as en-GB-HollieNeural.
 * A name we did not check would therefore render "successfully" in some other voice. gate:audio refuses any other name.
 *
 * Rendering is offline (scripts/audio/render_edge.py). Nothing here calls a voice service at run time.
 */
export const VOICES_CHECKED_ON = "2026-12-19";

export type Accent = "en-AU" | "en-GB" | "en-US" | "en-NZ" | "en-IE" | "en-CA" | "en-ZA";
export type Gender = "F" | "M";

/** Adult voices, by accent and gender. */
export const EDGE_POOL: Record<Accent, Record<Gender, string[]>> = {
  "en-AU": { F: ["en-AU-NatashaNeural"], M: ["en-AU-WilliamMultilingualNeural"] },
  "en-GB": { F: ["en-GB-HollieNeural"], M: ["en-GB-OliverNeural"] },
  "en-US": {
    F: ["en-US-JennyNeural", "en-US-AriaNeural", "en-US-MichelleNeural", "en-US-EmmaNeural", "en-US-AvaNeural"],
    M: ["en-US-GuyNeural", "en-US-ChristopherNeural", "en-US-RogerNeural", "en-US-BrianNeural", "en-US-AndrewNeural", "en-US-EricNeural"],
  },
  "en-NZ": { F: ["en-NZ-MollyNeural"], M: ["en-NZ-MitchellNeural"] },
  "en-IE": { F: ["en-IE-EmilyNeural"], M: ["en-IE-ConnorNeural"] },
  "en-CA": { F: ["en-CA-ClaraNeural"], M: ["en-CA-LiamNeural"] },
  "en-ZA": { F: ["en-ZA-LeahNeural"], M: ["en-ZA-LukeNeural"] },
};

/** The one child voice on the list. Used only where a role-play has a child speaking. */
export const EDGE_CHILD = "en-US-AnaNeural";

export const EDGE_VOICES: ReadonlySet<string> = new Set([
  EDGE_CHILD,
  ...Object.values(EDGE_POOL).flatMap((g) => [...g.F, ...g.M]),
]);

/** Names the content pack suggests that Edge no longer lists → the listed voice of the same accent and gender.
 *  The child en-GB-Maisie has no British child to fall back to, so she becomes the one child voice there is. */
export const EDGE_SUBSTITUTES: Record<string, string> = {
  "en-AU-WilliamNeural": "en-AU-WilliamMultilingualNeural",
  "en-GB-SoniaNeural": "en-GB-HollieNeural",
  "en-GB-LibbyNeural": "en-GB-HollieNeural",
  "en-GB-RyanNeural": "en-GB-OliverNeural",
  "en-GB-ThomasNeural": "en-GB-OliverNeural",
  "en-GB-MaisieNeural": EDGE_CHILD,
};

/** The listed voice for a suggested name. Throws on a name that is neither listed nor mapped — never a silent default. */
export function listedVoice(name: string): string {
  if (EDGE_VOICES.has(name)) return name;
  const sub = EDGE_SUBSTITUTES[name];
  if (sub && EDGE_VOICES.has(sub)) return sub;
  throw new Error(`"${name}" is not on the checked Edge voice list (${VOICES_CHECKED_ON}) and has no substitute`);
}

export const accentOf = (voice: string): Accent => voice.slice(0, 5) as Accent;

export const genderOf = (voice: string): Gender =>
  voice === EDGE_CHILD || Object.values(EDGE_POOL).some((g) => g.F.includes(voice)) ? "F" : "M";

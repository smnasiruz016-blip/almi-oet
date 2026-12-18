// Reads MP3 frame headers: no decoder, no dependency. Shared by the manifest builder and the store check.
const QUIET_FRAME_ZERO_RATIO = 0.95;

const MPEG2_LAYER3_BITRATES = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160, 0];
const MPEG1_LAYER3_BITRATES = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 0];
const SAMPLE_RATES: Record<number, number[]> = {
  3: [44100, 48000, 32000], // MPEG1
  2: [22050, 24000, 16000], // MPEG2
  0: [11025, 12000, 8000], // MPEG2.5
};
const CHANNEL_MODES = ["stereo", "joint", "dual", "mono"];

export type Probe = {
  bytes: number;
  frames: number;
  seconds: number;
  quietShare: number;
  junkBytes: number;
  mpeg: string;
  layer: string;
  rateHz: number;
  kbps: number;
  mode: string;
};

/** Walk MP3 frame headers. No decoding, no dependency. */
export function probeMp3(buf: Buffer): Probe {
  let i = 0;
  // Skip an ID3v2 tag if present (syncsafe size).
  if (buf.length > 10 && buf[0] === 0x49 && buf[1] === 0x44 && buf[2] === 0x33) {
    i = 10 + (((buf[6] & 0x7f) << 21) | ((buf[7] & 0x7f) << 14) | ((buf[8] & 0x7f) << 7) | (buf[9] & 0x7f));
  }
  let frames = 0;
  let samples = 0;
  let junk = 0;
  let quiet = 0;
  let first: { mpeg: string; kbps: number; rateHz: number; mode: string } | null = null;

  while (i + 4 <= buf.length) {
    if (buf[i] !== 0xff || (buf[i + 1] & 0xe0) !== 0xe0) {
      i++;
      junk++;
      continue;
    }
    const verBits = (buf[i + 1] >> 3) & 0x03; // 3=MPEG1, 2=MPEG2, 0=MPEG2.5, 1=reserved
    const layerBits = (buf[i + 1] >> 1) & 0x03; // 1 = Layer III
    const brIdx = (buf[i + 2] >> 4) & 0x0f;
    const srIdx = (buf[i + 2] >> 2) & 0x03;
    const padding = (buf[i + 2] >> 1) & 0x01;
    const modeBits = (buf[i + 3] >> 6) & 0x03;

    if (layerBits !== 1 || srIdx === 3 || brIdx === 0 || brIdx === 15 || verBits === 1) {
      i++;
      junk++;
      continue;
    }
    const isMpeg1 = verBits === 3;
    const kbps = (isMpeg1 ? MPEG1_LAYER3_BITRATES : MPEG2_LAYER3_BITRATES)[brIdx];
    const rateHz = SAMPLE_RATES[verBits][srIdx];
    if (!kbps || !rateHz) {
      i++;
      junk++;
      continue;
    }
    const samplesPerFrame = isMpeg1 ? 1152 : 576;
    const frameLen = Math.floor(((samplesPerFrame / 8) * kbps * 1000) / rateHz) + padding;
    if (frameLen <= 4) {
      i++;
      junk++;
      continue;
    }
    if (!first) {
      first = {
        mpeg: isMpeg1 ? "MPEG1" : verBits === 2 ? "MPEG2" : "MPEG2.5",
        kbps,
        rateHz,
        mode: CHANNEL_MODES[modeBits],
      };
    }
    const body = buf.subarray(i + 4, Math.min(i + frameLen, buf.length));
    if (body.length > 0) {
      let zeros = 0;
      for (const b of body) if (b === 0) zeros++;
      if (zeros / body.length >= QUIET_FRAME_ZERO_RATIO) quiet++;
    }
    frames++;
    samples += samplesPerFrame;
    i += frameLen;
  }

  return {
    bytes: buf.length,
    frames,
    seconds: first ? Number((samples / first.rateHz).toFixed(2)) : 0,
    quietShare: frames ? quiet / frames : 1,
    junkBytes: junk,
    mpeg: first?.mpeg ?? "(none)",
    layer: first ? "III" : "(none)",
    rateHz: first?.rateHz ?? 0,
    kbps: first?.kbps ?? 0,
    mode: first?.mode ?? "(none)",
  };
}

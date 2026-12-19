"""RR-472 · Render every planned clip ONCE with free Microsoft Edge neural voices. Offline only.

    npm run audio:plan                                  writes .audio/plan.json (what must exist)
    python scripts/audio/render_edge.py [--kind=listening] [--limit=N] [--workers=16]
                                                        renders what is missing into .audio/clips, writes audio/manifest.json

No key, no account, no paid call. Edge returns 24 kHz 48 kbps mono MP3 in fixed 144-byte frames, so clips are joined by
appending frames: nothing is decoded and nothing is re-encoded.

 * The voice list is read from Edge FIRST and every planned voice must be on it. Edge does not refuse a retired name; it
   answers in a different voice.
 * Each spoken stretch is kept in .audio/segments under a hash of (voice, rate, pitch, text), so a stopped run resumes.
 * The silence Edge adds at both ends of a stretch is trimmed to a known length, and turns are separated by the planned gap.
"""
import asyncio
import hashlib
import json
import os
import sys
import time
from pathlib import Path

import edge_tts

ROOT = Path(__file__).resolve().parents[2]
WORK = ROOT / ".audio"
SEGS = WORK / "segments"
CLIPS = WORK / "clips"
FRAME = 144
FRAME_MS = 24
HEADER = bytes.fromhex("fff364c4")
SILENT = HEADER + bytes(FRAME - 4)  # all-zero side info: no bit reservoir, no data, digital silence
TAIL_KEEP = 7  # frames (168 ms) kept after the last audible frame, so a final consonant is never cut


def arg(name, default=None):
    for a in sys.argv[1:]:
        if a.startswith(f"--{name}="):
            return a.split("=", 1)[1]
    return default


def side(frame):
    s = int.from_bytes(frame[4:13], "big")
    return (s >> 51) & 0xFFF, (s >> 34) & 0xFF  # part2_3_length, global_gain


def is_quiet(frame):
    length, gain = side(frame)
    return length == 0 or gain <= 137  # measured: Edge's own lead-in and tail sit at 0 or below gain 137; speech at 150+


def frames_of(data):
    if not data or len(data) % FRAME:
        raise ValueError(f"{len(data)} bytes is not a whole number of frames")
    out = [data[i:i + FRAME] for i in range(0, len(data), FRAME)]
    if any(f[:4] != HEADER for f in out):
        raise ValueError("a frame has an unexpected header")
    return out


def trim(frames):
    start = 0
    while start < len(frames) and side(frames[start])[0] == 0:
        start += 1
    end = len(frames)
    while end > start and is_quiet(frames[end - 1]):
        end -= 1
    if end <= start:
        raise ValueError("no audible frame")
    return frames[start:min(len(frames), end + TAIL_KEEP)]


def seg_id(s):
    return hashlib.sha256(json.dumps(s, ensure_ascii=False).encode("utf8")).hexdigest()[:32]


async def speak(seg):
    voice, rate, pitch, text = seg
    data = b""
    async for chunk in edge_tts.Communicate(" ".join(text.split()), voice, rate=rate, pitch=pitch).stream():
        if chunk["type"] == "audio":
            data += chunk["data"]
    frames_of(data)
    return data


async def main():
    plan = json.loads((WORK / "plan.json").read_text("utf8"))
    jobs = plan["clips"]
    kind = arg("kind")
    if kind:
        jobs = [j for j in jobs if j["kind"] == kind]
    limit = arg("limit")
    if limit:
        jobs = jobs[: int(limit)]
    SEGS.mkdir(parents=True, exist_ok=True)
    CLIPS.mkdir(parents=True, exist_ok=True)

    listed = {v["ShortName"] for v in await edge_tts.list_voices()}
    planned = {s[0] for j in jobs for s in j["segments"]}
    missing = sorted(planned - listed)
    if missing:
        sys.exit(f"REFUSING: not on Edge's voice list today: {missing}")
    print(f"voices: {len(planned)} planned, all on Edge's list of {len(listed)}", flush=True)

    todo = {}
    for j in jobs:
        for s in j["segments"]:
            i = seg_id(s)
            if not (SEGS / f"{i}.mp3").exists():
                todo[i] = s
    print(f"clips {len(jobs)}; stretches to render {len(todo)}", flush=True)
    queue = asyncio.Queue()
    for item in todo.items():
        queue.put_nowait(item)
    done, failed, t0 = 0, [], time.time()

    async def worker():
        nonlocal done
        while True:
            try:
                i, s = queue.get_nowait()
            except asyncio.QueueEmpty:
                return
            for attempt in range(6):
                try:
                    data = await asyncio.wait_for(speak(s), 120 + len(s[3]) / 5)  # a five-minute talk takes minutes to arrive
                    tmp = SEGS / f"{i}.part"
                    tmp.write_bytes(data)
                    os.replace(tmp, SEGS / f"{i}.mp3")
                    break
                except Exception as e:  # noqa: BLE001 - retried, then reported by name
                    if attempt == 5:
                        failed.append((i, type(e).__name__, str(e)[:120], s[0]))
                    else:
                        await asyncio.sleep(2 ** attempt)
            done += 1
            if done % 500 == 0:
                print(f"  {done}/{len(todo)}  {time.time() - t0:.0f}s  failed {len(failed)}", flush=True)

    await asyncio.gather(*[worker() for _ in range(int(arg("workers", "16")))])
    if failed:
        print(f"FAILED {len(failed)}: {failed[:10]}", flush=True)
        sys.exit(1)

    gap = [SILENT] * plan["gapFrames"]
    for j in jobs:
        out = []
        for n, s in enumerate(j["segments"]):
            if n:
                out += gap
            out += trim(frames_of((SEGS / f"{seg_id(s)}.mp3").read_bytes()))
        path = CLIPS / f"{j['key']}.mp3"
        data = b"".join(out)
        if not path.exists() or path.read_bytes() != data:
            path.write_bytes(data)
    print(f"joined {len(jobs)} clip(s) in {time.time() - t0:.0f}s", flush=True)


asyncio.run(main())

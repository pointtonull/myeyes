"""Who enters the dark-art-on-transparency branch of triageImage, and how flat are they across sample jitter.

    python3 -I darkart.py RUN.json

The branch: transparent >= 0.3 and (dark >= 0.7 or (dark >= 0.35 and nearWhite < 0.05)); at side >= 48 it needs "flat".
Per image: side64 stats, then flatness and bucketed top-K shares over sides 48,56,64,72,80 (min..max).
"""
import base64
import json
import sys

import numpy as np

run = json.load(open(sys.argv[1]))
SIDES = ["side48", "side56", "side64", "side72", "side80"]
by_key: dict = {}
for r in run["rows"]:
    if r.get("cfg") in SIDES + ["side128", "side192"]:
        by_key.setdefault(r["key"], {})[r["cfg"]] = r


def bucket_topk(raw: bytes, w: int, h: int, k: int) -> float:
    px = np.frombuffer(raw, dtype=np.uint8).reshape(h, w, 4).astype(np.int32)
    op = px[..., 3] >= 128
    if not op.any():
        return 0.0
    key = ((px[..., 0] >> 4) << 8) | ((px[..., 1] >> 4) << 4) | (px[..., 2] >> 4)
    counts = np.sort(np.bincount(key[op], minlength=4096))[::-1]
    return float(counts[:k].sum() / op.sum())


def enters(s: dict) -> bool:
    return s["transparent"] >= 0.3 and (s["dark"] >= 0.7 or (s["dark"] >= 0.35 and s["nearWhite"] < 0.05))


print(f"{'class':12} {'file':36} {'nat':>10} {'tr':>4} {'dk':>4} {'nw':>4} {'top8':>4} | flat 48..80 (min-max) | b16 b32 @64 | flat @128 @192")
for key, d in sorted(by_key.items(), key=lambda kv: (kv[1]["side64"]["cls"], kv[0])):
    r = d["side64"]
    s = r["stats"]
    if not enters(s):
        continue
    flats = [d[c]["stats"]["flatness"] for c in SIDES]
    b16 = bucket_topk(base64.b64decode(r["raw"]), r["cw"], r["ch"], 16)
    b32 = bucket_topk(base64.b64decode(r["raw"]), r["cw"], r["ch"], 32)
    print(
        f"{r['cls']:12} {key.split('/', 1)[1][:36]:36} {str(r['w']) + 'x' + str(r['h']):>10} {s['transparent']:4.2f} {s['dark']:4.2f} {s['nearWhite']:4.2f} {s['paletteTop8']:4.2f} | "
        f"{min(flats):4.2f}..{max(flats):4.2f}  ({flats[2]:4.2f}) | {b16:4.2f} {b32:4.2f} | {d['side128']['stats']['flatness']:4.2f} {d['side192']['stats']['flatness']:4.2f}"
    )

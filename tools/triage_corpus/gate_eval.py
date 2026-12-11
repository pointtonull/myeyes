"""Evaluate extra gates for the white-background DIAGRAM rule (task 2) on the measured corpus.

    python3 -I gate_eval.py RUN.json

Rule today: !photoFormat && transparent < 0.3 && nearWhite >= 0.45 && paletteTop8 >= 0.8 && flatness >= 0.6.
Variant gate: also topK share of colour buckets (b bits per channel) >= T. For each (bits, K, T) over sample sides
56/64/72 it counts: products/photos that still invert (bad), diagrams on white that stop inverting (cost).
"""
import base64
import itertools
import json
import sys

import numpy as np

run = json.load(open(sys.argv[1]))
SIDES = ("side56", "side64", "side72")
NEG = {"product-lossy", "product-lossless", "photo"}


def topk(raw: bytes, w: int, h: int, bits: int, k: int) -> float:
    px = np.frombuffer(raw, dtype=np.uint8).reshape(h, w, 4).astype(np.int64)
    op = px[..., 3] >= 128
    if not op.any():
        return 0.0
    sh = 8 - bits
    key = ((px[..., 0] >> sh) << (2 * bits)) | ((px[..., 1] >> sh) << bits) | (px[..., 2] >> sh)
    counts = np.sort(np.bincount(key[op].ravel()))[::-1]
    return float(counts[:k].sum() / op.sum())


rows = []
for r in run["rows"]:
    if r.get("cfg") not in SIDES:
        continue
    s = r["stats"]
    photo_fmt = r["key"].lower().endswith((".jpg", ".jpeg"))
    base = (not photo_fmt) and s["transparent"] < 0.3 and s["nearWhite"] >= 0.45 and s["paletteTop8"] >= 0.8 and s["flatness"] >= 0.6
    if not base:
        rows.append((r, False, {}))
        continue
    raw = base64.b64decode(r["raw"])
    rows.append((r, True, {(b, k): topk(raw, r["cw"], r["ch"], b, k) for b in (4, 5, 6, 8) for k in (8, 16, 32, 64)}))

cand = [(r, f) for r, ok, f in rows if ok]
print("images the CURRENT rule inverts (any of sides 56/64/72):")
for r, f in cand:
    print(f"  {'NEG' if r['cls'] in NEG else 'pos'}  {r['cfg']:7} {r['key'].split('/', 1)[1][:44]:44} flat {r['stats']['flatness']:.2f} " + " ".join(f"b{b}k{k}={f[(b, k)]:.2f}" for b, k in ((4, 16), (6, 32), (8, 32), (8, 64))))
print()
print("gate sweep: bad = product/photo rows still inverted, cost = chart rows that stop inverting (rows, of", sum(1 for r, _ in cand if r["cls"] not in NEG), ")")
print(f"{'bits':>4} {'K':>3} {'T':>5} {'bad':>4} {'cost':>5}")
for (b, k), t in itertools.product(((4, 16), (4, 32), (5, 32), (6, 32), (8, 32), (8, 64)), (0.80, 0.84, 0.88, 0.92)):
    bad = sum(1 for r, f in cand if r["cls"] in NEG and f[(b, k)] >= t)
    cost = sum(1 for r, f in cand if r["cls"] not in NEG and f[(b, k)] < t)
    print(f"{b:>4} {k:>3} {t:>5.2f} {bad:>4} {cost:>5}")

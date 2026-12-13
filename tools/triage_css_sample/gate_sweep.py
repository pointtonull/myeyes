"""Sweep the exact-colour gate for the CSS background path (task: 32 px sample) over every measured sample.

    python3 -I gate_sweep.py css_run2.json

A row "reaches the gate" when the CSS path inverts it today: isLight, not isTransparent, not solid, not a JPEG,
isFlatGraphic(stats). For each gate T (exactTop64 >= T) it counts, over rows that reach the gate:
bad  = products and photos still inverted (should be 0),
cost = charts, documents and logos on white that stop being inverted (should be low; 0 is best).
Rows are per image per sample budget (css784..css2304 plus the pre_* "resized under 512x512 first" ones).
"""
import base64
import json
import sys

import numpy as np

run = json.load(open(sys.argv[1]))
NEG = {"product-lossy", "product-lossless", "photo"}


def reaches(r):
    s = r["stats"]
    if r["w"] * r["h"] > 512 * 512:  # isLarge: getBgImageValue overlays it before isConfidentGraphic is asked
        return False
    if r["key"].lower().endswith((".jpg", ".jpeg")) or not (s["paletteTop8"] >= 0.8 and s["flatness"] >= 0.6):
        return False
    px = np.frombuffer(base64.b64decode(r["raw"]), dtype=np.uint8).reshape(r["ch"], r["cw"], 4).astype(np.float64)
    trans = px[..., 3] / 255 < 0.05
    opq = ~trans
    l = (0.2126 * px[..., 0] + 0.7152 * px[..., 1] + 0.0722 * px[..., 2]) / 255
    n = max(1, int(opq.sum()))
    solid = bool((px[..., 3] == 255).all()) and (l[opq].max() - l[opq].min()) < 0.1
    return bool((l[opq] > 0.7).sum() / n >= 0.7 and trans.sum() / trans.size < 0.1 and not solid)


rows = [r for r in run["rows"] if "stats" in r and reaches(r)]
neg = [r for r in rows if r["cls"] in NEG]
pos = [r for r in rows if r["cls"] not in NEG]
print(f"{len(rows)} rows reach the gate: {len(neg)} product/photo rows, {len(pos)} chart/doc/logo rows")
pre = [r for r in rows if r["cfg"].startswith("pre_")]
print(f"  of which {len(pre)} rows are images resized to at most 512x512 first: " + ", ".join(sorted({r['key'].split('/', 1)[1][:30] for r in pre})))
print(f"  distinct images: {len({r['key'] for r in rows})} ({len({r['key'] for r in neg})} product/photo, {len({r['key'] for r in pos})} chart/doc/logo)")
print("product/photo rows:")
for r in sorted(neg, key=lambda r: (r["key"], r["cfg"])):
    print(f"  {r['key'].split('/', 1)[1][:40]:40} {r['cfg']:12} {r['cw']}x{r['ch']} exactTop64 {r['stats']['exactTop64']:.3f} flat {r['stats']['flatness']:.2f}")
print("lowest exactTop64 among chart/doc/logo rows:")
for r in sorted(pos, key=lambda r: r["stats"]["exactTop64"])[:8]:
    print(f"  {r['key'].split('/', 1)[1][:40]:40} {r['cfg']:12} {r['cw']}x{r['ch']} exactTop64 {r['stats']['exactTop64']:.3f} flat {r['stats']['flatness']:.2f}")
print()
print(f"{'T':>5} {'bad':>4} {'cost':>5}")
for t in (0.80, 0.82, 0.84, 0.85, 0.86, 0.87, 0.88, 0.90):
    bad = sum(1 for r in neg if r["stats"]["exactTop64"] >= t)
    cost = sum(1 for r in pos if r["stats"]["exactTop64"] < t)
    print(f"{t:>5.2f} {bad:>4} {cost:>5}")

"""Candidate flat-art signals on the measured corpus (raw pixels of every sample), per sample policy.

    python3 -I features.py RUN.json [config=side64] [--sort KEY]

Columns (all over opaque pixels, alpha >= 128, like imageStats):
  flat    current: share of right/below opaque neighbour pairs with identical RGB
  nbflat  same, ignoring pairs where both pixels are the most common exact colour (the background)
  soft    share of pairs that are a SMALL non-zero step (max channel delta 1..SOFT): shading, gradients
  x8/x32  share of opaque pixels covered by the 8 / 32 most common EXACT colours
  ncol    distinct exact colours per 1000 opaque pixels
"""
import base64
import json
import sys

import numpy as np

SOFT = 24
run = json.load(open(sys.argv[1]))
cfg = next((a for a in sys.argv[2:] if not a.startswith("--")), "side64")
sort_key = sys.argv[sys.argv.index("--sort") + 1] if "--sort" in sys.argv else None


def features(raw: bytes, w: int, h: int) -> dict:
    px = np.frombuffer(raw, dtype=np.uint8).reshape(h, w, 4).astype(np.int32)
    op = px[..., 3] >= 128
    rgb = px[..., :3]
    key = (rgb[..., 0] << 16) | (rgb[..., 1] << 8) | rgb[..., 2]
    n = int(op.sum())
    if n == 0:
        return {}
    vals, counts = np.unique(key[op], return_counts=True)
    order = np.sort(counts)[::-1]
    mode = vals[counts.argmax()]
    pairs = same = nb_pairs = nb_same = soft = 0
    for a, b, oa, ob in ((key[:, :-1], key[:, 1:], op[:, :-1], op[:, 1:]), (key[:-1], key[1:], op[:-1], op[1:])):
        both = oa & ob
        eq = (a == b) & both
        pairs += int(both.sum())
        same += int(eq.sum())
        bg = both & (a == mode) & (b == mode)
        nb_pairs += int(both.sum() - bg.sum())
        nb_same += int(eq.sum() - bg.sum())
    for ra, rb, oa, ob in ((rgb[:, :-1], rgb[:, 1:], op[:, :-1], op[:, 1:]), (rgb[:-1], rgb[1:], op[:-1], op[1:])):
        d = np.abs(ra - rb).max(axis=2)
        soft += int((oa & ob & (d > 0) & (d <= SOFT)).sum())
    return {
        "flat": same / pairs if pairs else 0.0,
        "nbflat": nb_same / nb_pairs if nb_pairs else 1.0,
        "soft": soft / pairs if pairs else 0.0,
        "x8": order[:8].sum() / n,
        "x32": order[:32].sum() / n,
        "ncol": 1000 * len(vals) / n,
    }


def short(name: str) -> str:
    return name.split("/", 1)[1][:34]


rows = []
for r in run["rows"]:
    if r.get("cfg") != cfg:
        continue
    f = features(base64.b64decode(r["raw"]), r["cw"], r["ch"])
    if f:
        rows.append((r, f))
if sort_key:
    rows.sort(key=lambda t: t[1][sort_key])
print(f"config {cfg}")
print(f"{'class':17} {'file':34} {'sample':>8} {'tr':>5} {'dk':>5} {'nw':>5} | {'flat':>5} {'nbflt':>5} {'soft':>5} {'x8':>5} {'x32':>5} {'ncol':>6}")
for r, f in rows:
    s = r["stats"]
    print(
        f"{r['cls']:17} {short(r['key']):34} {str(r['cw']) + 'x' + str(r['ch']):>8} {s['transparent']:5.2f} {s['dark']:5.2f} {s['nearWhite']:5.2f} | "
        f"{f['flat']:5.2f} {f['nbflat']:5.2f} {f['soft']:5.2f} {f['x8']:5.2f} {f['x32']:5.2f} {f['ncol']:6.1f}"
    )

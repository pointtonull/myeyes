"""Which corpus images does the CSS background path (dynamic-theme/image.ts + modify-css.ts getBgImageValue) invert?

    python3 -I css_gate.py css_run1.json [cfg]

For each image at a 32 px-budget sample (cfg, default css1024): the analyzeImage flags (isLight, isTransparent,
isLarge, solid) recomputed from the raw pixels, isFlat (isFlatGraphic of the real stats) and the real stats.
"""
import base64
import json
import sys

import numpy as np

run = json.load(open(sys.argv[1]))
cfg = sys.argv[2] if len(sys.argv) > 2 else "css1024"
NEG = {"product-lossy", "product-lossless", "photo"}


def flags(r):
    px = np.frombuffer(base64.b64decode(r["raw"]), dtype=np.uint8).reshape(r["ch"], r["cw"], 4).astype(np.float64)
    a = px[..., 3] / 255
    trans = a < 0.05
    opaque = ~trans
    l = (0.2126 * px[..., 0] + 0.7152 * px[..., 1] + 0.0722 * px[..., 2]) / 255
    n_opaque = max(1, int(opaque.sum()))
    is_light = (l[opaque] > 0.7).sum() / n_opaque >= 0.7
    is_trans = trans.sum() / trans.size >= 0.1
    solid = bool((px[..., 3] == 255).all()) and (l[opaque].max() - l[opaque].min()) < 0.1
    return is_light, is_trans, solid


def lossy_format(key):
    return key.lower().endswith((".jpg", ".jpeg"))


rows = []
for r in run["rows"]:
    if r.get("cfg") != cfg:
        continue
    s = r["stats"]
    light, trans, solid = flags(r)
    large = r["w"] * r["h"] > 512 * 512
    flat = s["paletteTop8"] >= 0.8 and s["flatness"] >= 0.6
    photo_fmt = lossy_format(r["key"])
    inverts_now = light and not trans and not solid and flat and not photo_fmt
    rows.append(dict(r=r, s=s, light=light, trans=trans, solid=solid, large=large, flat=flat, photo_fmt=photo_fmt, inverts=inverts_now))

print(f"{cfg}: image / sample size; L=isLight T=isTransparent S=solid B=isLarge(overlaid, never reaches the gate); INV = inverted today")
print(f"{'class':16} {'file':44} {'wxh':>9} {'sample':>7} L T S B  nearW  pal8  flat  e64   INV")
for d in sorted(rows, key=lambda d: (d["r"]["cls"], d["r"]["key"])):
    r, s = d["r"], d["s"]
    print(f"{r['cls']:16} {r['key'].split('/', 1)[1][:44]:44} {r['w']:>4}x{r['h']:<4} {r['cw']:>3}x{r['ch']:<3} {int(d['light'])} {int(d['trans'])} {int(d['solid'])} {int(d['large'])} "
          f"{s['nearWhite']:.2f}  {s['paletteTop8']:.2f}  {s['flatness']:.2f}  {s['exactTop64']:.2f}  {'INV' if d['inverts'] else ''}")

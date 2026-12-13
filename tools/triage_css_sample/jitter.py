"""exactTop64 / flatness / paletteTop8 of every image the CSS path inverts today (any budget), per sample budget.

    python3 -I jitter.py css_run1.json
"""
import base64
import json
import sys

import numpy as np

run = json.load(open(sys.argv[1]))
CFGS = ["css784", "css900", "css1024", "css1156", "css1296", "css1600", "css2304"]
by = {}
for r in run["rows"]:
    by.setdefault(r["key"], {})[r["cfg"]] = r


def lightflags(r):
    px = np.frombuffer(base64.b64decode(r["raw"]), dtype=np.uint8).reshape(r["ch"], r["cw"], 4).astype(np.float64)
    trans = px[..., 3] / 255 < 0.05
    opq = ~trans
    l = (0.2126 * px[..., 0] + 0.7152 * px[..., 1] + 0.0722 * px[..., 2]) / 255
    n = max(1, int(opq.sum()))
    solid = bool((px[..., 3] == 255).all()) and (l[opq].max() - l[opq].min()) < 0.1
    return (l[opq] > 0.7).sum() / n >= 0.7, trans.sum() / trans.size >= 0.1, solid


def inverts(r):
    s = r["stats"]
    light, trans, solid = lightflags(r)
    return light and not trans and not solid and s["paletteTop8"] >= 0.8 and s["flatness"] >= 0.6 and not r["key"].lower().endswith((".jpg", ".jpeg"))


print("every image that the CSS path inverts at ANY budget (INV = inverted at that budget):  exactTop64 [flatness]")
print(f"{'class':16} {'file':34} " + " ".join(f"{c[3:]:>11}" for c in CFGS))
for key, d in sorted(by.items(), key=lambda kv: (kv[1]["css1024"]["cls"], kv[0])):
    if not any(inverts(d[c]) for c in CFGS):
        continue
    cells = []
    for c in CFGS:
        r = d[c]
        cells.append(f"{r['stats']['exactTop64']:.2f}[{r['stats']['flatness']:.2f}]{'*' if inverts(r) else ' '}")
    print(f"{d['css1024']['cls']:16} {key.split('/', 1)[1][:34]:34} " + " ".join(f"{x:>11}" for x in cells))

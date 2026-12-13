"""One row per image, the same candidate signals side by side for several sample policies.

    python3 -I pivot.py RUN.json side64,side128,side192,area16384 flat,x32,soft
"""
import base64
import sys

run_file, cfgs, cols = sys.argv[1], sys.argv[2].split(","), sys.argv[3].split(",")
sys.argv = [sys.argv[0], run_file, "none"]  # features.py reads argv at import; give it a config with no rows
sys.path.insert(0, __import__("os").path.dirname(__file__))
import features as F  # noqa: E402  (loads the file once, prints only the header)

by_key: dict = {}
for r in F.run["rows"]:
    if r.get("cfg") in cfgs:
        by_key.setdefault(r["key"], {})[r["cfg"]] = r
head = " ".join(f"{c[:8]:^{6 * len(cols) - 1}}" for c in cfgs)
print(f"{'class':14} {'file':30} {'tr':>4} | {head}   cols={','.join(cols)}")
order = {"product-lossy": 0, "product-lossless": 1, "graphic": 2, "photo": 3}
for key, d in sorted(by_key.items(), key=lambda kv: (order.get(kv[1][cfgs[0]]["cls"], 9), kv[0])):
    cells = []
    for c in cfgs:
        r = d.get(c)
        f = F.features(base64.b64decode(r["raw"]), r["cw"], r["ch"]) if r else {}
        cells.append(" ".join(f"{f.get(col, float('nan')):5.2f}" for col in cols))
    r0 = d[cfgs[0]]
    print(f"{r0['cls'][:14]:14} {F.short(key)[:30]:30} {r0['stats']['transparent']:4.2f} | {' | '.join(cells)}")

"""Flatness of the light, non-transparent products at the CSS sample (css1024) against the 64 px sample (side64).

    python3 -I flat_compare.py css_run2.json /private/tmp/triage_corpus_tool/measure_run4.json
"""
import json
import sys

css = {r["key"]: r for r in json.load(open(sys.argv[1]))["rows"] if r.get("cfg") == "css1024"}
s64 = {r["key"]: r for r in json.load(open(sys.argv[2]))["rows"] if r.get("cfg") == "side64"}
lo = {"css": [], "64": []}
print(f"{'file':44} {'nearW':>5} {'flat@32':>8} {'flat@64':>8}")
for key, r in sorted(css.items()):
    if not r["cls"].startswith("product") or key not in s64:
        continue
    a, b = r["stats"], s64[key]["stats"]
    if a["transparent"] >= 0.1 or a["nearWhite"] < 0.45:
        continue  # the ones the diagram rule can reach: mostly white, opaque
    lo["css"].append(a["flatness"])
    lo["64"].append(b["flatness"])
    print(f"{key.split('/', 1)[1][:44]:44} {a['nearWhite']:5.2f} {a['flatness']:8.2f} {b['flatness']:8.2f}")
print("range @32:", min(lo["css"]), max(lo["css"]), " @64:", min(lo["64"]), max(lo["64"]))

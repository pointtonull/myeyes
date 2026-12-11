"""Who enters the dark-art branch (new rules), per class, and the stats of wordmarks/graphics that do not invert.

    python3 -I branch_entry.py RUN.json
"""
import json
import sys

run = json.load(open(sys.argv[1]))
SIDES = ["side48", "side56", "side64", "side72", "side80"]
by_key: dict = {}
for r in run["rows"]:
    if r["cfg"] in SIDES:
        by_key.setdefault(r["key"], {})[r["cfg"]] = r


def enters(s):
    return s["transparent"] >= 0.3 and (s["dark"] >= 0.7 or (s["dark"] >= 0.35 and s["nearWhite"] < 0.05))


counts: dict = {}
for key, d in sorted(by_key.items()):
    r = d["side64"]
    inside = [enters(d[c]["stats"]) for c in SIDES]
    if any(inside):
        flats = [d[c]["stats"]["flatness"] for c in SIDES]
        counts.setdefault(r["cls"], []).append((key.split("/", 1)[1][:36], min(flats), max(flats), all(inside)))
    elif r["cls"] == "wordmark" or key.endswith(("google.png", "python.png")):
        s = r["stats"]
        print(f"does not enter: {r['cls']:9} {key.split('/', 1)[1][:38]:38} transparent {s['transparent']:.2f} dark {s['dark']:.2f} nearWhite {s['nearWhite']:.2f}")
for cls, rows in counts.items():
    print(f"\n{cls}: {len(rows)} enter the branch (flatness min..max over sides 48-80)")
    for name, lo, hi, always in sorted(rows, key=lambda x: x[1]):
        print(f"   {name:36} {lo:.2f}..{hi:.2f}{'' if always else '  (not at every side)'}")

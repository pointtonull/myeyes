"""The 0.45 cut of adr/0017 over a measured corpus: which images with transparency sit on which side of it.

    python3 -I light_cutout.py RUN.json [--cut 0.45]

adr/0017 judges a bright image (mean luminance 0.45 or more over its opaque pixels) by `meanY * opaque`, the light it
paints over its whole box: under the cut it is `none` (reason `light-cut-out`), at or over it `dim` (`bright`). This lists,
for every image that has transparency and reaches that test at some sample side (48-80), its numbers sorted by the box
mean, and the verdicts the real `triageImage` gave over those sides (read from the run, nothing is ported here).
Then, for a few cuts, how many images of each class would be `none` at every side, `dim` at every side, or both:
the class `light-cutout` (pale objects on transparency) is the data the cut is judged on; an image of another class
that moves is news.
"""
import argparse
import json
import statistics

SIDES = ["side48", "side56", "side64", "side72", "side80"]
CUTS = [0.15, 0.2, 0.25, 0.3, 0.35, 0.4, 0.45, 0.5, 0.55, 0.6]
AT_THE_CUT = {"bright", "light-cut-out"}  # the two reasons that the box-mean test decides between

parser = argparse.ArgumentParser(description=(__doc__ or "").split("\n\n")[0])
parser.add_argument("run", help="a measure_*.json made by run_measure.py")
parser.add_argument("--cut", type=float, default=0.45, help="the cut the table marks (MIN_BRIGHT_MEAN)")
args = parser.parse_args()

by_key: dict = {}
for r in json.load(open(args.run))["rows"]:
    if r.get("cfg") in SIDES:
        by_key.setdefault(r["key"], {})[r["cfg"]] = r


def reason(row):
    return row["triage"].split("/")[1]


listed = []
for key, d in by_key.items():
    if len(d) < len(SIDES):
        continue
    rows = [d[c] for c in SIDES]
    if any(r["stats"]["opaque"] < 0.98 and r["stats"]["meanY"] >= 0.45 for r in rows):
        listed.append((statistics.median(r["stats"]["meanY"] * r["stats"]["opaque"] for r in rows), key, rows))
listed.sort()

print(f"{'class':16} {'file':40} {'opaque':>11} {'over opaque':>11} {'box mean':>11}  verdicts over sides 48..80")
for box, key, rows in listed:
    s = [r["stats"] for r in rows]
    span = lambda f: f"{min(map(f, s)):.2f}-{max(map(f, s)):.2f}"  # noqa: E731 - a one-line helper for the table
    marker = "  <- cut" if min(x["meanY"] * x["opaque"] for x in s) < args.cut <= max(x["meanY"] * x["opaque"] for x in s) else ""
    print(f"{rows[0]['cls']:16} {key.split('/', 1)[1][:40]:40} {span(lambda x: x['opaque']):>11} {span(lambda x: x['meanY']):>11} "
          f"{span(lambda x: x['meanY'] * x['opaque']):>11}  {','.join(sorted({r['triage'] for r in rows}))}{marker}")

print(f"\nat each cut, per class: images `none` at every side / `dim` at every side / both (only samples the cut decides)")
classes = sorted({rows[0]["cls"] for _, _, rows in listed})
print(f"{'cut':>5}  " + "  ".join(f"{c[:16]:>16}" for c in classes))
for cut in CUTS:
    cells = []
    for c in classes:
        none = dim = both = 0
        for _, _, rows in listed:
            if rows[0]["cls"] != c:
                continue
            outcomes = {"dim" if r["stats"]["meanY"] * r["stats"]["opaque"] >= cut else "none" for r in rows if reason(r) in AT_THE_CUT}
            none += outcomes == {"none"}
            dim += outcomes == {"dim"}
            both += len(outcomes) == 2
        cells.append(f"{none:>4}/{dim}/{both}".rjust(16))
    print(f"{cut:5.2f}{'*' if cut == args.cut else ' '} " + "  ".join(cells))

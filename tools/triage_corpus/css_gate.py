"""The CSS background path over a measured run: which images reach the exact-colour gate, and where to cut it.

    python3 -I css_gate.py RUN.json sweep [--cut 0.87]  # per cut T: products still inverted (bad), charts that stop (cost)
    python3 -I css_gate.py RUN.json list [CFG]          # every image at one budget (default css1024): flags, stats, verdict
    python3 -I css_gate.py RUN.json jitter              # the images that reach the gate, per sample budget
    python3 -I css_gate.py RUN.json flat                # flatness of the products at css1024 against side64
    python3 -I css_gate.py RUN.json rows                # the stats rows of the unit tests ("flat background graphic")

RUN.json is a measure_*.json made by run_measure.py, or a `strip_pixels.py` copy of one (the flags and stats are
all these need; no raw pixels, no numpy). It needs rows of the CSS configs (css784 .. css2304, pre_css*) with their
`bg` flags: a run made before measure.js had them must be measured again.

A row "reaches the gate" when getBgImageValue (src/inject/dynamic-theme/modify-css.ts) gets to isConfidentGraphic
for it: light, not transparent, not a solid colour, not 'large' (more than 512x512, overlaid before the gate), not
a JPEG, and isFlatGraphic. Whether it is then inverted is the cut on `exactTop64` (MIN_BACKGROUND_EXACT_TOP64,
default 0.87). Rows are per image per budget: css784..css2304 are the jitter of the 32x32 = 1024 pixel sample
(MAX_ANALYSIS_PIXELS_COUNT), pre_css* the same for an image a site serves resized under 512x512.

The gate is PORTED here (`flat_graphic`, `reaches`); the flags are measure.js's port of analyzeImage. With the
default cut the port of isFlatBackgroundGraphic is checked against the real one stored in each row (`bg.flat`) and
OUT OF DATE says src/utils/image-triage.ts moved: update the port from it.
"""
import argparse
import json
import sys

NEG = {"product-lossy", "product-lossless", "photo"}  # must never be inverted
BUDGETS = ["css784", "css900", "css1024", "css1156", "css1296", "css1600", "css2304"]
DEFAULT_CUT = 0.87  # MIN_BACKGROUND_EXACT_TOP64
# the stats rows the unit tests ("flat background graphic", tests/unit/utils/image-triage.tests.ts) hold: (file fragment, budget)
UNIT_ROWS = [("8_bottles", "css784"), ("8_bottles", "css1024"), ("8_bottles", "css2304"), ("StatCounter", "css2304"), ("StatCounter", "css1024"),
             ("Human_Traffic", "css1024"), ("Content_Transl", "css1024"), ("Simon_and", "css1024"), ("Saha", "css1024"), ("doc-rfc", "pre_css1024"),
             ("table-wikipedia", "css1024")]

parser = argparse.ArgumentParser(description=(__doc__ or "").split("\n\n")[0])
parser.add_argument("run", help="a measure_*.json made by run_measure.py, or a strip_pixels.py copy")
parser.add_argument("cmd", choices=["sweep", "list", "jitter", "flat", "rows"])
parser.add_argument("cfg", nargs="?", default="css1024", help="list: the budget to show")
parser.add_argument("--cut", type=float, default=DEFAULT_CUT, help="MIN_BACKGROUND_EXACT_TOP64 (list, jitter and the port check)")
args = parser.parse_args()


def flat_graphic(s):  # isFlatGraphic
    return s["paletteTop8"] >= 0.8 and s["flatness"] >= 0.6


def reaches(r):
    b = r["bg"]
    return b["light"] and not b["transparent"] and not b["solid"] and not b["large"] and not b["photo"] and flat_graphic(r["stats"])


def name(r, n=40):
    return r["key"].split("/", 1)[1][:n]


run = json.load(open(args.run))
all_rows = [r for r in run["rows"] if "cfg" in r]  # rows that failed to decode have an error and no samples
rows = [r for r in all_rows if r["cfg"].startswith(("css", "pre_css"))]
if not rows or any("bg" not in r for r in rows):
    sys.exit("this run has no CSS rows with `bg` flags: measure again with the current measure.js (README, 'The CSS background path')")

if args.cut == DEFAULT_CUT:
    drift = sum((flat_graphic(r["stats"]) and r["stats"]["exactTop64"] >= DEFAULT_CUT) != r["bg"]["flat"] for r in rows)
    print(f"port vs the real isFlatBackgroundGraphic in the run: {len(rows) - drift}/{len(rows)} samples agree"
          + ("" if not drift else "  <-- OUT OF DATE: update flat_graphic()/DEFAULT_CUT from src/utils/image-triage.ts"))
else:
    print(f"(cut overridden: {args.cut}; the port is not checked against the real module)")

by_key: dict = {}
for r in all_rows:
    by_key.setdefault(r["key"], {})[r["cfg"]] = r

if args.cmd == "sweep":
    reach = [r for r in rows if reaches(r)]
    neg = [r for r in reach if r["cls"] in NEG]
    pos = [r for r in reach if r["cls"] not in NEG]
    print(f"{len(reach)} rows reach the gate: {len(neg)} product/photo rows, {len(pos)} chart/doc/logo rows")
    pre = [r for r in reach if r["cfg"].startswith("pre_")]
    print(f"  of which {len(pre)} rows are images resized to at most 512x512 first: " + ", ".join(sorted({name(r, 30) for r in pre})))
    print(f"  distinct images: {len({r['key'] for r in reach})} ({len({r['key'] for r in neg})} product/photo, {len({r['key'] for r in pos})} chart/doc/logo)")
    print("product/photo rows:")
    for r in sorted(neg, key=lambda r: (r["key"], r["cfg"])):
        print(f"  {name(r):40} {r['cfg']:12} {r['cw']}x{r['ch']} exactTop64 {r['stats']['exactTop64']:.3f} flat {r['stats']['flatness']:.2f}")
    print("lowest exactTop64 among chart/doc/logo rows:")
    for r in sorted(pos, key=lambda r: r["stats"]["exactTop64"])[:8]:
        print(f"  {name(r):40} {r['cfg']:12} {r['cw']}x{r['ch']} exactTop64 {r['stats']['exactTop64']:.3f} flat {r['stats']['flatness']:.2f}")
    print("\nbad = products and photos still inverted (should be 0); cost = charts, documents and logos that stop being inverted (0 is best)")
    print(f"{'T':>5} {'bad':>4} {'cost':>5}")
    for t in sorted({0.80, 0.82, 0.84, 0.85, 0.86, 0.87, 0.88, 0.90, args.cut}):
        bad = sum(1 for r in neg if r["stats"]["exactTop64"] >= t)
        cost = sum(1 for r in pos if r["stats"]["exactTop64"] < t)
        print(f"{t:>5.2f} {bad:>4} {cost:>5}{'  <- the cut' if t == args.cut else ''}")

elif args.cmd == "list":
    print(f"{args.cfg}: L=isLight T=isTransparent S=solid B=isLarge (overlaid, never reaches the gate) J=JPEG; REACH = reaches the gate, INV = inverted at the cut {args.cut}")
    print(f"{'class':16} {'file':44} {'wxh':>9} {'sample':>7} L T S B J  nearW  pal8  flat  e64   REACH INV")
    for r in sorted((r for r in rows if r["cfg"] == args.cfg), key=lambda r: (r["cls"], r["key"])):
        s, b = r["stats"], r["bg"]
        reach = reaches(r)
        print(f"{r['cls']:16} {name(r, 44):44} {r['w']:>4}x{r['h']:<4} {r['cw']:>3}x{r['ch']:<3} {int(b['light'])} {int(b['transparent'])} {int(b['solid'])} {int(b['large'])} {int(b['photo'])} "
              f"{s['nearWhite']:.2f}  {s['paletteTop8']:.2f}  {s['flatness']:.2f}  {s['exactTop64']:.2f}  {'REACH' if reach else '     '} {'INV' if reach and s['exactTop64'] >= args.cut else ''}")

elif args.cmd == "jitter":
    print(f"every image that reaches the gate at ANY budget: exactTop64 [flatness], * = reaches it and is inverted (cut {args.cut}), - = reaches it and is held")
    print(f"{'class':16} {'file':34} " + " ".join(f"{c[3:]:>11}" for c in BUDGETS))
    for key, d in sorted(by_key.items(), key=lambda kv: (kv[1]["css1024"]["cls"], kv[0])):
        if not any(reaches(d[c]) for c in BUDGETS):
            continue
        cells = []
        for c in BUDGETS:
            r = d[c]
            mark = ("*" if r["stats"]["exactTop64"] >= args.cut else "-") if reaches(r) else " "
            cells.append(f"{r['stats']['exactTop64']:.2f}[{r['stats']['flatness']:.2f}]{mark}")
        print(f"{d['css1024']['cls']:16} {key.split('/', 1)[1][:34]:34} " + " ".join(f"{x:>11}" for x in cells))

elif args.cmd == "flat":
    print("flatness of the light, non-transparent products at the CSS sample (css1024) against the 64 px one (side64)")
    lo: dict = {"css": [], "64": []}
    print(f"{'file':44} {'nearW':>5} {'flat@32':>8} {'flat@64':>8}")
    for key, d in sorted(by_key.items()):
        if "css1024" not in d or "side64" not in d or not d["css1024"]["cls"].startswith("product"):
            continue
        a, b = d["css1024"]["stats"], d["side64"]["stats"]
        if a["transparent"] >= 0.1 or a["nearWhite"] < 0.45:
            continue  # the ones the diagram rule can reach: mostly white, opaque
        lo["css"].append(a["flatness"])
        lo["64"].append(b["flatness"])
        print(f"{key.split('/', 1)[1][:44]:44} {a['nearWhite']:5.2f} {a['flatness']:8.2f} {b['flatness']:8.2f}")
    print(f"range @32: {min(lo['css']):.2f} {max(lo['css']):.2f}   @64: {min(lo['64']):.2f} {max(lo['64']):.2f}")

else:  # rows
    for frag, cfg in UNIT_ROWS:
        found = [r for r in rows if r["cfg"] == cfg and frag in r["key"]]
        if not found:
            print(f"{frag:16} {cfg:12} MISSING")
        for r in found:
            s = r["stats"]
            print(f"{frag:16} {cfg:12} {r['cw']}x{r['ch']}  real({s['opaque']:.2f}, {s['transparent']:.2f}, {s['meanY']:.2f}, {s['nearWhite']:.2f}, {s['dark']:.2f}, {s['paletteTop8']:.2f}, {s['flatness']:.2f}, {s['exactTop64']:.3f})")

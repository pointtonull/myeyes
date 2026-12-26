"""Verdicts of triageImage over the measured corpus, with sampling jitter: does a threshold still hold?

    python3 -I verdicts.py RUN.json [--timing OLD_RUN.json] [--line-art-flatness 0.35] [--exact64 0.86]

Per image: the verdict at side 64 and the set of verdicts over sides 48/56/64/72/80, flagged when it breaks the
expectation of its class: products, photos and cut-outs (dark or light) must never invert; wordmarks must (rendered >= 48 px).

The rule is PORTED below (`verdict`); the stats are the real module's. The two thresholds can be tried with the
flags (the defaults are the ones in src/utils/image-triage.ts at adr/0003). With the defaults, the port is checked
against the real `triageImage` verdict that measure.js stores in each row (runs made before that field existed
have none, and are not checked): a mismatch means src/utils/image-triage.ts changed and this port must follow.
"""
import argparse
import json
import statistics

SIDES = ["side48", "side56", "side64", "side72", "side80"]
NEVER = {"product-lossy", "product-lossless", "photo", "dark-cutout", "light-cutout"}
RENDERED_SIDE = 200  # as the tests' BIG: every image treated as rendered big, so the >= 48 px rules apply
# wordmarks that never enter the dark-art branch: a limit of its entry test (grey lettering, white parts, too little
# transparency), known and left as it was in adr/0003. Not counted as violations.
KNOWN_LIMITS = ("Black_Grey_SealGate", "Brooklyn_Paper_Masthead", "Clarion-Ledger", "Collie_Mail", "Giant_Pictures_Logo")

parser = argparse.ArgumentParser(description=(__doc__ or "").split("\n\n")[0])
parser.add_argument("run", help="a measure_*.json made by run_measure.py")
parser.add_argument("--timing", metavar="OLD_RUN", help="also compare imageStats timings with an older run")
parser.add_argument("--line-art-flatness", type=float, default=0.35, help="MIN_LINE_ART_FLATNESS (dark art on transparency, >= 48 px)")
parser.add_argument("--exact64", type=float, default=0.86, help="MIN_DIAGRAM_EXACT_TOP64 (the diagram rule on white)")
args = parser.parse_args()
DEFAULTS = (args.line_art_flatness, args.exact64) == (0.35, 0.86)


def verdict(s, side, photo):
    if s["opaque"] < 0.02:
        return "none/empty"
    dark_art = s["dark"] >= 0.7 or (s["dark"] >= 0.35 and s["nearWhite"] < 0.05)
    if s["transparent"] >= 0.3 and dark_art:
        if side < 12:
            return "none/small"
        return "invert/dark" if side < 48 or s["flatness"] >= args.line_art_flatness else "none/ok"
    if side < 48:
        return "none/small"
    flat = s["paletteTop8"] >= 0.8 and s["flatness"] >= 0.6
    if not photo and s["transparent"] < 0.3 and s["nearWhite"] >= 0.45 and flat and s["exactTop64"] >= args.exact64:
        return "invert/diagram"
    if s["nearWhite"] >= 0.3:
        return "glare"
    if s["meanY"] >= 0.45:
        # what a cut-out paints is its opaque share of the box, the rest is the page (adr/0017)
        if s["meanY"] * s["opaque"] < 0.45:
            return "none/light-cut-out"
        # a bright subject on a white backdrop, not a cut-out (adr/0018)
        return "glare" if s.get("borderNearWhite", 0) >= 0.5 and s["transparent"] < 0.3 else "dim"
    # a dark subject on a white backdrop (adr/0016); runs made before the stat existed lack it
    # not for a cut-out: its ring is the object's own edge pixels (adr/0018, amended 2026-12-23)
    return "glare" if s.get("borderNearWhite", 0) >= 0.5 and s["transparent"] < 0.3 else "none/ok"


run = json.load(open(args.run))
by_key: dict = {}
for r in run["rows"]:
    if "cfg" in r:  # rows that failed to decode have an error and no samples
        by_key.setdefault(r["key"], {})[r["cfg"]] = r
bad = known = 0
drift = checked = 0
print(f"{'class':16} {'file':40} {'e64':>5}  side64          over sides 48..80")
for key, d in sorted(by_key.items(), key=lambda kv: (kv[1]["side64"]["cls"], kv[0])):
    r = d["side64"]
    photo = key.lower().endswith((".jpg", ".jpeg"))
    seen = sorted({verdict(d[c]["stats"], RENDERED_SIDE, photo) for c in SIDES})
    v64 = verdict(r["stats"], RENDERED_SIDE, photo)
    for c in SIDES:
        if DEFAULTS and "triage" in d[c]:
            checked += 1
            drift += verdict(d[c]["stats"], RENDERED_SIDE, photo).split("/")[0] != d[c]["triage"].split("/")[0]
    flag = ""
    inverts = [v for v in seen if v.startswith("invert")]
    if r["cls"] in NEVER and inverts:
        flag = "  <-- INVERTS"
        bad += 1
    if r["cls"] == "wordmark" and len(inverts) != len(seen):
        if key.split("/", 1)[1].startswith(KNOWN_LIMITS):
            flag = "  (known limit, adr/0003)"
            known += 1
        else:
            flag = "  <-- not always inverted"
            bad += 1
    print(f"{r['cls']:16} {key.split('/', 1)[1][:40]:40} {r['stats']['exactTop64']:5.2f}  {v64:15} {','.join(seen)}{flag}")
print(f"violations: {bad} (and {known} known limits)")
if not DEFAULTS:
    print(f"(thresholds overridden: flatness {args.line_art_flatness}, exact64 {args.exact64}; the port is not checked against the real module)")
elif checked:
    print(f"port vs the real triageImage in the run: {checked - drift}/{checked} samples agree" + ("" if not drift else "  <-- OUT OF DATE: update verdict() from src/utils/image-triage.ts"))
else:
    print("port vs the real triageImage: not checked (this run has no `triage` field; re-measure with the current measure.js)")

if args.timing:
    old = json.load(open(args.timing))
    for cfg in ("side64", "side128"):
        new_ms = [r["ms_stats"] for r in run["rows"] if r.get("cfg") == cfg]
        old_ms = [r["ms_stats"] for r in old["rows"] if r.get("cfg") == cfg]
        draw = [r["ms_draw"] for r in run["rows"] if r.get("cfg") == cfg]
        print(f"{cfg}: imageStats median {statistics.median(old_ms):.3f} ms -> {statistics.median(new_ms):.3f} ms (p90 {sorted(old_ms)[int(len(old_ms) * .9)]:.3f} -> {sorted(new_ms)[int(len(new_ms) * .9)]:.3f}); draw+getImageData median {statistics.median(draw):.3f} ms")

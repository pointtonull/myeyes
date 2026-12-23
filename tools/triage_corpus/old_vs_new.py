"""Old rules vs new rules over the measured corpus: every (image, sample side) where the verdict class changes.

    python3 -I old_vs_new.py RUN.json
"""
import json
import sys

SIDES = ["side48", "side56", "side64", "side72", "side80"]
RENDERED_SIDE = 200


def verdict(s, photo, new):
    if s["opaque"] < 0.02:
        return "none"
    flat = s["paletteTop8"] >= 0.8 and s["flatness"] >= 0.6
    dark_art = s["dark"] >= 0.7 or (s["dark"] >= 0.35 and s["nearWhite"] < 0.05)
    if s["transparent"] >= 0.3 and dark_art:
        ok = s["flatness"] >= 0.35 if new else flat
        return "invert" if ok else "none"
    if not photo and s["transparent"] < 0.3 and s["nearWhite"] >= 0.45 and flat and (not new or s["exactTop64"] >= 0.86):
        return "invert"
    if s["nearWhite"] >= 0.3:
        return "glare"
    if s["meanY"] >= 0.45:
        # what a cut-out paints is its opaque share of the box, the rest is the page (adr/0017)
        if new and s["meanY"] * s["opaque"] < 0.45:
            return "none"
        # a bright subject on a white backdrop, not a cut-out (adr/0018)
        return "glare" if new and s.get("borderNearWhite", 0) >= 0.5 and s["transparent"] < 0.3 else "dim"
    # a dark subject on a white backdrop (adr/0016); runs made before the stat existed lack it
    # not for a cut-out: its ring is the object's own edge pixels (adr/0018, amended 2026-12-23)
    return "glare" if new and s.get("borderNearWhite", 0) >= 0.5 and s["transparent"] < 0.3 else "none"


run = json.load(open(sys.argv[1]))
rows = [r for r in run["rows"] if r.get("cfg") in SIDES]
changed = {}
for r in rows:
    photo = r["key"].lower().endswith((".jpg", ".jpeg"))
    o, n = verdict(r["stats"], photo, False), verdict(r["stats"], photo, True)
    changed.setdefault((r["cls"], r["key"].split("/", 1)[1][:44]), []).append((r["cfg"], o, n))
print(f"{'class':16} {'file':44} per side 48/56/64/72/80: old->new (only where it differs)")
for (cls, name), lst in sorted(changed.items()):
    diffs = [f"{c[4:]}:{o}->{n}" for c, o, n in lst if o != n]
    if diffs:
        print(f"{cls:16} {name:44} {' '.join(diffs)}")

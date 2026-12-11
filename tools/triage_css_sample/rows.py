"""Print real stats rows (the tests' real() argument order) for chosen images and sample budgets.

    python3 -I rows.py css_run2.json
"""
import json
import sys

run = json.load(open(sys.argv[1]))
WANT = [("8_bottles", "css784"), ("8_bottles", "css1024"), ("8_bottles", "css2304"), ("StatCounter", "css2304"), ("StatCounter", "css1024"),
        ("Human_Traffic", "css1024"), ("Content_Transl", "css1024"), ("Simon_and", "css1024"), ("Saha", "css1024"), ("doc-rfc", "pre_css1024"), ("table-wikipedia", "css1024")]
for frag, cfg in WANT:
    for r in run["rows"]:
        if r.get("cfg") == cfg and frag in r["key"]:
            s = r["stats"]
            print(f"{frag:16} {cfg:12} {r['cw']}x{r['ch']}  real({s['opaque']:.2f}, {s['transparent']:.2f}, {s['meanY']:.2f}, {s['nearWhite']:.2f}, {s['dark']:.2f}, {s['paletteTop8']:.2f}, {s['flatness']:.2f}, {s['exactTop64']:.3f})")

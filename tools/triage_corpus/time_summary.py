"""Summarise the Firefox A/B timing runs (ms_stats = mean of 29 calls per sample, in ms).

    python3 -I time_summary.py label=file.json ...
"""
import json
import statistics
import sys

for arg in sys.argv[1:]:
    label, path = arg.split("=", 1)
    run = json.load(open(path))
    out = [f"{label:10}"]
    for cfg in ("side64", "side128"):
        us = sorted(r["ms_stats"] * 1000 for r in run["rows"] if r.get("cfg") == cfg)
        draw = sorted(r["ms_draw"] * 1000 for r in run["rows"] if r.get("cfg") == cfg)
        out.append(f"{cfg}: imageStats median {statistics.median(us):5.0f} us p90 {us[int(len(us) * .9)]:5.0f} us (draw+read median {statistics.median(draw):4.0f} us)")
    print("  ".join(out))

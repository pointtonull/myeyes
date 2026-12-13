"""Copy a measured run without the pixels (and the timings), keeping what is safe to commit: stats, flags, verdicts.

    python3 -I strip_pixels.py RUN.json OUT.stats.json [CFG ...]

A run holds the raw pixels of every sample, which are other people's images (it stays outside the repo). The stats
and flags are numbers only. The timings (`ms_*`) are one machine's and are dropped too. With CFG names (side64
css1024 ...) only those samples are kept. `css_gate.py` reads a stripped copy as it reads the run; what needs the
pixels (`features.py`, `pivot.py`, `darkart.py`, `gate_eval.py` and the timing scripts) does not.
"""
import json
import pathlib
import sys

if len(sys.argv) < 3:
    sys.exit(__doc__)
src, dst, keep = pathlib.Path(sys.argv[1]), pathlib.Path(sys.argv[2]), set(sys.argv[3:])
run = json.loads(src.read_text())
DROP = {"raw", "ms_draw", "ms_stats"}
rows = [{k: v for k, v in r.items() if k not in DROP} for r in run["rows"] if not keep or r.get("cfg") in keep]
dst.write_text(json.dumps({"engine": run["engine"], "rows": rows}, separators=(",", ":")) + "\n")
print(f"wrote {len(rows)} of {len(run['rows'])} rows, no pixels, to {dst}")

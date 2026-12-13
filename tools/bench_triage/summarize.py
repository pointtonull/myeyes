"""Summarize the Firefox benchmark runs: browser work vs compute per image, and the probe split."""
import json
import pathlib
import sys

folder = pathlib.Path(__file__).parent
for name in sys.argv[1:]:
    r = json.loads((folder / name).read_text())
    print(name, "|", r["engine"].split(") ")[-1])
    for side, kinds in r["image"].items():
        for kind, v in kinds.items():
            browser = v["draw_us"] + v["getImageData_us"]
            share = v["imageStats_us"] / (browser + v["imageStats_us"])
            print(
                f"  {side} {kind:5} browser(draw+get)={browser:7.1f}us  imageStats={v['imageStats_us']:7.1f}us"
                f" ({share:.0%} of the pair)  fastJS={v['imageStatsFastJS_us']:6.1f}us"
                f"  speedup={v['imageStats_us'] / v['imageStatsFastJS_us']:.1f}x  same={v['sameResult']}"
            )
    p = r["probe"]
    compute = p["composite_plus_luminance_us"]
    print(
        f"  probe: warm full pass={p['warm_full_us'] / 1000:.1f}ms  elementsFromPoint x160={p['elementsFromPoint_x160_us'] / 1000:.1f}ms"
        f"  dom reads only={p['warm_dom_reads_only_us'] / 1000:.1f}ms  cold first pass={p['cold_full_ms']}ms"
        f"  composite+luminance={compute:.0f}us ({compute / p['warm_full_us']:.2%} of a pass)"
    )

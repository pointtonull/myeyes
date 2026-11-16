#!/usr/bin/env python3
"""Generate MyEyes! toolbar/app icons from the UI kit's SVGs.

Regenerate with:
    python3 tools/gen_icons.py
Outputs me_*.png into src/icons/. Requires rsvg-convert (librsvg) + Pillow.

Sources (brand/ui-kit/):
  brand/logo-mark.svg      gradient glasses — app tiles (me_16/48/128)

The toolbar glasses are NOT the kit mark as is. The kit's glasses are 2.2:1, so
in the square toolbar slot (16 px, 32 px on hi-dpi) they fill the full width but
only ~45% of the height and read as tiny. TOOLBAR_SVG redraws the same glasses
(same lens width, stroke, gradient and bridge) with taller lenses so they fill
~70% of the height. Edit the numbers there to tune it.

Outputs:
  base      glasses on a dark rounded tile -> me_16/48/128.png (app/menus)
  active    tall gradient glasses           -> me_active_19/38.png
  inactive  tall grey > < glasses           -> me_inactive_19/38.png
            (MyEyes isn't darkening the current tab; see icon-manager.ts)
"""
import os
import subprocess
import tempfile

from PIL import Image, ImageDraw

HERE = os.path.dirname(os.path.abspath(__file__))
KIT = os.path.join(HERE, "..", "brand", "ui-kit")
MARK = os.path.join(KIT, "brand", "logo-mark.svg")
OUT = os.path.join(HERE, "..", "src", "icons")

BG_DARK = (0x15, 0x15, 0x2F, 255)  # palette.json background
SS = 4                             # supersample for crisp compositing

# Toolbar glasses: lenses 24 wide x 36 tall (the kit's are 24 x 22), stroke 5,
# viewBox cropped to the artwork (60 wide, centred on the lenses) so the glasses
# fill the icon's width.
GREY = "#a5a0bd"  # the kit's disabled grey, solid so it shows on light toolbars
TOOLBAR_SVG = """<svg xmlns="http://www.w3.org/2000/svg" viewBox="2 2 60 60">
<defs><linearGradient id="g"><stop stop-color="#46e0f5"/><stop offset="1" stop-color="#ef55ed"/></linearGradient></defs>
<rect x="5" y="14" width="24" height="36" rx="10" fill="none" stroke="{stroke}" stroke-width="5"/>
<rect x="35" y="14" width="24" height="36" rx="10" fill="none" stroke="{stroke}" stroke-width="5"/>
<path d="M29 21 Q32 16 35 21" fill="none" stroke="{stroke}" stroke-width="5"/>{extra}
</svg>"""
SQUINT = (
    '\n<path d="M12 25l10 7-10 7M52 25l-10 7 10 7" fill="none" stroke="' + GREY +
    '" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>'
)


def toolbar_svg(active):
    return TOOLBAR_SVG.format(stroke="url(#g)" if active else GREY, extra="" if active else SQUINT)


def rasterize(svg, size):
    """Render an SVG (a file path, or markup) to an RGBA PIL image, size x size, transparent bg."""
    fd, tmp = tempfile.mkstemp(suffix=".png")
    os.close(fd)
    if svg.lstrip().startswith("<"):
        subprocess.run(["rsvg-convert", "-w", str(size), "-h", str(size), "-o", tmp], input=svg.encode(), check=True)
    else:
        subprocess.run(["rsvg-convert", "-w", str(size), "-h", str(size), svg, "-o", tmp], check=True)
    img = Image.open(tmp).convert("RGBA")
    os.remove(tmp)
    return img


def app_tile(size):
    """The glasses mark centred on a dark rounded square."""
    n = size * SS
    tile = Image.new("RGBA", (n, n), (0, 0, 0, 0))
    ImageDraw.Draw(tile).rounded_rectangle([0, 0, n - 1, n - 1], radius=0.22 * n, fill=BG_DARK)
    glasses = rasterize(MARK, int(n * 0.86))
    off = (n - glasses.width) // 2
    tile.alpha_composite(glasses, (off, off))
    return tile.resize((size, size), Image.Resampling.LANCZOS)


JOBS = [
    (16, "base", "me_16.png"),
    (48, "base", "me_48.png"),
    (128, "base", "me_128.png"),
    (19, "active", "me_active_19.png"),
    (38, "active", "me_active_38.png"),
    (19, "inactive", "me_inactive_19.png"),
    (38, "inactive", "me_inactive_38.png"),
]


def main():
    os.makedirs(OUT, exist_ok=True)
    for size, variant, name in JOBS:
        if variant == "base":
            img = app_tile(size)
        else:
            img = rasterize(toolbar_svg(variant == "active"), size)
        img.save(os.path.join(OUT, name))
        print("wrote", name)


if __name__ == "__main__":
    main()

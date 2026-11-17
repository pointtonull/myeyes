#!/usr/bin/env python3
"""Generate MyEyes! toolbar/app icons from their SVG sources.

Regenerate with:
    python3 tools/gen_icons.py
Outputs me_*.png into src/icons/. Requires rsvg-convert (librsvg) + Pillow.

Sources:
  brand/ui-kit/brand/logo-mark.svg   gradient glasses — app tiles (me_16/48/128)
  brand/toolbar-icons/*.svg          the four toolbar states (see its README)

Outputs:
  base     glasses on a dark rounded tile -> me_16/48/128.png (app/menus)
  toolbar  one icon per state and size     -> me_<state>_<size>.png, with state
           one of converting, already_dark, disabled_dark, disabled_bright
           (which a page gets: src/utils/toolbar-icon.ts; shown by
           src/background/icon-manager.ts) and size 16/24/32/48 (the browser
           picks the nearest to the screen's pixel ratio).
"""
import os
import subprocess
import tempfile

from PIL import Image, ImageDraw

HERE = os.path.dirname(os.path.abspath(__file__))
KIT = os.path.join(HERE, "..", "brand", "ui-kit")
MARK = os.path.join(KIT, "brand", "logo-mark.svg")
TOOLBAR = os.path.join(HERE, "..", "brand", "toolbar-icons")
OUT = os.path.join(HERE, "..", "src", "icons")

BG_DARK = (0x15, 0x15, 0x2F, 255)  # palette.json background
SS = 4                             # supersample for crisp compositing

# state -> its SVG in brand/toolbar-icons/
TOOLBAR_STATES = {
    "converting": "enabled_converting.svg",
    "already_dark": "enabled_already_dark.svg",
    "disabled_dark": "disabled_dark.svg",
    "disabled_bright": "disabled_bright.svg",
}
TOOLBAR_SIZES = (16, 24, 32, 48)


def rasterize(svg, size):
    """Render an SVG file to an RGBA PIL image, size x size, transparent bg."""
    fd, tmp = tempfile.mkstemp(suffix=".png")
    os.close(fd)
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


def main():
    os.makedirs(OUT, exist_ok=True)
    for size in (16, 48, 128):
        name = f"me_{size}.png"
        app_tile(size).save(os.path.join(OUT, name))
        print("wrote", name)
    for state, svg in TOOLBAR_STATES.items():
        for size in TOOLBAR_SIZES:
            name = f"me_{state}_{size}.png"
            rasterize(os.path.join(TOOLBAR, svg), size).save(os.path.join(OUT, name))
            print("wrote", name)


if __name__ == "__main__":
    main()

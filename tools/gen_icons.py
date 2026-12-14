#!/usr/bin/env python3
"""Generate MyEyes! toolbar/app icons from their SVG sources.

Regenerate with:
    python3 tools/gen_icons.py
Outputs me_*.png into src/icons/. Requires rsvg-convert (librsvg) + Pillow.

Sources:
  brand/app-icon.png                 256 px app icon: the blob mascot's face, cut
                                     from brand/reference/landing-mockup.png by
                                     tools/icon_options.py (option c, chosen
                                     2026-12-14 over the glasses-on-tile)
  brand/toolbar-icons/*.svg          the four toolbar states (see its README)

Outputs:
  base     the app icon, downscaled        -> me_16/48/128.png (app/menus, AMO)
  toolbar  one icon per state and size     -> me_<state>_<size>.png, with state
           one of converting, already_dark, disabled_dark, disabled_bright
           (which a page gets: src/utils/toolbar-icon.ts; shown by
           src/background/icon-manager.ts) and size 16/24/32/48 (the browser
           picks the nearest to the screen's pixel ratio).
"""
import os
import subprocess
import tempfile

from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
APP_ICON = os.path.join(HERE, "..", "brand", "app-icon.png")
TOOLBAR = os.path.join(HERE, "..", "brand", "toolbar-icons")
OUT = os.path.join(HERE, "..", "src", "icons")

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
    """The app icon (already a rounded tile) at size x size."""
    return Image.open(APP_ICON).convert("RGBA").resize((size, size), Image.Resampling.LANCZOS)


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

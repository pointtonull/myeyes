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
                                     The thin black outline and drop shadow are
                                     added here, so the SVGs stay as drawn.

Outputs:
  base     the app icon, downscaled        -> me_16/48/128.png (app/menus, AMO)
  toolbar  one icon per state and size     -> me_<state>_<size>.png, with state
           one of converting, already_dark, disabled_dark, disabled_bright
           (which a page gets: src/utils/toolbar-icon.ts; shown by
           src/background/icon-manager.ts) and size 16/24/32/48 (the browser
           picks the nearest to the screen's pixel ratio).
"""
import copy
import io
import os
import subprocess
import xml.etree.ElementTree as ET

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

# The toolbar icons' outline and shadow, in the SVGs' 64 units. A toolbar's colour is the
# theme's, so the icon cannot count on it for contrast.
OUTLINE = 4.5  # added to each stroke of the black copy underneath; half shows on each side
# One box for all four states, so the glasses keep their size and place when the state
# changes. It holds the outline above the rays and the shadow below the lenses (94% size).
VIEW_BOX = "-2 -3 68 68"
SHADOW = (
    '<filter xmlns="http://www.w3.org/2000/svg" id="shadow" filterUnits="userSpaceOnUse"'
    ' x="-16" y="-16" width="96" height="96" color-interpolation-filters="sRGB">'
    '<feGaussianBlur in="SourceAlpha" stdDeviation="1.5"/><feOffset dy="3"/>'
    '<feComponentTransfer result="blur"><feFuncA type="linear" slope="2"/></feComponentTransfer>'
    '<feFlood flood-color="black" flood-opacity="0.85"/><feComposite in2="blur" operator="in"/>'
    '<feMerge><feMergeNode/><feMergeNode in="SourceGraphic"/></feMerge></filter>'
)


def outlined(path):
    """The SVG at `path` with a black outline and a drop shadow behind its strokes."""
    ET.register_namespace("", "http://www.w3.org/2000/svg")
    root = ET.parse(path).getroot()
    root.set("viewBox", VIEW_BOX)
    art = [element for element in root if not element.tag.endswith("}defs")]
    under = [copy.deepcopy(element) for element in art]
    for element in under:
        element.set("stroke", "black")
        element.set("stroke-width", f"{float(element.get('stroke-width')) + OUTLINE:g}")
    for element in art:
        root.remove(element)
    group = ET.Element("{http://www.w3.org/2000/svg}g", filter="url(#shadow)")
    group.extend(under + art)  # every outline below every colour, so none crosses a lens
    root.extend([ET.fromstring(SHADOW), group])
    return ET.tostring(root)


def rasterize(svg, size):
    """Render SVG bytes to an RGBA PIL image, size x size, transparent bg."""
    png = subprocess.run(
        ["rsvg-convert", "-w", str(size), "-h", str(size)],
        input=svg, capture_output=True, check=True,
    ).stdout
    return Image.open(io.BytesIO(png)).convert("RGBA")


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
        drawn = outlined(os.path.join(TOOLBAR, svg))
        for size in TOOLBAR_SIZES:
            name = f"me_{state}_{size}.png"
            rasterize(drawn, size).save(os.path.join(OUT, name))
            print("wrote", name)


if __name__ == "__main__":
    main()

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
Every output gets a thin black outline and a drop shadow, added here so the
sources stay as drawn.

Outputs:
  base     the app icon, on a smaller tile -> me_16/48/128.png (app/menus, AMO)
  toolbar  one icon per state and size     -> me_<state>_<size>.png, with state
           one of converting, already_dark, disabled_dark, disabled_bright
           (which a page gets: src/utils/toolbar-icon.ts; shown by
           src/background/icon-manager.ts) and size 16/24/32/48 (the browser
           picks the nearest to the screen's pixel ratio).
"""
import copy
import io
import math
import os
import subprocess
import xml.etree.ElementTree as ET

from PIL import Image, ImageChops, ImageFilter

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
# The app icon's outline and shadow, in px of a 256 canvas. Its art fills the whole square,
# so the tile shrinks and sits high, to leave room below for the shadow.
APP_TILE, APP_AT = 224, (16, 10)
APP_OUTLINE, APP_DROP, APP_BLUR = 8, 11, 5.6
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
    """The SVG at `path` with a black outline and a drop shadow behind its strokes and filled shapes.

    A shape that must not be filled says fill="none", as SVG's own default fill is black."""
    ET.register_namespace("", "http://www.w3.org/2000/svg")
    root = ET.parse(path).getroot()
    root.set("viewBox", VIEW_BOX)
    art = [element for element in root if not element.tag.endswith("}defs")]
    under = [copy.deepcopy(element) for element in art]
    for element in under:
        element.set("stroke", "black")
        element.set("stroke-width", f"{float(element.get('stroke-width', 0)) + OUTLINE:g}")
        element.set("stroke-linejoin", "round")
        if element.get("fill") != "none":
            element.set("fill", "black")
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


def moved(mask, dx, dy):
    """The mask shifted by (dx, dy), empty where nothing moves in."""
    return mask.transform(mask.size, Image.Transform.AFFINE, (1, 0, -dx, 0, 1, -dy))


def app_icon():
    """The app icon (a rounded tile) on a 256 px canvas with its outline and drop shadow."""
    tile = Image.new("RGBA", (256, 256))
    art = Image.open(APP_ICON).convert("RGBA")
    tile.paste(art.resize((APP_TILE, APP_TILE), Image.Resampling.LANCZOS), APP_AT)
    alpha = tile.getchannel("A")
    ring = alpha
    for degrees in range(0, 360, 5):  # a round dilation: the tile's shape shifted all round a circle
        angle = math.radians(degrees)
        ring = ImageChops.lighter(ring, moved(alpha, APP_OUTLINE * math.cos(angle), APP_OUTLINE * math.sin(angle)))
    blurred = moved(ring, 0, APP_DROP).filter(ImageFilter.GaussianBlur(APP_BLUR))
    shadow = blurred.point([round(min(255, a * 2) * 0.85) for a in range(256)])  # as SHADOW: alpha doubled, 0.85
    icon = Image.new("RGBA", tile.size)
    for mask in (shadow, ring):
        black = Image.new("RGBA", tile.size, "black")
        black.putalpha(mask)
        icon.alpha_composite(black)
    icon.alpha_composite(tile)
    return icon


def main():
    os.makedirs(OUT, exist_ok=True)
    icon = app_icon()
    for size in (16, 48, 128):
        name = f"me_{size}.png"
        icon.resize((size, size), Image.Resampling.LANCZOS).save(os.path.join(OUT, name))
        print("wrote", name)
    for state, svg in TOOLBAR_STATES.items():
        drawn = outlined(os.path.join(TOOLBAR, svg))
        for size in TOOLBAR_SIZES:
            name = f"me_{state}_{size}.png"
            rasterize(drawn, size).save(os.path.join(OUT, name))
            print("wrote", name)


if __name__ == "__main__":
    main()

#!/usr/bin/env python3
"""Draw the solid-colour redesign options of the toolbar icon, and a picture of each to choose from.

    python3 tools/toolbar_options.py --out DIR

Writes each option's four state SVGs to brand/toolbar-options/<option>/, under the file names of
brand/toolbar-icons/ (so a chosen set is copied there as it is), and DIR/<option>.png: the four
states on three toolbar colours, large and at the true 32 and 16 px, with gen_icons.py's outline and
shadow. DIR/0-current.png shows the shipped set the same way. Prints the picture paths.

Every option has one flat colour per state, the four being colours of the shipped set.

Needs Pillow and rsvg-convert (librsvg), like gen_icons.py.
"""
import argparse
import os

from PIL import Image, ImageDraw, ImageFont

import gen_icons

OPTIONS = os.path.join(gen_icons.HERE, "..", "brand", "toolbar-options")
FONT = "/System/Library/Fonts/Helvetica.ttc"

AMBER, TEAL, VIOLET, GREY = "#b38400", "#009aa9", "#8b69c3", "#80808c"
# state -> (colour, MyEyes is on for the site, column title)
STATES = {
    "converting": (AMBER, True, "darkening"),
    "already_dark": (TEAL, True, "already dark"),
    "disabled_dark": (VIOLET, False, "off, dark page"),
    "disabled_bright": (GREY, False, "off, light page"),
}
# (name, background, ink of the labels); the red is the theme of Carlos's Chrome
TOOLBARS = [
    ("dark", (0x2B, 0x2A, 0x33), (0xC8, 0xC8, 0xD2)),
    ("light", (0xF9, 0xF9, 0xFB), (0x4A, 0x4A, 0x55)),
    ("red", (0xA3, 0x20, 0x2D), (0xF0, 0xD8, 0xDA)),
]


def filled(d, colour):
    return f'<path d="{d}" fill="{colour}" fill-rule="evenodd"/>'


def line(d, colour, width):
    return f'<path d="{d}" fill="none" stroke="{colour}" stroke-width="{width:g}" stroke-linecap="round"/>'


def circle(cx, cy, r):
    """A circle as path data, so a shape can cut it out of another."""
    return f"M{cx - r:g} {cy:g}a{r:g} {r:g} 0 1 0 {2 * r:g} 0a{r:g} {r:g} 0 1 0 {-2 * r:g} 0Z"


def rays(colour):
    return "".join(line(d, colour, 7) for d in ("M21 14L17 6", "M32 12V4", "M43 14L47 6"))


def one_colour_glasses(colour, on):
    """Today's shape and place, one colour, a little heavier."""
    cy = 39 if on else 32
    lenses = "".join(
        f'<ellipse cx="{cx}" cy="{cy}" rx="11.5" ry="13" fill="none" stroke="{colour}" stroke-width="8"/>'
        for cx in (17, 47)
    )
    bridge = line(f"M29 {cy - 2}Q32 {cy - 6} 35 {cy - 2}", colour, 7)
    return (rays(colour) if on else "") + lenses + bridge


def shades(colour, on):
    """Sunglasses with solid lenses; rays when on."""
    top = 24 if on else 18
    left = f"M2 {top + 4}Q2 {top} 7 {top}H23Q27 {top} 27 {top + 5}C27 {top + 19} 22 {top + 27} 15 {top + 27}C7 {top + 27} 2 {top + 18} 2 {top + 4}Z"
    right = f"M62 {top + 4}Q62 {top} 57 {top}H41Q37 {top} 37 {top + 5}C37 {top + 19} 42 {top + 27} 49 {top + 27}C57 {top + 27} 62 {top + 18} 62 {top + 4}Z"
    bridge = line(f"M25 {top + 5}Q32 {top} 39 {top + 5}", colour, 6)
    return (rays(colour) if on else "") + filled(left, colour) + filled(right, colour) + bridge


def solid_or_hollow(colour, on):
    """Big round lenses: solid when on, rings when off. No rays."""
    bridge = line("M25 30Q32 23 39 30", colour, 6)
    if on:
        return "".join(filled(circle(cx, 33, 12.5), colour) for cx in (14.5, 49.5)) + bridge
    rings = "".join(
        f'<circle cx="{cx}" cy="33" r="9" fill="none" stroke="{colour}" stroke-width="7"/>' for cx in (14.5, 49.5)
    )
    return rings + bridge


def goggles(colour, on):
    """One solid VR-style visor: eyes open when on, closed when off."""
    visor = (
        "M2 26Q2 13 17 13H47Q62 13 62 26V38Q62 52 49 52H43Q39 52 36 46Q34 42 32 42Q30 42 28 46Q25 52 21 52H15Q2 52 2 38Z"
    )
    if on:
        eyes = circle(18, 31, 8) + circle(46, 31, 8)
    else:
        eyes = "".join(f"M{x} 29h18a3 3 0 0 1 0 6h-18a3 3 0 0 1 0-6Z" for x in (9, 37))
    return filled(visor + eyes, colour)


def eye(colour, on):
    """My eyes: an open solid eye when on, a closed lid with lashes when off."""
    if on:
        almond = "M2 32C13 9 51 9 62 32C51 55 13 55 2 32Z" + circle(32, 32, 12.5)
        return filled(almond, colour) + filled(circle(32, 32, 6.5), colour)
    lid = line("M6 25C18 44 46 44 58 25", colour, 9)
    return lid + "".join(line(d, colour, 7) for d in ("M15 37L9 46", "M32 40V51", "M49 37L55 46"))


def blob(colour, on):
    """The mascot as one solid shape: dark glasses on when on, asleep when off."""
    body = "M32 4C49 4 55 19 55 33C55 43 62 47 62 52Q62 58 54 58H10Q2 58 2 52C2 47 9 43 9 33C9 19 15 4 32 4Z"
    if on:
        face = filled(circle(21.5, 27, 8.5) + circle(42.5, 27, 8.5), "black") + line("M28 26Q32 22 36 26", "black", 4)
    else:
        face = line("M15 26Q21 33 27 26", "black", 5) + line("M37 26Q43 33 49 26", "black", 5)
    return filled(body, colour) + face


DESIGNS = {
    "A-one-colour-glasses": ("A. Today's glasses, one colour", one_colour_glasses),
    "B-shades-with-rays": ("B. Solid sunglasses, rays when on", shades),
    "C-solid-or-hollow": ("C. Solid lenses on, rings off", solid_or_hollow),
    "D-goggles": ("D. VR visor, eyes open / closed", goggles),
    "E-eye": ("E. One eye, open / closed", eye),
    "F-blob": ("F. The blob, awake / asleep", blob),
}


def write_svgs():
    """brand/toolbar-options/<option>/<state file>: the sources, without outline or shadow."""
    for slug, (_, draw) in DESIGNS.items():
        folder = os.path.join(OPTIONS, slug)
        os.makedirs(folder, exist_ok=True)
        for state, (colour, on, _) in STATES.items():
            with open(os.path.join(folder, gen_icons.TOOLBAR_STATES[state]), "w", encoding="utf-8") as out:
                out.write(
                    '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64">'
                    f"{draw(colour, on)}</svg>\n"
                )


def font(size, bold=False):
    try:
        return ImageFont.truetype(FONT, size, index=1 if bold else 0)
    except OSError:
        return ImageFont.load_default(size=size)


def card(title, folder):
    """The set in `folder`: large on a dark toolbar, then at 32 and 16 px on each toolbar colour."""
    column, width, big = 150, 600, 112
    drawn = [gen_icons.outlined(os.path.join(folder, gen_icons.TOOLBAR_STATES[state])) for state in STATES]
    im = Image.new("RGBA", (width, 204 + 52 * len(TOOLBARS)), TOOLBARS[0][1] + (255,))
    d = ImageDraw.Draw(im)
    d.text((14, 12), title, font=font(24, bold=True), fill=(251, 251, 254))
    for n, (_, _, label) in enumerate(STATES.values()):
        d.text((n * column + column // 2, 58), label, font=font(16), fill=TOOLBARS[0][2], anchor="mm")
        im.alpha_composite(gen_icons.rasterize(drawn[n], big), (n * column + (column - big) // 2, 76))
    for row, (_, bg, _) in enumerate(TOOLBARS):
        y = 204 + row * 52
        d.rectangle((0, y, width, y + 51), fill=bg + (255,))
        for n, svg in enumerate(drawn):
            x = n * column + column // 2
            im.alpha_composite(gen_icons.rasterize(svg, 32), (x - 38, y + 10))
            im.alpha_composite(gen_icons.rasterize(svg, 16), (x + 14, y + 18))
    return im


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--out", required=True, help="directory for the pictures (created)")
    args = ap.parse_args()
    write_svgs()
    os.makedirs(args.out, exist_ok=True)
    sets = [("0-current", "0. Current", gen_icons.TOOLBAR)]
    sets += [(slug, title, os.path.join(OPTIONS, slug)) for slug, (title, _) in DESIGNS.items()]
    for slug, title, folder in sets:
        dest = os.path.join(args.out, slug + ".png")
        card(title, folder).save(dest)
        print(os.path.abspath(dest))


if __name__ == "__main__":
    main()

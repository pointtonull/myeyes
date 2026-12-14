#!/usr/bin/env python3
"""Build the MyEyes! app-icon options and a preview card for each.

    python3 tools/icon_options.py --out DIR

The options live in brand/icon-options/: hand-drawn SVGs (a, b, e, f) plus two
painted ones this script cuts from the brand art (c from the landing mockup, d
from the transparent mascot) and writes there as PNGs. For each option it then
writes DIR/<name>.png, a card that shows the icon the way it will be seen: big,
as the AMO listing header, and at 64/48/32/16 px on a dark and a light strip, so
a choice is made at the sizes that matter. Prints the card paths.

Needs Pillow and rsvg-convert (librsvg), like gen_icons.py.
"""
import argparse
import glob
import os
import subprocess
import tempfile

from PIL import Image, ImageDraw, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.join(HERE, "..")
OPTIONS = os.path.join(REPO, "brand", "icon-options")
LANDING = os.path.join(REPO, "brand", "reference", "landing-mockup.png")
MASCOT = os.path.join(REPO, "src", "ui", "assets", "images", "myeyes-mascot.png")

MASTER = 256
RADIUS = 0.22  # of the side, as gen_icons.py's app tile
BG_DARK = (0x15, 0x15, 0x2F)
PAGE_DARK = (0x2B, 0x2A, 0x33)   # Firefox/AMO dark surface
PAGE_LIGHT = (0xF9, 0xF9, 0xFB)
# landing-mockup crop around the blob's face (x0, y0, x1, y1), square
LANDING_BOX = (960, 105, 1340, 485)
FONT = "/System/Library/Fonts/Helvetica.ttc"


def rounded_mask(n):
    ss = 4
    mask = Image.new("L", (n * ss, n * ss), 0)
    ImageDraw.Draw(mask).rounded_rectangle([0, 0, n * ss - 1, n * ss - 1], radius=RADIUS * n * ss, fill=255)
    return mask.resize((n, n), Image.Resampling.LANCZOS)


def rasterize(svg, size):
    fd, tmp = tempfile.mkstemp(suffix=".png")
    os.close(fd)
    subprocess.run(["rsvg-convert", "-w", str(size), "-h", str(size), svg, "-o", tmp], check=True)
    img = Image.open(tmp).convert("RGBA")
    os.remove(tmp)
    return img


def radial_tile(n, inner=(0x3B, 0x2A, 0x8A), cx=0.45, cy=0.6):
    """A dark tile with a soft violet glow, as the vector options' background."""
    tile = Image.new("RGBA", (n, n), BG_DARK + (255,))
    glow = Image.radial_gradient("L").resize((n * 2, n * 2))
    glow = Image.eval(glow, lambda v: 255 - v)  # bright in the centre
    ox, oy = int(n * cx) - n, int(n * cy) - n
    layer = Image.new("RGBA", (n, n), inner + (0,))
    layer.putalpha(glow.crop((-ox, -oy, -ox + n, -oy + n)))
    tile.alpha_composite(layer)
    tile.putalpha(rounded_mask(n))
    return tile


def painted_face():
    """Option c: the blob's face cut square from the landing mockup, rounded."""
    img = Image.open(LANDING).convert("RGBA").crop(LANDING_BOX).resize((MASTER, MASTER), Image.Resampling.LANCZOS)
    img.putalpha(rounded_mask(MASTER))
    return img


def painted_mascot():
    """Option d: the transparent whole mascot (laptop and all) on a glow tile."""
    tile = radial_tile(MASTER, cx=0.5, cy=0.55)
    mascot = Image.open(MASCOT).convert("RGBA")
    w = int(MASTER * 0.92)
    mascot = mascot.resize((w, int(mascot.height * w / mascot.width)), Image.Resampling.LANCZOS)
    tile.alpha_composite(mascot, ((MASTER - mascot.width) // 2, int(MASTER * 0.56 - mascot.height / 2)))
    tile.putalpha(rounded_mask(MASTER))
    return tile


def build_painted():
    os.makedirs(OPTIONS, exist_ok=True)
    painted_face().save(os.path.join(OPTIONS, "c-painted-face.png"))
    painted_mascot().save(os.path.join(OPTIONS, "d-painted-mascot-laptop.png"))


def load(path):
    if path.endswith(".svg"):
        return rasterize(path, MASTER)
    return Image.open(path).convert("RGBA")


def font(size):
    try:
        return ImageFont.truetype(FONT, size, index=1)  # Helvetica Bold
    except OSError:
        return ImageFont.load_default()


def paste_sizes(card, icon, x, y, sizes, bg):
    """A strip of the icon at true sizes on one background."""
    pad = 14
    width = sum(sizes) + pad * (len(sizes) + 1)
    ImageDraw.Draw(card).rectangle([x, y, x + width, y + max(sizes) + 2 * pad], fill=bg)
    cx = x + pad
    for s in sizes:
        small = icon.resize((s, s), Image.Resampling.LANCZOS)
        card.alpha_composite(small, (cx, y + pad + (max(sizes) - s) // 2))
        cx += s + pad


def card(path, letter):
    icon = load(path)
    w, h = 800, 420
    out = Image.new("RGBA", (w, h), PAGE_DARK + (255,))
    d = ImageDraw.Draw(out)
    out.alpha_composite(icon, (24, 24))                       # big
    d.text((24 + MASTER + 16, 22), letter, font=font(40), fill=(150, 150, 165))
    # AMO listing header
    out.alpha_composite(icon.resize((96, 96), Image.Resampling.LANCZOS), (330, 24))
    d.text((446, 22), "MyEyes!", font=font(44), fill=(251, 251, 254))
    d.text((446, 74), "by pointtonull", font=font(26), fill=(95, 158, 255))
    # true sizes on dark, then on light
    sizes = (64, 48, 32, 16)
    paste_sizes(out, icon, 330, 150, sizes, PAGE_DARK)
    paste_sizes(out, icon, 330, 262, sizes, PAGE_LIGHT)
    d.text((24, 300), os.path.basename(path), font=font(18), fill=(150, 150, 165))
    return out


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--out", required=True, help="directory for the preview cards (created)")
    args = ap.parse_args()
    build_painted()
    os.makedirs(args.out, exist_ok=True)
    for path in sorted(glob.glob(os.path.join(OPTIONS, "*.svg")) + glob.glob(os.path.join(OPTIONS, "*.png"))):
        name = os.path.splitext(os.path.basename(path))[0]
        dest = os.path.join(args.out, name + ".png")
        card(path, name[0].upper()).save(dest)
        print(os.path.abspath(dest))


if __name__ == "__main__":
    main()

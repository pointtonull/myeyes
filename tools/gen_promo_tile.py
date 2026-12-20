#!/usr/bin/env python3
"""Generate the Chrome Web Store small promo tile (440x280, opaque PNG).

Regenerate with:
    python3 tools/gen_promo_tile.py
Output: chrome-store/promo-tile-440x280.png. Requires Pillow and macOS's Arial Rounded Bold.

Dark on purpose (a bright tile would be the first thing a photophobic visitor sees): the app icon
(brand/app-icon.png), the name in the brand's blue-to-purple gradient, and one line of what it does.
"""
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent.parent
ICON = ROOT / "brand" / "app-icon.png"
OUT = ROOT / "chrome-store" / "promo-tile-440x280.png"
FONT = "/System/Library/Fonts/Supplemental/Arial Rounded Bold.ttf"

SIZE = (440, 280)
BG_TOP, BG_BOTTOM = (22, 18, 38), (11, 10, 20)
GRADIENT = ((96, 165, 250), (167, 124, 245))  # the brand's blue to purple
TEXT = (214, 210, 232)


def vertical_gradient(size, top, bottom):
    width, height = size
    image = Image.new("RGB", size)
    draw = ImageDraw.Draw(image)
    for y in range(height):
        t = y / (height - 1)
        draw.line([(0, y), (width, y)], fill=tuple(round(a + (b - a) * t) for a, b in zip(top, bottom)))
    return image


def gradient_text(text, font, colors):
    """The text as an RGBA layer filled left to right with the two colours."""
    box = font.getbbox(text)
    width, height = box[2] - box[0], box[3] - box[1]
    mask = Image.new("L", (width, height), 0)
    ImageDraw.Draw(mask).text((-box[0], -box[1]), text, font=font, fill=255)
    fill = Image.new("RGB", (width, height))
    draw = ImageDraw.Draw(fill)
    for x in range(width):
        t = x / max(1, width - 1)
        draw.line([(x, 0), (x, height)], fill=tuple(round(a + (b - a) * t) for a, b in zip(*colors)))
    layer = fill.convert("RGBA")
    layer.putalpha(mask)
    return layer


def main() -> None:
    tile = vertical_gradient(SIZE, BG_TOP, BG_BOTTOM).convert("RGBA")
    icon = Image.open(ICON).convert("RGBA").resize((136, 136), Image.Resampling.LANCZOS)
    tile.alpha_composite(icon, (28, 72))

    name = gradient_text("MyEyes!", ImageFont.truetype(FONT, 50), GRADIENT)
    tile.alpha_composite(name, (184, 92))

    draw = ImageDraw.Draw(tile)
    small = ImageFont.truetype(FONT, 18)
    draw.text((186, 158), "Dark by default.", font=small, fill=TEXT)
    draw.text((186, 183), "For light-sensitive eyes.", font=small, fill=TEXT)

    OUT.parent.mkdir(exist_ok=True)
    tile.convert("RGB").save(OUT)
    print(f"wrote {OUT.relative_to(ROOT)} {SIZE[0]}x{SIZE[1]}")


if __name__ == "__main__":
    main()

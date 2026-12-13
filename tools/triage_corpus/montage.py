"""Contact sheet of corpus images (each fitted into a 220 px cell) to look at them: montage.py out.png file...

Reads untrusted downloads with Pillow only (no execution); run with python3 -I.
"""
import sys

from PIL import Image

out, files = sys.argv[1], sys.argv[2:]
cell, cols = 220, 4
rows = (len(files) + cols - 1) // cols
sheet = Image.new("RGB", (cols * cell, rows * cell), (128, 128, 160))
for i, f in enumerate(files):
    im = Image.open(f).convert("RGBA")
    im.thumbnail((cell - 8, cell - 8))
    bg = Image.new("RGBA", im.size, (128, 128, 160, 255))  # transparent areas show the sheet colour
    bg.alpha_composite(im)
    sheet.paste(bg.convert("RGB"), ((i % cols) * cell + 4, (i // cols) * cell + 4))
sheet.save(out)

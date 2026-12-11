"""Derive lossless white-background product shots from the real lossy ones (Amazon JPEG, eBay lossy WebP).

    python3 -I derive_lossless.py DATA_DIR [threshold=248]   (fetch_corpus.py runs it; needs Pillow and numpy)

A seller who exports a studio shot as PNG/WebP-lossless keeps a PURE white background (Amazon even requires
RGB 255,255,255). The lossy files have JPEG noise around 255, so near-white pixels (every channel >= threshold)
are snapped to exactly #fff and the result saved as PNG into product-lossless/derived-*.png. The product pixels
are the real ones; only the background is cleaned. Tests keep derived stats only, never these images.
"""
import pathlib
import sys

import numpy as np
from PIL import Image

root = pathlib.Path(sys.argv[1])
threshold = int(sys.argv[2]) if len(sys.argv) > 2 else 248
for src in sorted((root / "product-lossy").glob("*")):
    px = np.array(Image.open(src).convert("RGB"))
    px[(px >= threshold).all(axis=2)] = 255
    out = root / "product-lossless" / f"derived-{src.stem}.png"
    Image.fromarray(px).save(out)
    print(f"{out.name}: {(px == 255).all(axis=2).mean():.2f} pure white")

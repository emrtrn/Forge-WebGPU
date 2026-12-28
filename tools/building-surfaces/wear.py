"""Compose the two atlases of what weathering uncovers (buildings plan PB3b): wear.py <maps> <png folder>."""
import sys
from pathlib import Path

import numpy as np
from PIL import Image

SIZE, GUTTER = 1024, 16
ROWS = SIZE - 2 * GUTTER
PAGES = {
    "WearWall": (("brick_wall_006", False), ("stone_wall", False)),
    "WearTrim": (("rough_wood", True), ("rust_coarse_01", False)),
}


def resize_page(pixels):
    # Let the resize filter wrap across each page's V seam.
    tiled = np.concatenate((pixels, pixels, pixels))
    resized = Image.fromarray(tiled).resize((SIZE, ROWS * 3), Image.Resampling.LANCZOS)
    return np.asarray(resized)[ROWS:2 * ROWS]


def gutters(pixels):
    return np.concatenate((pixels[-GUTTER:], pixels, pixels[:GUTTER]))


def page(source, name, turn):
    def load(kind, mode):
        with Image.open(source / f"{name}_{kind}.png") as image:
            if image.size != (SIZE, SIZE):
                raise ValueError(f"{image.filename}: expected 1024 x 1024")
            return np.asarray(image.convert(mode))

    color = load("Diffuse", "RGB")
    height = load("Displacement", "F")
    normal = load("nor_gl", "RGB")
    if turn:
        color, height, normal = (np.rot90(image) for image in (color, height, normal))
        x, y, z = normal.transpose(2, 0, 1)
        normal = np.stack((255 - y, x, z), axis=2)

    lo, hi = np.percentile(height, (2, 98))
    if hi <= lo:
        raise ValueError(f"{name}: displacement percentiles are identical")
    alpha = np.rint(np.clip((resize_page(height) - lo) / (hi - lo), 0, 1) * 255).astype(np.uint8)
    return gutters(np.dstack((resize_page(color), alpha))), gutters(resize_page(normal))


def main(source, out):
    out.mkdir(parents=True, exist_ok=True)
    for atlas, pages in PAGES.items():
        images = [page(source, name, turn) for name, turn in pages]
        for kind, bands in zip(("BC", "N"), zip(*images)):
            path = out / f"T_{atlas}_{kind}.png"
            Image.fromarray(np.concatenate(bands)).save(path)
            print(path)


if __name__ == "__main__":
    if len(sys.argv) != 3:
        sys.exit("Usage: wear.py <maps> <png folder>")
    main(*map(Path, sys.argv[1:]))

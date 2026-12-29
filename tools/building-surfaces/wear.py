"""Compose the two atlases of what weathering uncovers (buildings plan PB3b): wear.py <maps> <png folder>.

The trim's has a third page that no weathering uncovers: the weave of its cloth (PB5), a grey that the cloth's own colour is multiplied by."""
import sys
from pathlib import Path

import numpy as np
from PIL import Image

SIZE, GUTTER = 1024, 16
ROWS = SIZE - 2 * GUTTER
PAGES = {
    "WearWall": (("brick_wall_006", False), ("stone_wall", False)),
    "WearTrim": (("rough_wood", True), ("rust_coarse_01", False), ("rough_linen", False)),
}
# Grey pages: the mean every shade is brought to in linear light (surfaceWear.ts `CLOTH_MEAN`), and how much of the shade and of the height shows.
WEAVES = {"rough_linen": (0.4, 1.6, 0.55)}


def weave(color, height, mean, contrast, relief):
    linear = np.where(color <= 10, color / 255 / 12.92, ((color / 255 + 0.055) / 1.055) ** 2.4).mean(axis=2)
    lo, hi = np.percentile(height, (2, 98))
    shade = 1 + (linear / linear.mean() - 1) * contrast + (np.clip((height - lo) / (hi - lo), 0, 1) - 0.5) * relief
    shade = np.clip(shade / shade.mean() * mean, 0, 1)
    out = np.where(shade <= 0.0031308, shade * 12.92, 1.055 * shade ** (1 / 2.4) - 0.055)
    return np.repeat(np.rint(out * 255).astype(np.uint8)[..., None], 3, axis=2)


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
            if image.width != SIZE or abs(image.height - SIZE) > 4:
                raise ValueError(f"{image.filename}: expected 1024 x 1024")
            # Some scans are a row or two higher.
            return np.asarray(image.convert(mode).resize((SIZE, SIZE)))

    color = load("Diffuse", "RGB")
    height = load("Displacement", "F")
    normal = load("nor_gl", "RGB")
    if turn:
        color, height, normal = (np.rot90(image) for image in (color, height, normal))
        x, y, z = normal.transpose(2, 0, 1)
        normal = np.stack((255 - y, x, z), axis=2)

    if name in WEAVES:
        color = weave(color.astype(float), height, *WEAVES[name])
    lo, hi = np.percentile(height, (2, 98))
    if hi <= lo:
        raise ValueError(f"{name}: displacement percentiles are identical")
    alpha = np.rint(np.clip((resize_page(height) - lo) / (hi - lo), 0, 1) * 255).astype(np.uint8)
    return gutters(np.dstack((resize_page(color), alpha))), gutters(resize_page(normal))


def main(source, out, only):
    out.mkdir(parents=True, exist_ok=True)
    for atlas, pages in PAGES.items():
        if only and atlas not in only:
            continue
        images = [page(source, name, turn) for name, turn in pages]
        for kind, bands in zip(("BC", "N"), zip(*images)):
            path = out / f"T_{atlas}_{kind}.png"
            Image.fromarray(np.concatenate(bands)).save(path)
            print(path)


if __name__ == "__main__":
    if len(sys.argv) < 3:
        sys.exit("Usage: wear.py <maps> <png folder> [atlas…]")
    main(Path(sys.argv[1]), Path(sys.argv[2]), sys.argv[3:])

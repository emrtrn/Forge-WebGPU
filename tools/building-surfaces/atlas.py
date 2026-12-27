"""Composes the atlases of the anatolian-town pack as PNG: python -X utf8 atlas.py <sources> <out>.

The bands and plain colours lie where the pack's building styles say (`*.buildingstyle.json`); pack.ts makes the assets.
Sources are 1K PNG files from Poly Haven (CC0), named <id>_Diffuse.png, <id>_nor_gl.png and <id>_arm.png."""
import json, sys
from pathlib import Path
import numpy as np
from PIL import Image

PACK = Path(__file__).resolve().parents[2] / 'content/packs/anatolian-town/styles'
TIMBER, CONCRETE = (json.loads((PACK / f'{n}.buildingstyle.json').read_text('utf8')) for n in ('TownTimber', 'TownConcrete'))
W, H, GUTTER = TIMBER['atlas']['width'], TIMBER['atlas']['height'], TIMBER['atlas']['gutter']
BANDS = {b['name']: b for s in (TIMBER, CONCRETE) for b in s['wallBands'] + s['trimBands']}
SWATCHES = {s['name']: s['row'] for s in TIMBER['swatches']}
CURTAINS = {'lace_apartment_a': CONCRETE['curtains'][0], 'lace_apartment_b': CONCRETE['curtains'][1], 'lace_house_a': TIMBER['curtains'][0], 'lace_house_b': TIMBER['curtains'][1]}
CEL = Path(__file__).parent / 'curtains'
SRC, OUT = map(Path, sys.argv[1:3]); OUT.mkdir(parents=True, exist_ok=True)

lin = lambda s: np.where(s <= .04045, s / 12.92, ((s + .055) / 1.055) ** 2.4)
srgb = lambda l: np.where(l <= .0031308, l * 12.92, 1.055 * np.clip(l, 0, None) ** (1 / 2.4) - .055)
hexa = lambda h: np.array([int(h[i:i+2], 16) / 255 for i in (1, 3, 5)])


def load(name, kind, size=None):
    im = Image.open(SRC / f'{name}_{kind}.png').convert('RGB')
    if size: im = im.resize(size, Image.LANCZOS)
    return np.asarray(im, float) / 255


def tone(rgb, mean, contrast=1., keep=1.):
    """Mean to `mean` in linear light; `keep` is how much of the source's hue variation stays."""
    l = lin(rgb); grey = l.mean(2, keepdims=True); l = grey * (1 - keep) + l * keep
    l = l / l.mean((0, 1)); l = 1 + (l - 1) * contrast
    return np.clip(srgb(np.clip(l, 0, None) * lin(hexa(mean))), 0, 1)


def soften(n, k):
    v = n * 2 - 1; v[..., :2] *= k; v /= np.linalg.norm(v, axis=2, keepdims=True); return v / 2 + .5


def rows(a, n, start=0, blend=48):
    """n rows that repeat along V: the end fades into what lies above the start."""
    a = np.roll(a, -start, 0)
    if n >= a.shape[0]: return a[:n]
    out = a[:n].copy(); t = np.linspace(0, 1, blend)[:, None, None]
    out[-blend:] = out[-blend:] * (1 - t) + np.roll(a, blend, 0)[:blend] * t
    return out


def rough(m, value):
    m = m.copy(); m[..., 1] = np.clip(m[..., 1] + value - m[..., 1].mean(), 0, 1); m[..., 2] = 0; return m


class Atlas:
    def __init__(self, name):
        self.name = name
        self.c, self.n, self.m = np.zeros((H, W, 3)), np.zeros((H, W, 3)) + [.5, .5, 1], np.zeros((H, W, 3)) + [1, .8, 0]
    def band(self, name, c, n, m, wrap=True):
        b = BANDS[name]; row, count, g = b['row'], b['rows'], 3 if b.get('fit') else GUTTER
        for dst, a in ((self.c, c), (self.n, n), (self.m, m)):
            assert a.shape[:2] == (count - 2 * g, W), (name, a.shape)
            dst[row:row + count] = np.pad(a, ((g, g), (0, 0), (0, 0)), 'wrap' if wrap else 'edge')
    def save(self):
        for k, a in (('BC', self.c), ('N', self.n), ('ORM', self.m)):
            Image.fromarray((np.clip(a, 0, 1) * 255 + .5).astype('uint8')).save(OUT / f'T_{self.name}_{k}.png')


size = lambda name: BANDS[name]['rows'] - 2 * GUTTER
# ---- timber house walls
a = Atlas('TimberWall'); n = size('plaster'); s = (W, n)
a.band('stone', tone(load('stone_wall', 'Diffuse', s), '#a59584', 1., .75), load('stone_wall', 'nor_gl', s), rough(load('stone_wall', 'arm', s), .88))
c = tone(load('painted_plaster_wall', 'Diffuse', s), '#e8e3dd', .8, .6)
y = np.linspace(0, 1, n)[:, None, None]
c *= 1 - .10 * np.clip((y - .82) / .18, 0, 1) ** 2 - .06 * np.clip((.08 - y) / .08, 0, 1)   # dust above the floor beam, shade under the plate
a.band('plaster', c, soften(load('patterned_clay_plaster', 'nor_gl', s), .75), rough(load('painted_plaster_wall', 'arm', s), .9), wrap=False)
a.save()

# ---- concrete building walls; `render` is near white, its colour is the placement's
a = Atlas('RenderWall'); full = (W, W)
a.band('render', tone(load('plastered_wall', 'Diffuse', s), '#e9e4dc', 1.3, .3) * .5 + tone(load('painted_plaster_wall', 'Diffuse', s), '#e9e4dc', 1., .2) * .5,
       load('plastered_wall', 'nor_gl', s), rough(load('plastered_wall', 'arm', s), .9))
for band, src, mean, start in (('cream_render', 'painted_plaster_wall', '#d3c8b6', 100), ('grey_render', 'painted_plaster_wall', '#75726e', 500), ('concrete', 'concrete_wall_008', '#a8a299', 60)):
    k = size(band)
    a.band(band, rows(tone(load(src, 'Diffuse', full), mean, 1.2, .1), k, start), rows(load(src, 'nor_gl', full), k, start), rows(rough(load(src, 'arm', full), .9), k, start))
a.save()

# ---- trim
a = Atlas('BuildingTrim')
def turned(name, kind, edge):
    x = np.rot90(load(name, kind, (edge, edge)))            # grain from V to U
    if kind == 'nor_gl': x = np.stack([1 - x[..., 1], x[..., 0], x[..., 2]], 2)
    return np.tile(x, (1, W // edge, 1))
for band, mean, start in (('beam', '#4a3b33', 40), ('wood', '#5a4337', 270)):
    k = size(band)
    a.band(band, rows(tone(turned('rough_wood', 'Diffuse', 512), mean, .9, .4), k, start), rows(turned('rough_wood', 'nor_gl', 512), k, start), rows(rough(turned('rough_wood', 'arm', 512), .82), k, start))
# One plank between two gaps of the scan.
line = load('weathered_brown_planks', 'Diffuse').mean((1, 2)); wide = np.convolve(np.pad(line, 30, 'wrap'), np.ones(61) / 61, 'valid')
gaps = [i for i in range(1024) if line[i] - wide[i] < -.03 and line[i] == line[max(0, i - 25):i + 26].min()]
cut = lambda kind: np.asarray(Image.fromarray((load('weathered_brown_planks', kind)[gaps[2]:gaps[5]] * 255).astype('uint8')).resize((W, BANDS['board']['rows'] - 6), Image.LANCZOS), float) / 255
a.band('board', tone(cut('Diffuse'), '#543a2e', 1.1, .6), cut('nor_gl'), rough(cut('arm'), .8), wrap=False)
for name, cell in CURTAINS.items():
    x, y0, e = cell['x'], cell['y'], cell['size']
    a.c[y0:y0 + e, x:x + e] = np.asarray(Image.open(CEL / f'{name}.png').convert('RGB'), float) / 255; a.m[y0:y0 + e, x:x + e] = [1, .22, 0]
for name, (colour, r, metal) in dict(white=('#dcdcd8', .45, 0), iron=('#2f4a36', .55, 0), brown=('#3a2822', .5, 0), metal=('#7d8486', .5, .6), void=('#15130f', .95, 0), glass=('#1b2022', .12, 0),
                                     dark=('#262423', .6, .4), sill=('#5d5852', .85, 0), green=('#3f5a45', .5, 0), blue=('#3b5a78', .5, 0), oxblood=('#5c2b26', .5, 0), cream=('#d8cfbd', .6, 0)).items():
    r0 = SWATCHES[name]; a.c[r0:r0 + 32] = hexa(colour); a.m[r0:r0 + 32] = [1, r, metal]
a.save()

# ---- roofs, plain tiles
for name, src, mean, r in (('Pantile', 'clay_roof_tiles_02', '#7a5a48', .88), ('FlatTile', 'roof_09', '#a0604a', .82)):
    for k, x in (('BC', tone(load(src, 'Diffuse'), mean, 1., .75)), ('N', load(src, 'nor_gl')), ('ORM', rough(load(src, 'arm'), r))):
        Image.fromarray((np.clip(x, 0, 1) * 255 + .5).astype('uint8')).save(OUT / f'T_{name}_{k}.png')

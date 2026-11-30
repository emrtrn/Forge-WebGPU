"""Render the six-seed silhouette study. Run with Python, NumPy, Pillow and Node."""
import json
import subprocess
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont


HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
SEEDS = range(1, 7)
BASELINE = """
import { randomWorldBrief, worldExtent, WORLD_SPACING } from './src/engine/worldbuilder/randomWorld.ts';
import { radialIslandArea } from './src/engine/worldbuilder/islandShape.ts';
const seeds = JSON.parse(process.argv[1]);
const islands = seeds.map(seed => {
  const {brief} = randomWorldBrief({ id: 'study', name: 'Study', seed, size: 'small',
    landform: 'island', mountainHeight: 'medium', settlements: [], roads: 'between' });
  const shape = brief.terrain.island;
  return {radii: shape.radii, center: shape.center, area: radialIslandArea(shape.radii)};
});
console.log(JSON.stringify({extent: worldExtent('small'), spacing: WORLD_SPACING, islands}));
"""


def noise(x, y, step, rng):
    """Smooth random displacement in normalized map coordinates."""
    grid = rng.uniform(-1, 1, (64, 64))
    u, v = x / step + 32, y / step + 32
    i, j = np.floor(u).astype(int), np.floor(v).astype(int)
    a, b = u - i, v - j
    a, b = a * a * (3 - 2 * a), b * b * (3 - 2 * b)
    return ((1-b) * ((1-a) * grid[j % 64, i % 64] + a * grid[j % 64, (i+1) % 64])
            + b * ((1-a) * grid[(j+1) % 64, i % 64] + a * grid[(j+1) % 64, (i+1) % 64]))


def ellipse(x, y, cx, cy, a, b, angle):
    dx, dy = x - cx, y - cy
    c, s = np.cos(angle), np.sin(angle)
    return 1 - ((dx*c + dy*s) / a)**2 - ((dy*c - dx*s) / b)**2


def candidate(east, north, seed, family):
    rng = np.random.default_rng([seed, family])
    pick = rng.uniform
    # The long axis, handedness, thickness, and shoreline displacements vary by seed.
    angle = pick(0, 2*np.pi)
    x = east*np.cos(angle) + north*np.sin(angle)
    y = (north*np.cos(angle) - east*np.sin(angle)) * rng.choice([-1, 1])
    x = x / pick(.94, 1.04)
    y = y / pick(.85, 1.08)
    def warp():
        return sum(amplitude * noise(x, y, step, rng) for step, amplitude in
                   [(.27, .077), (.12, .034), (.052, .017), (.022, .006)])
    edge_fade = np.clip((.465 - np.maximum(abs(east), abs(north))) / .10, 0, 1)
    u, v = x + edge_fade*warp(), y + edge_fade*warp()
    def lobe(cx, cy, a, b, angle=0):
        return ellipse(u, v, cx, cy, a, b, angle)

    if family == 1:  # A broad head, a bending backbone and a tapered tail.
        bend = pick(.08, .19)
        backbone = v - bend*np.sin(7*(u+.13))
        taper = np.clip(1 - .95*u, .56, 1.32)
        core = ellipse(u, backbone / taper, -.015, 0, .405, pick(.115, .163), 0)
        head = lobe(-.19, -.07, .18, pick(.13, .19), -.35)
        spur = lobe(pick(-.13, .04), -.06, pick(.08, .138), .065, pick(-1.1, -.5))
        return np.maximum.reduce([core, head, spur]) > 0
    if family == 2:  # An asymmetric inlet open to the sea.
        core = lobe(-.02, 0, .375, pick(.22, .285), pick(-.38, .12))
        head = lobe(-.19, -.058, .19, pick(.15, .215), .45)
        # A curving channel widens towards the ocean. Its offset leaves a hooked cape.
        width = pick(.130, .175)
        channel = np.clip((v+.035)/.28, 0, 1)
        axis = pick(.035, .11) + pick(.085, .16)*channel - .045*np.sin(np.pi*channel)
        floor = pick(-.09, -.045)
        inlet = ellipse(u, v, axis, floor+.073, width, .112, pick(-.38, .29))
        mouth = (v >= floor+.073) & (abs(u-axis) < width*(.77 + .72*channel))
        return (np.maximum(core, head) > 0) & (inlet < 0) & ~mouth
    # Two uneven massifs, joined by a curved saddle.
    bend = pick(.035, .075)
    curve = v - bend*np.sin(10*u)
    saddle = ellipse(u, curve, 0, 0, .29, pick(.055, .086), 0)
    west = lobe(-.178, -.065, pick(.175, .226), pick(.135, .195), pick(-.73, .15))
    east_lobe = lobe(.198, .086, pick(.145, .195), pick(.095, .14), pick(-.85, .45))
    shoulder = lobe(-.125, -.13, pick(.1, .168), .067, pick(-.85, .1))
    ridge = lobe(.19, .115, .163, .058, pick(.42, 1.25))
    # Blend the low saddle into each flank rather than ending it at a round lobe.
    flanks = np.maximum.reduce([west, east_lobe, shoulder, ridge])
    overlap = np.maximum(.92 - abs(saddle - flanks), 0)
    return np.maximum(flanks, saddle) + overlap**2/(4*.92) > 0


def single_island(mask, label):
    """Keep the mainland and open sea. Reject a broken neck or a closed inlet."""
    land = mask.astype(np.uint8)
    image = Image.fromarray(land).copy()
    rows, cols = np.nonzero(mask)
    middle = len(rows) // 2
    row, col = rows[middle], cols[middle]
    ImageDraw.floodfill(image, (int(col), int(row)), 2)
    if np.count_nonzero(np.asarray(image) == 1) > land.size * .001:
        raise ValueError(f'{label}: disconnected land')
    image = Image.fromarray((np.asarray(image) == 2).astype(np.uint8)).copy()
    ImageDraw.floodfill(image, (0, 0), 3)
    if np.count_nonzero(np.asarray(image) == 0) > land.size * .001:
        raise ValueError(f'{label}: enclosed water')
    result = np.asarray(image) != 3
    if result[:4].any() or result[-4:].any() or result[:, :4].any() or result[:, -4:].any():
        raise ValueError(f'{label}: insufficient offshore margin')
    return result


def font(size, bold=False):
    for path in (('segoeuib.ttf' if bold else 'segoeui.ttf'),
                 ('DejaVuSans-Bold.ttf' if bold else 'DejaVuSans.ttf')):
        try:
            return ImageFont.truetype(path, size)
        except OSError:
            pass
    return ImageFont.load_default(size=size)


def render():
    run = subprocess.run(['node', '--input-type=module', '-e', BASELINE, json.dumps(list(SEEDS))],
                         cwd=ROOT, check=True, capture_output=True, text=True)
    data = json.loads(run.stdout)
    extent, spacing = data['extent'], data['spacing']
    count = extent // spacing
    axis = (np.arange(count) + .5) / count - .5
    east, north = np.meshgrid(axis, -axis)
    tile, pitch, left, top = 220, 235, 230, 150
    sheet = Image.new('RGB', (left + 6*pitch + 16, top + 4*260 + 45), '#f7f6f0')
    draw = ImageDraw.Draw(sheet)
    ink, muted, sea, land = '#193c3d', '#476161', '#daeaeb', '#34544b'
    draw.text((30, 18), 'Ada silüetleri', font=font(43, True), fill=ink)
    draw.text((31, 77), f'Her kare {extent:,} × {extent:,} m  ·  Küçük dünya  ·  Kuzey yukarıda'.replace(',', '.'),
              font=font(20), fill=muted)
    rows = [('Mevcut üretici', 'Radyal kıyı'), ('Uzun ada', 'Daralan uç'),
            ('Korunaklı koy', 'Koy ve yarımada'), ('Dar boyun', 'İki kara kütlesi')]
    for group, (name, note) in enumerate(rows):
        y = top + group*260
        draw.text((30, y+75), name, font=font(23, True), fill=ink)
        draw.text((30, y+111), note, font=font(16), fill=muted)
        for idx, seed in enumerate(SEEDS):
            x = left + idx*pitch
            if group == 0:
                draw.text((x, y-34), f'Tohum {seed}', font=font(20, True), fill=ink)
                shape = data['islands'][idx]
                radii = np.asarray(shape['radii'])
                theta = np.arange(len(radii))*2*np.pi/len(radii)
                cx, cy = shape['center']
                px = (.5 + (cx + radii*np.cos(theta))/extent)*count - .5
                py = (.5 - (cy + radii*np.sin(theta))/extent)*count - .5
                bitmap = Image.new('L', (count, count))
                ImageDraw.Draw(bitmap).polygon(list(zip(px, py)), fill=255)
                fraction = shape['area']/extent**2
            else:
                mask = candidate(east, north, seed, group)
                mask = single_island(mask, f'{name}, seed {seed}')
                bitmap = Image.fromarray(mask.astype(np.uint8)*255)
                fraction = mask.mean()
            square = Image.new('RGB', bitmap.size, sea)
            square.paste(land, (0, 0, count, count), bitmap)
            sheet.paste(square.resize((tile, tile), Image.Resampling.LANCZOS), (x, y))
            draw.text((x, y+tile+4), f'%{100*fraction:.1f} kara'.replace('.', ','),
                      font=font(15), fill=muted)
    x, y = left, sheet.height-30
    bar = round(tile*250/extent)
    draw.line([(x, y-5), (x, y), (x+bar, y), (x+bar, y-5)], fill=ink, width=2)
    draw.text((x+bar+9, y-13), '250 m', font=font(15), fill=ink)
    sheet.save(HERE / 'silhouettes.png', optimize=True)


if __name__ == '__main__':
    render()

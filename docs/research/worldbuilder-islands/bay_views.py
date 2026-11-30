"""Render the saved Forge terrain. Pass the generated ShelteredBay level folder."""
import json
import struct
import sys
from pathlib import Path

import numpy as np
from numba import njit
from PIL import Image, ImageDraw

from compare import HERE, font


def read_terrain(folder):
    terrain = folder / 'terrain'
    definition = json.loads((terrain / 'terrain.terrain.json').read_text())['data']
    q = definition['tileQuads']
    shape = (definition['tilesZ'] * q + 1, definition['tilesX'] * q + 1)
    height = np.zeros(shape, np.float32)
    color = np.zeros((*shape, 3), np.float32)
    palette = np.array([list(bytes.fromhex(layer['color'][1:])) for layer in definition['layers']])
    for tile in (terrain / 'terrain.tiles').glob('*.tile.bin'):
        data = tile.read_bytes()
        magic, version, flags, size, layers, low, high, x, z = struct.unpack_from('<4sHHHBxffii', data)
        assert magic == b'FTIL' and version == 1 and size == q+1
        count = size**2
        values = np.frombuffer(data, '<f4' if flags & 1 else '<u2', count, 32)
        h = values if flags & 1 else low + values.astype(float)*(high-low)/65535
        weights = np.frombuffer(data, np.uint8, offset=32+values.nbytes).reshape(-1, size, size, 4)
        weights = weights.transpose(1, 2, 0, 3).reshape(size, size, -1)[:, :, :layers]
        area = np.s_[z*q:z*q+size, x*q:x*q+size]
        height[area] = h.reshape(size, size)
        color[area] = weights @ palette / 255
    return definition, height, color


@njit
def interp(field, x, z):
    i, j = int(x), int(z)
    a, b = x-i, z-j
    return ((1-b)*((1-a)*field[j,i]+a*field[j,i+1])
            + b*((1-a)*field[j+1,i]+a*field[j+1,i+1]))


@njit
def landscape(h, colors, origin, spacing, eye, forward, right, up, width, height):
    pixels = np.empty((height, width, 3), np.uint8)
    for row in range(height):
        for col in range(width):
            ray = forward + right*((2*col+1-width)/width)*.57 + up*((height-2*row-1)/width)*.57
            distance = 0.
            horizon = np.array([199., 218., 224.])
            rgb = horizon - np.array([100., 55., 31.])*min(1., max(0., ray[1]*2.5))
            while distance < 3600:
                p = eye + ray*distance
                x, z = (p[0]-origin[0])/spacing, (p[2]-origin[2])/spacing
                inside = 1 <= x < h.shape[1]-2 and 1 <= z < h.shape[0]-2
                ground = interp(h,x,z) if inside else -40.
                gap = p[1] - max(0., ground)
                if gap <= .08:
                    if ground < 0:
                        shallow = np.exp(ground/5)
                        rgb = np.array([52.,110.,129.]) + np.array([57.,59.,34.])*shallow
                    else:
                        dx = (interp(h,x+1,z)-interp(h,x-1,z))/(2*spacing)
                        dz = (interp(h,x,z+1)-interp(h,x,z-1))/(2*spacing)
                        light = (.78+.57*dx-.25*dz) / np.sqrt(1+dx*dx+dz*dz)
                        shade = .53 + .65*max(0., light)
                        rgb = np.array([interp(colors[:,:,k],x,z) for k in range(3)])*shade
                    fog = 1-np.exp(-distance/4900)
                    rgb = rgb*(1-fog) + horizon*fog
                    break
                if ray[1] >= 0 and (p[1] > 160 or not inside and distance > 2400):
                    break
                distance += min(28., max(.20, gap*.48))
            pixels[row,col] = np.minimum(255., np.maximum(0.,rgb))
    return pixels


def render(folder):
    definition, h, colors = read_terrain(folder)
    spacing, origin = definition['spacing'], np.array(definition['origin'])
    poses = [
        ('Dış burun', (-166, 122, -1000), (188, 30, -652)),
        ('İç kumsal', (-249, 39, -86), (315, 8, -109)),
    ]
    sheet = Image.new('RGB', (1256, 984), '#f7f6f0')
    pen = ImageDraw.Draw(sheet)
    pen.text((28, 14), 'Korunaklı koy', font=font(40, True), fill='#193c3d')
    pen.text((30, 70), 'Tohum 5   ·   2.048 × 2.048 m   ·   Kaydedilen arazi yükseklikleri ve yüzey boyası',
             font=font(19), fill='#476161')
    for i, (name, position, target) in enumerate(poses):
        eye = np.array(position, np.float64)
        forward = np.array(target) - eye
        forward /= np.linalg.norm(forward)
        right = np.cross(forward, [0., 1., 0.])
        right /= np.linalg.norm(right)
        image = landscape(h, colors, origin, spacing, eye, forward, right, np.cross(right,forward), 848, 380)
        y = 123+i*430
        pen.text((29, y-2), name, font=font(22, True), fill='#193c3d')
        sheet.paste(Image.fromarray(image), (29, y+34))

    # Locator map from the same baked heights. Coordinates follow Forge X/Z.
    dz, dx = np.gradient(h, spacing)
    lit = np.clip(.9+.45*dx-.2*dz,.58,1.14)[:,:,None]
    water = np.array([80,134,150]) + np.exp(np.minimum(0,h)/9)[:,:,None]*np.array([57,47,36])
    raster = np.where((h>=0)[:,:,None], colors*lit, water).clip(0,255).astype(np.uint8)
    map_size, left, top = 330, 900, 157
    sheet.paste(Image.fromarray(raster).resize((map_size,map_size),Image.Resampling.LANCZOS),(left,top))
    def point(x,z):
        return (left+(x-origin[0])/(h.shape[1]-1)/spacing*map_size,
                top+(z-origin[2])/(h.shape[0]-1)/spacing*map_size)
    for i, (_, eye, target) in enumerate(poses):
        a,b = point(eye[0],eye[2]), point(target[0],target[2])
        pen.line([a,b],fill='#793727',width=3)
        pen.ellipse((a[0]-10,a[1]-10,a[0]+10,a[1]+10), fill='#793727')
        pen.text(a, str(i+1), font=font(14,True), fill='white',anchor='mm')
    brief = json.loads((folder/'ShelteredBay.worldbrief.json').read_text())['data']
    road = definition['splines'][0]
    pen.line([point(p['position'][0], p['position'][2]) for p in road['points']], fill='#fff4d1', width=3)
    for site, label in zip(brief['settlements'], ['Köy', 'Mezra']):
        a = point(site['center'][0],-site['center'][1])
        pen.ellipse((a[0]-4,a[1]-4,a[0]+4,a[1]+4),fill='#172e2f')
        pen.text((a[0]-8,a[1]+1),label,font=font(14,True),anchor='rm',fill='white',stroke_width=2,stroke_fill='#34403a')
    pen.text((left,123),'Bakış noktaları',font=font(22,True),fill='#193c3d')
    for i,(name,_,_) in enumerate(poses):
        pen.text((left,top+map_size+13+30*i),f'{i+1}   {name}',font=font(17),fill='#193c3d')
    pen.multiline_text((left,top+map_size+92),'Su yüzeyi deniz kotunu gösterir.\nArazi düşey ölçekte büyütülmedi.',font=font(16),fill='#476161',spacing=8)
    sheet.save(HERE/'bay-views.jpg', quality=94)
    print('Dry area (km2):', round(float((h[:-1,:-1]>0).sum()*spacing**2/1e6),3))


if __name__ == '__main__':
    render(Path(sys.argv[1]))

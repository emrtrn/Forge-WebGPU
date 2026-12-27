"""Read exported GLBs, without a Blender scene or third-party dependencies."""
import json
import math
import struct
import sys
from collections import defaultdict

sys.dont_write_bytecode = True
from bridgeKit import BAY, OUT, IDS, MATERIAL, PARTS, SECTION, TOP, BOTTOM, layout

WIDTHS = [3, 4.2, 7.3, 8.8, 11.8, 17.5]
LENGTHS = [30.6, 33, 38, 59, 90]
EPS = .002


def read(family, part):
    path = OUT/family/(part+'.glb')
    meta = json.loads(path.with_suffix('.glb.meta.json').read_text())
    assert meta['id'] == 'ast_'+IDS[family][PARTS.index(part)] and 'generated' not in meta
    data = path.read_bytes()
    end = 20+struct.unpack_from('<I', data, 12)[0]
    doc = json.loads(data[20:end])
    assert not doc.get('images') and not doc.get('textures')
    assert doc['nodes'][0].keys() <= {'mesh','name'}

    def triples(index):
        acc = doc['accessors'][index]
        view = doc['bufferViews'][acc['bufferView']]
        at = end+8+view.get('byteOffset',0)+acc.get('byteOffset',0)
        assert acc['componentType']==5126 and acc['type']=='VEC3'
        return [struct.unpack_from('<3f',data,at+i*view.get('byteStride',12))
                for i in range(acc['count'])]

    points, slots, count = set(), [], 0
    for prim in doc['meshes'][0]['primitives']:
        attrs = prim['attributes']
        assert 'TEXCOORD_0' in attrs
        assert all(abs(math.hypot(*n)-1)<.001 for n in triples(attrs['NORMAL'])), part
        points.update(tuple(round(c,6) for c in p) for p in triples(attrs['POSITION']))
        slots.append('ast_'+MATERIAL[doc['materials'][prim['material']]['name']])
        count += doc['accessors'][prim['indices']]['count']//3
    assert slots==meta['import']['materials']
    if not part.startswith('End') and part!='RailEnd':
        assert all((x,y,-z) in points for x,y,z in points), (family,part,'symmetry')
    collision = meta['import']['collision']
    assert collision['enabled'] and (collision['primitives'] or collision['convex'])
    for box in collision['primitives']:
        assert min(box['size'])>0
        if part.startswith('Rail'):
            assert box['center'][1]+box['size'][1]/2 >= .98
        elif not part.startswith('Pier') and abs(box['center'][0])-box['size'][0]/2 < -1e-6:
            assert box['center'][1]+box['size'][1]/2 < -.05
    return points,count


def bounds(points, axis):
    values = [p[axis] for p in points]
    return min(values),max(values)


def seam(left,right,axis,profile=True):
    """Match actual end-plane vertices in both directions, including the underside."""
    hi,lo = bounds(left,axis)[1],bounds(right,axis)[0]
    delta = abs(hi-lo)
    if profile:
        a = [p for p in left if abs(p[axis]-hi)<1e-6]
        b = [p for p in right if abs(p[axis]-lo)<1e-6]
        for source,target in ((a,b),(b,a)):
            for p in source:
                delta = max(delta,min(math.dist(p,q) for q in target))
    assert delta<=EPS, (axis,hi,lo,delta,'seam mismatch')
    return delta


def check(family,models,width,length):
    rows, piers, rails = defaultdict(list),defaultdict(list),defaultdict(list)
    seat,bearing = SECTION[family][1:]
    count, gap = 0,0.
    for name,x,z,sx,sz,turn in layout(family,width,length):
        assert .75<=sx<=1.25 and .8<=sz<=1.25,(name,'scale',sx,sz)
        local,tris = models[name]
        count += tris
        sign = -1 if turn else 1
        pts = [(x+sign*sx*u,y,z+sign*sz*v) for u,y,v in local]
        assert all(y<=TOP+1e-6 or abs(u)>=width/2-1e-6 for u,y,v in pts), (name,'clearance')
        low,high = bounds(pts,1)
        if name.startswith(('Pier','End')):
            assert abs(low-BOTTOM)<1e-6
        if name.startswith('Rail'):
            assert abs(low-seat)<EPS
            rails[x].append((z,name,pts))
        elif name.startswith('Pier'):
            piers[z].append((x,pts))
        else:
            if 'Edge' in name:
                assert abs(high-seat)<EPS
            rows[z].append((x,pts))

    for row in [*rows.values(),*piers.values()]:
        row.sort()
        for (_,left),(_,right) in zip(row,row[1:]):
            gap = max(gap,seam(left,right,0))
    decks = sorted(rows.values(),key=lambda row:bounds(row[0][1],2)[0])
    assert len(piers)==len(decks)-3
    for i,row in enumerate(decks):
        profiles = []
        for x,pts in row:
            top = [p for p in pts if abs(p[1]-TOP)<1e-6]
            profiles.append(bounds(top,0))
            assert all(abs(a-b)<EPS for a,b in zip(bounds(top,2),bounds(pts,2)))
        assert profiles[0][0]<=-width/2+EPS and profiles[-1][1]>=width/2-EPS
        assert all(abs(p[1]-q[0])<EPS for p,q in zip(profiles,profiles[1:]))
        if not i:
            assert abs(bounds(row[0][1],2)[0]+length/2)<EPS
            continue
        abutment = i in (1,len(decks)-1)
        for j,((_,left),(_,right)) in enumerate(zip(decks[i-1],row)):
            if abutment:
                # Only the slab and kerb continue through the solid back wall.
                left,right = ([p for p in pts if p[1]>=TOP] for pts in (left,right))
            else:
                joint = bounds(left,2)[1]
                nearest = min(piers,key=lambda z:abs(z-joint))
                support = piers[nearest][j][1]
                assert abs(nearest-joint)<EPS
                assert any(abs(y-bearing)<EPS for x,y,z in support)
                for span in (left,right):
                    assert any(abs(y-bearing)<EPS and abs(z-joint)<EPS for x,y,z in span)
            gap = max(gap,seam(left,right,2))
    assert abs(bounds(decks[-1][0][1],2)[1]-length/2)<EPS
    assert len(rails)==2
    for line in rails.values():
        line.sort()
        assert abs(bounds(line[0][2],2)[0]+length/2)<EPS
        assert abs(bounds(line[-1][2],2)[1]-length/2)<EPS
        for (_,a,p),(_,b,q) in zip(line,line[1:]):
            gap = max(gap,seam(p,q,2,a==b))
    return count,gap


if __name__ == '__main__':
    for family in BAY:
        models = {name:read(family,name) for name in PARTS}
        print(family, {p:n for p,(_,n) in models.items()})
        worst = 0.
        for w in WIDTHS:
            counts = []
            for length in LENGTHS:
                try:
                    n,g = check(family,models,w,length)
                except AssertionError as error:
                    raise AssertionError((family,w,length,error)) from error
                counts.append(n)
                worst = max(worst,g)
            print('width',w,'triangles',*counts)
        budget,_ = check(family,models,11.8,35)
        assert budget<25000
        print(f'{family}: 30/30, max seam {1000*worst:.4f} mm, clearance & scales OK, 35 m: {budget}')


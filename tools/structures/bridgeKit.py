"""Blender 5.2. Geometry, collision and placements use right-handed glTF metres."""
import json
import math
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / 'content/packs/worldbuilder/structures/bridges'
BAY = dict(Concrete=10., Stone=8., Timber=4.)
MID, INSET, END, RAIL, TERMINAL = 2., .5, 3., 2., .32
TOP, BOTTOM = -.03, -7.
# Face, rail seat, underside at bearing
SECTION = dict(Concrete=(.56, .18, -1.02), Stone=(.56, .045, -2.74), Timber=(.44, .13, -.58))
PERIOD = dict(Stone=2., Masonry=1.52, Timber=2., Post=.5, Steel=2.5, Concrete=2.71)
MATERIAL = dict(zip(PERIOD, (
    '353e36c6630d4137a43dfde78159701c', 'a690b27c4c6b42a394f46c576650ff6e',
    '287ed58d740e408da0e7289d9e5e380e', 'd8197526ab96436cad875fc268720c44',
    '5257b0b8cd444b818b86e82971a16cc2', 'dc6b6ca3f3e4419fb3d4a9f38cca1a4b')))
PARTS = 'BayMid BayEdge PierMid PierEdge EndMid EndEdgeL EndEdgeR Rail RailEnd'.split()
IDS = dict(zip(BAY, (
    """61d81a04c9664b46aca3aa8ce2b7d970 20f3a3117406444bb972f8df4d4f71c0
    2692f35534e04783b5ad60c745931d83 bef2dba9f25e49c9921162f1d356143b
    73698b06e1644c1ebd1f12cc2d86941c 6cfe1151d2b54570b453dae43deae729
    b48f0ce733934fbabfb3e10bd64936d9 4941a3758737470191cbfa0b04f78943
    8a0bef94f43c4b43b6c4a7c26f6b587b""".split(),
    """7de76f39e1164f60915a06b4bf61a298 55099f528d254b0aab004ac9ae7a1ea8
    9031e57c0549477d90a37ea10074ae7f 9604cc23bb254087b5e84e5970eef3e0
    7e92e03cdfaa45ac9d883a051ec552fa 9bdb90a6ed8d41cd99e3ed1cef41ac30
    939a84c473654888902e8684e00b143c f981d99f045d4cc4bd63777399f7c61a
    2c4f84eba9fe4bd3bb8a997e68e612e9""".split(),
    """5e510f65c1e04daca39fa8daeecf95f9 31f514e176e243be95c17c5ccb40f4ee
    35a1f31061914192b763f2b9ea799191 767405547a97406a82367095e4d5a373
    c469f4a18ec842b89bbf0b954295b7b9 fab5e6a06fff4cd09ce6f81defbf62f7
    9b72ecb9097543208fe1a510ebe07f51 cb496cbe15854f3a876f98511dafde7d
    8af5c4cab2224174aa280743a9354a63""".split())))


def layout(family, width, length):
    """Yield part, x, z, positive X/Z scales and Y half-turn. Round ties up."""
    n = max(1, math.floor((width - 2*INSET)/MID + .5))
    step = (width - 2*INSET)/n
    clear = length - 2*END
    m = max(math.ceil(clear/(1.25*BAY[family])), math.floor(clear/BAY[family]+.5))
    pitch = clear/m
    count = math.floor((length-2*TERMINAL)/RAIL+.5)
    run = (length-2*TERMINAL)/count

    def row(kind, z, sz=1., back=False):
        for i in range(n):
            yield kind+'Mid', (i-(n-1)/2)*step, z, step/MID, sz, back
        for side in (-1, 1):
            if kind == 'End':
                name = kind+'Edge'+('L' if (side < 0) != back else 'R')
                turn = back
            else:
                name, turn = kind+'Edge', side < 0
            yield name, side*width/2, z, 1., sz, turn

    for i in range(m):
        z = -clear/2+i*pitch
        yield from row('Bay', z+pitch/2, pitch/BAY[family])
        if i:
            yield from row('Pier', z)
    for side in (-1, 1):
        yield from row('End', side*length/2, back=side > 0)
        x = side*width/2
        for i in range(count):
            yield 'Rail', x, (i-(count-1)/2)*run, 1., run/RAIL, side < 0
        for end in (-1, 1):
            yield 'RailEnd', x, end*length/2-(end+side)*TERMINAL/2, 1., 1., side < 0


C, S, M, T, P, G = 'Concrete', 'Stone', 'Masonry', 'Timber', 'Post', 'Steel'


def rect(a, b, c, d, bevel=0):
    if not bevel:
        return [(a,c), (b,c), (b,d), (a,d)]
    r = bevel
    return [(a+r,c), (b-r,c), (b,c+r), (b,d-r), (b-r,d), (a+r,d), (a,d-r), (a,c+r)]


def axis_point(axis, t, p):
    u, v = p
    return ((t,u,v), (v,t,u), (u,v,t))[axis]


class Part:
    def __init__(self, family, name):
        self.family, self.name = family, name
        self.edge = 'Edge' in name
        self.end = name.startswith('End')
        self.face_x, self.seat, self.bearing = SECTION[family]
        self.a, self.b = (-INSET,self.face_x) if self.edge else (-MID/2,MID/2)
        self.z, self.h = (0, END) if self.end else (-BAY[family]/2, BAY[family]/2)
        self.faces, self.boxes, self.hulls = [], [], []

    def face(self, mat, vs, uv=None, reverse=False):
        if uv is None:
            # Dominant plane for cut ends, walls and horizontal surfaces.
            u, v, w = vs[:3]
            a, b = [[i-j for i,j in zip(pt,u)] for pt in (v,w)]
            normal = [a[i-2]*b[i-1]-a[i-1]*b[i-2] for i in range(3)]
            ax = max(range(3), key=lambda i: abs(normal[i]))
            uv = [((z,y), (x,z), (x,y))[ax] for x,y,z in vs]
        if reverse:
            vs, uv = vs[::-1], uv[::-1]
        self.faces.append((mat, vs, [(u/PERIOD[mat], v/PERIOD[mat]) for u,v in uv]))

    def sweep(self, mat, axis, start, stop, profile, caps=(True,True), skip=(), grain=False,
              phase=0.):
        """Extrude CCW profile on cyclic axes. Grain always follows the member."""
        lo = [axis_point(axis,start,p) for p in profile]
        hi = [axis_point(axis,stop,p) for p in profile]
        dist = phase
        for i, p in enumerate(profile):
            j = (i+1)%len(profile)
            next_d = dist + math.dist(p,profile[j])
            if i not in skip:
                uv = [(dist,start),(next_d,start),(next_d,stop),(dist,stop)]
                self.face(mat,[lo[i],lo[j],hi[j],hi[i]], uv if grain else None)
            dist = next_d
        if caps[0]:
            self.face(mat,lo,reverse=True)
        if caps[1]:
            self.face(mat,hi)

    def box(self, mat, x, y, z, axis=2, bevel=0., **kwargs):
        ranges = (x,y,z)
        self.sweep(mat,axis,*ranges[axis],rect(*ranges[axis-2],*ranges[axis-1],bevel),
                   grain=mat in (T,P), **kwargs)

    def collider(self, x, y, z):
        spans = x,y,z
        self.boxes.append(dict(shape='box', size=[round(b-a,6) for a,b in spans],
                               center=[round((a+b)/2,6) for a,b in spans], rotation=[0]*3))

    def hull(self, points):
        self.hulls.append(dict(points=[round(c,6) for p in points for c in p]))

    def build(self):
        if self.name.startswith('Rail'):
            railing(self)
        elif self.name.startswith('Pier'):
            pier(self)
        else:
            if self.family == S:
                stone(self)
            elif self.family == C:
                concrete(self)
            else:
                timber(self)
            if self.end:
                abutment(self)
            if self.edge:
                self.collider((0,self.b),(-.085,self.seat),(self.z,self.h))
        if self.name == 'EndEdgeL':
            self.faces = [(m,[(-x,y,z) for x,y,z in vs[::-1]],uv[::-1]) for m,vs,uv in self.faces]
            for box in self.boxes:
                box['center'][0] *= -1
            for hull in self.hulls:
                p = hull['points']
                p[::3] = [-x for x in p[::3]]
        return self


OPEN = False, False


def concrete(k):
    a,b,z,h = k.a,k.b,k.z,k.h
    # Deck cross-section includes the fascia, recessed drip and raised kerb.
    # Shallow V at the longitudinal formwork joint. The edge strip has
    # only one such joint, on the side that meets a mid strip.
    section = [(a,-.273),(a+.016,-.285)]
    if k.edge:
        section += [(.22,-.285),(.29,-.375),(.448,-.375),(.46,-.35),(.48,-.35),
                    (.492,-.375),(.535,-.375),(b,-.35),(b,.145),(.525,k.seat),
                    (.04,k.seat),(0,.14),(0,TOP)]
    else:
        section += [(b-.016,-.285),(b,-.273),(b,TOP)]
    section.append((a,TOP))
    k.sweep(C,2,z,h,section,(k.end,False),skip=(len(section)-1,) if k.edge else (3,5))
    k.collider((a,b),(-.285,-.085),(z,h))
    if k.end:
        return
    # Continuous haunch, narrow web, bottom flange. Open at transverse diaphragms.
    cx = -.115 if k.edge else 0.
    girder = [(-.195,k.bearing),(.195,k.bearing),(.22,-.995),(.22,-.87),
              (.115,-.8),(.115,-.445),(.30,-.285),(-.30,-.285),
              (-.115,-.445),(-.115,-.8),(-.22,-.87),(-.22,-.995)]
    k.sweep(C,2,z+.22,h-.22,[(cx+x,y) for x,y in girder],OPEN,skip=(6,))
    end = .19 if k.edge else b
    diaphragm = [(a,k.bearing),(end,k.bearing)]
    diaphragm += [(end,-.285)] if k.edge else [(b,-.273),(b-.016,-.285)]
    diaphragm += [(a+.016,-.285),(a,-.273)]
    for l,r in ((z,z+.22),(h-.22,h)):
        k.sweep(C,2,l,r,diaphragm,(l!=z,r!=h),skip=range(2 if k.edge else 1,len(diaphragm)))
    k.collider((cx-.21,cx+.21),(k.bearing,-.285),(z,h))


def timber(k):
    a,b,z,h = k.a,k.b,k.z,k.h
    # 9 real boards per texture repeat. Slight V grooves on the exposed soffit.
    count = 14 if k.end else 18
    step = (h-z)/count
    for i in range(count):
        l,r = z+i*step,z+(i+1)*step
        cross = [(-.135,l+.008),(-.126,l),(TOP,l),(TOP,r),(-.126,r),(-.135,r-.008)]
        for j in (0,2,4,5):
            u,v = cross[j],cross[(j+1)%6]
            pts = [(a,*u),(a,*v),(b,*v),(b,*u)]
            k.face(T,pts,[((zz-z)*count/(9*(h-z)) * 2,x-(.5 if k.edge else 0)) for x,y,zz in pts])
        if k.edge:
            k.face(T,[(b,*p) for p in cross])
        if k.end and i==0:
            k.face(T,[(a,-.126,z),(a,TOP,z),(b,TOP,z),(b,-.126,z)])
    k.collider((a,b),(-.135,-.085),(z,h))
    if k.edge:
        k.box(P,(.012,.405),(TOP,k.seat),(z,h),bevel=.016,caps=(k.end,False))
    if not k.end:
        for x in ([.119] if k.edge else [-.48,.48]):
            k.box(P,(x-.119,x+.119),(k.bearing,-.135),(z,h),bevel=.012,caps=OPEN)
            k.collider((x-.119,x+.119),(k.bearing,-.135),(z,h))


def arch(t):
    return -.60-2.14*(1-math.cos(t)), 3.35*math.sin(t)


def stone(k):
    a,b,z,h = k.a,k.b,k.z,k.h
    count = 23
    angles = [math.pi*(i/count-.5) for i in range(count+1)]
    path = [(k.bearing,z), (k.bearing,h)] if k.end else [
        (k.bearing,z), *map(arch,angles), (k.bearing,h)]
    k.face(S,[(a,TOP,z),(a,TOP,h),(b,TOP,h),(b,TOP,z)])
    if k.edge:
        k.box(M,(.012,.58),(TOP,k.seat),(z,h),bevel=.012,caps=(k.end,False))
    if k.end:
        k.face(S,[(a,k.bearing,z),(a,TOP,z),(b,TOP,z),(b,k.bearing,z)])
    distance = 0
    for (y,l),(yy,r) in zip(path,path[1:]):
        after = distance+math.hypot(yy-y,r-l)
        if not k.end:
            # Dressed edge course runs the full depth of the barrel mouth.
            k.face(M if k.edge else S,[(a,y,l),(b,y,l),(b,yy,r),(a,yy,r)],
                   [(distance,a),(distance,b),(after,b),(after,a)])
        if k.edge:
            k.face(S,[(b,y,l),(b,TOP,l),(b,TOP,r),(b,yy,r)],
                   [(l,y),(l,TOP),(r,TOP),(r,yy)])
        distance = after
    if k.end:
        return
    # Convex chords below the intrados. Keep the waterway clear.
    pts = [path[i] for i in (0,1,3,6,10,15,19,22,24,25)]
    for (y,l),(yy,r) in zip(pts,pts[1:]):
        k.hull([(x,Y,Z) for x in (a,b) for Y,Z in [(y,l),(yy,r),(-.085,l),(-.085,r)]])
    if not k.edge:
        return
    # Proud voussoirs. UV coordinates follow the arc even across each radial bevel.
    s = 0.
    for i,(t,u) in enumerate(zip(angles,angles[1:])):
        index = min(i,count-1-i)
        y0,z0 = arch(t)
        y1,z1 = arch(u)
        length = math.hypot(y1-y0,z1-z0)
        depth = .105 if index==11 else .074+.006*(index%3)
        height = .505 if index==11 else .392+.009*(index%2)

        def point(f,r,d):
            y = y0+f*(y1-y0)
            zz = z0+f*(z1-z0)
            angle = t+(u-t)*f
            return b+d, y+r*math.cos(angle), zz+r*math.sin(angle)

        def surface(coords):
            k.face(M,[point(*p) for p in coords],
                   [(s+f*length+(.5-f)*(depth-d),r) for f,r,d in coords])
        bevel = .014/length
        levels = [(0,0.),(bevel,depth), (1-bevel,depth),(1,0.)]
        for (f,d),(g,e) in zip(levels,levels[1:]):
            surface([(f,0,d),(f,height,d),(g,height,e),(g,0,e)])
        for r in (0,height):
            coords = [(0,r,0),(bevel,r,depth),(1-bevel,r,depth),(1,r,0)]
            if r == height:
                coords.reverse()
            k.face(M,[point(*p) for p in coords],[(s+f*length,r+d) for f,_,d in coords])
        s += length


def abutment(k):
    a,b,h = k.a,k.b,k.h
    mat = C if k.family==C else S
    top = {T:-.135,C:-.285,S:k.bearing}[k.family]
    # Solid breast wall with side returns. Keep the front as a backstop at beam ends.
    if k.family==C:
        wall = [(a,BOTTOM),(b,BOTTOM)]
        wall += ([(b,-.35),(.535,-.375),(.29,-.375),(.22,top)] if k.edge
                 else [(b,-.273),(b-.016,top)])
        wall += [(a+.016,top),(a,-.273)]
        k.sweep(mat,2,0,h,wall,skip=(2,4,5,6,7) if k.edge else range(1,len(wall)))
    else:
        k.box(mat,(a,b),(BOTTOM,top),(0,h),skip=(2,3) if k.edge else (1,2,3))
    k.collider((a,b),(BOTTOM,-.085),(0,h))
    if k.edge:
        # Splayed wing. Its buried toe follows the 40 degree approach slope.
        rise = .82
        def profile(t):
            x = b+.34+(h-t)*.31
            y = BOTTOM+(h-t)*math.tan(math.radians(40))
            return [(u,v,t) for u,v in [(b,y),(x-.09,y),(x,y+.15),(x,-rise-.065),
                                        (x-.065,-rise),(b,-rise)]]
        l,r = profile(0),profile(h)
        for i in range(len(l)-1):
            k.face(mat,[l[i],l[i+1],r[i+1],r[i]])
        k.face(mat,l,reverse=True)
        k.face(mat,r)
        k.hull(l+r)


def brace(k, x, joint, high, sign):
    # Mitre each half at the X centre. The inside edge ends short of the
    # crossing so there are no coincident planks in the plane of the bent.
    mid, radius = -2.01, .108
    dy, dx = high-mid, x-joint
    offset = math.copysign(radius,dy)
    outline = [(x,high+offset),(joint,mid+offset),(joint,mid),
               (joint+dx*radius/abs(dy),mid),(x,high-offset)]
    outward = dx*dy > 0
    def layer(z):
        return [(u,v,sign*z) for u,v in outline]
    length = math.hypot(dx,dy)
    uv = [((dx*(v-mid)-dy*(u-joint))/length,(dx*(u-joint)+dy*(v-mid))/length)
          for u,v in outline]
    for z in (.135,.21):
        k.face(P,layer(z),uv,reverse=(sign>0)==(outward!=(z==.21)))
    for i,j in [(0,1),(3,4)]+([(4,0)] if k.edge else []):
        points = [layer(.135)[i],layer(.135)[j],layer(.21)[j],layer(.21)[i]]
        k.face(P,points,[(v[2],uv[t][1] if i!=4 else uv[t][0])
                         for v,t in zip(points,[i,j,j,i])],reverse=(sign>0)!=outward)


def pier(k):
    a,b,y = k.a,k.b,k.bearing
    if k.family==T:
        # Continuous cap. Each strip contains one pile and two half-X braces.
        x = .215 if k.edge else 0
        k.box(P,(a,b),(y-.295,y),(-.196,.196),axis=0,bevel=.012,caps=(False,k.edge))
        k.box(P,(x-.142,x+.142),(BOTTOM,y-.295),(-.142,.142),axis=1,bevel=.024,caps=(False,False))
        k.collider((a,b),(y-.295,y),(-.196,.196))
        k.collider((x-.145,x+.145),(BOTTOM,y-.295),(-.225,.225))
        for sign in (-1,1):
            for high in (-1.07,-2.95):
                for joint in ([a] if k.edge else [a,b]):
                    brace(k,x,joint,high,sign)
        return
    stone_pier = k.family==S
    mat = S if stone_pier else C
    w = .48 if stone_pier else .365
    extent = b if stone_pier or not k.edge else .14
    cap = .52 if stone_pier else .55
    k.box(M if stone_pier else C,(a,extent),(y-.32,y),(-cap,cap),axis=0,
          bevel=.035,caps=(False,k.edge))
    k.collider((a,extent),(y-.32,y),(-cap,cap))
    # Chamfer the wall noses, use pointed upstream/downstream cutwaters on stone.
    tip = extent-.065
    plan = [(-w,a),(w,a)]
    if k.edge:
        plan += [(w,extent),(-w,extent)] if stone_pier else [
            (w,tip-.105),(w-.105,tip),(-w+.105,tip),(-w,tip-.105)]
    else:
        plan += [(w,b),(-w,b)]
    k.sweep(mat,1,BOTTOM,y-.32,plan,OPEN,skip=(0,) if k.edge and not stone_pier else (0,2))
    k.hull([(x,Y,z) for z,x in plan for Y in (BOTTOM,y-.32)])
    if stone_pier and k.edge:
        # Carry the nose above water and rake its coping down towards the stream.
        nose = [(b,w),(b+.91,.046),(b+.91,-.046),(b,-w)]
        foot = [(x,BOTTOM,z) for x,z in nose]
        rim = [(x,-1.85-.62*(x-b),z) for x,z in nose]
        roof = [(x,Y+.14,z) for x,Y,z in rim]
        for i in range(3):
            k.face(S,[foot[i],foot[i+1],rim[i+1],rim[i]])
            k.face(M,[rim[i],rim[i+1],roof[i+1],roof[i]])
        k.face(M,roof)
        k.hull(foot+roof)


def bolt(k,x,y,z,r=.027):
    k.sweep(G,0,x-.012,x+.012,[(y+r*math.cos(i*math.pi/3),z+r*math.sin(i*math.pi/3))
                                for i in range(6)],(True,False))


def steel_run(k, x, y, bevel):
    # A slightly wider splice collar hides the texture break. Only its
    # shoulder needs an end face. The matching half is in the next module.
    profile = rect(*x,*y,bevel)
    d = .005
    sleeve = rect(x[0]-d,x[1]+d,y[0]-d,y[1]+d,bevel+d)
    end, shoulder = RAIL/2, RAIL/2-.042
    k.sweep(G,2,-shoulder,shoulder,profile,OPEN)
    for side in (-1,1):
        k.sweep(G,2,*sorted((side*end,side*shoulder)),sleeve,OPEN)
        for i in range(len(profile)):
            j = (i+1)%len(profile)
            k.face(G,[(u,v,side*shoulder) for u,v in
                      (profile[i],sleeve[i],sleeve[j],profile[j])],reverse=side>0)


def railing(k):
    terminal = k.name=='RailEnd'
    z,h = (0,TERMINAL) if terminal else (-RAIL/2,RAIL/2)
    mid = (z+h)/2
    if k.family==S:
        side = (.035,.535) if terminal else (.072,.498)
        level = .93 if terminal else .835
        k.box(S,side,(k.seat,level),(z,h),caps=(terminal,terminal))
        k.collider(side,(k.seat,level+.16),(z,h))
        # Individual coping blocks, pitched shoulders and recessed mortar joints.
        joints = [z,h] if terminal else [-1,-.58,-.22,.22,.58,1]
        for i,(l,r) in enumerate(zip(joints,joints[1:])):
            j = min(i,len(joints)-2-i)
            high = level+[.173,.155,.165][j]
            left = .009 if terminal else [.032,.024,.036][j]
            right = .57-left
            outline = [(left,level),(right,level),(right,high-.03),
                       (right-.03,high),(left+.03,high),(left,high-.03)]
            k.sweep(M,2,l+.005,r-.005,outline)
        return
    if k.family==C:
        if terminal:
            k.box(C,(.035,.529),(k.seat,.84),(z,h),bevel=.042)
            k.box(G,(.132,.384),(.84,1.146),(z,h),axis=1,bevel=.02)
            k.box(G,(.114,.402),(1.146,1.205),(z,h),bevel=.009)
            k.collider((.035,.529),(k.seat,1.19),(z,h))
            return
        k.box(G,(.165,.425),(k.seat,.211),(-.135,.135),bevel=.006)
        k.box(G,(.243,.349),(.211,1.105),(-.052,.052),axis=1,bevel=.01,caps=OPEN)
        steel_run(k,(.169,.372),(1.105,1.19),.018)
        for y in (.33,.89):
            steel_run(k,(.17,.245),(y,y+.063),.007)
            bolt(k,.17,y+.032,0,.021)
        for i in range(-6,7):
            if i:
                c = i*2/13
                k.box(G,(.189,.222),(.393,.89),(c-.015,c+.015),axis=1,caps=OPEN)
        k.collider((.165,.36),(k.seat,1.19),(z,h))
        return
    if terminal:
        k.box(P,(.046,.365),(k.seat,1.15),(z,h),axis=1,bevel=.018)
        k.box(G,(.03,.387),(1.15,1.196),(z,h),bevel=.009)
        k.collider((.069,.365),(k.seat,1.196),(z,h))
        return
    k.box(P,(.169,.359),(k.seat,1.119),(-.095,.095),axis=1,bevel=.012,caps=OPEN)
    k.box(G,(.158,.37),(1.119,1.159),(-.109,.109),bevel=.008)
    for y in (.34,.625,.91):
        k.box(P,(.074,.17),(y,y+.144),(z,h),bevel=.008,caps=OPEN,phase=y)
        bolt(k,.074,y+.072,mid)
        k.sweep(G,0,.358,.374,[(y+.072+.026*math.cos(i*math.pi/3),.026*math.sin(i*math.pi/3))
                               for i in range(6)],(False,True))
    k.collider((.074,.359),(k.seat,1.16),(z,h))


def export(part, template):
    import bpy
    family,name = part.family,part.name
    path = OUT/family/(name+'.glb')
    path.parent.mkdir(parents=True,exist_ok=True)
    mesh = bpy.data.meshes.new(family+name)
    obj = bpy.data.objects.new(mesh.name,mesh)
    bpy.context.collection.objects.link(obj)
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    vertices,polygons,texcoords = [],[],[]
    slots = []
    for mat,points,uv in part.faces:
        if mat not in slots:
            slots.append(mat)
            mesh.materials.append(bpy.data.materials.get(mat) or bpy.data.materials.new(mat))
            mesh.materials[-1].use_backface_culling = True
        polygons.append(tuple(range(len(vertices),len(vertices)+len(points))))
        vertices.extend((x,-z,y) for x,y,z in points)
        texcoords.extend(uv)
    mesh.from_pydata(vertices,[],polygons)
    assert not mesh.validate(), name
    layer = mesh.uv_layers.new()
    for loop,uv in zip(layer.data,texcoords):
        loop.uv = uv
    for poly,(mat,_,_) in zip(mesh.polygons,part.faces):
        poly.material_index = slots.index(mat)
    mesh.update()
    bpy.ops.export_scene.gltf(filepath=str(path),export_format='GLB',use_selection=True,
                              export_materials='EXPORT',export_tangents=False,export_yup=True)
    bpy.data.objects.remove(obj,do_unlink=True)
    bpy.data.meshes.remove(mesh)
    buf = path.read_bytes()
    doc = json.loads(buf[20:20+int.from_bytes(buf[12:16],'little')])
    primitives = doc['meshes'][0]['primitives']
    order = [doc['materials'][p['material']]['name'] for p in primitives]
    assert order==slots and 'images' not in doc
    print(f"{family} {name}: {sum(doc['accessors'][p['indices']]['count']//3 for p in primitives)} triangles")
    settings = template['import']
    settings['materials'] = ['ast_'+MATERIAL[m] for m in order]
    settings['collision'].update(primitives=part.boxes,convex=part.hulls,triangles=[])
    meta = dict(schema='forge.assetMeta/1',id='ast_'+IDS[family][PARTS.index(name)],
                type='forge.model@2',license='LicenseRef-forge-project',
                source=dict(origin='Forge WebGPU, tools/structures/bridgeKit.py',author='',url=''))
    meta['import'] = settings
    path.with_suffix('.glb.meta.json').write_text(json.dumps(meta,indent=2)+'\n',encoding='utf8',newline='\n')


if __name__ == '__main__':
    import bpy
    bpy.ops.wm.read_factory_settings(use_empty=True)
    source = OUT.parents[1]/'roads/MountainAsphalt/MountainAsphalt_module.glb.meta.json'
    template = json.loads(source.read_text())
    for family in BAY:
        for name in PARTS:
            export(Part(family,name).build(),template)


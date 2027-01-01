import { ROAD_MELT_WATER as m } from "../../engine/environment/roadWater.ts";
import { SNOW_TRAFFIC as c } from "../../engine/environment/snowTraffic.ts";
import { SNOW_PLOUGH as p } from "../../engine/environment/snowPlough.ts";
import { SNOW_WALK as w } from "../../engine/environment/snowWalk.ts";
import { RIM, SIDE_SCALE, STRIP_WIDTH, STRIP_LENGTH, TILE_METRES, TRACK_SIZE } from "../../engine/environment/snowTrackMap.ts";
import * as TSLTyped from "three/tsl";
import type { CorridorBindings } from "./snowCorridor.ts";
import type { RoadFrame } from "./terrainRegional.ts";
import type { THIN_TRACKS } from "./roadSnowFilm.ts";
import { WHEEL_OFFSET } from "../../engine/terrain/snowUse.ts";

// Mirror terrain.ts's untyped TSL arithmetic and dynamic uniform indexing.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyNode = any;
const { Fn, If, struct, dFdx, dFdy, dot, length, sign, cameraPosition, distance, uint, uvec4, smoothstep, vec4, abs, clamp, cos, float, floor, fract, int, max, min, mix, select, sin, vec2, vec3 } =
  TSLTyped as unknown as Record<string, AnyNode>;

/** Height change per world metre along X and Z. */
export const gradientBy = (dPx: AnyNode, dPy: AnyNode): ((height: AnyNode) => AnyNode) => {
  const det = dPx.x.mul(dPy.y).sub(dPx.y.mul(dPy.x));
  return (height) => {
    const dx = dFdx(height), dy = dFdy(height);
    return vec2(dx.mul(dPy.y).sub(dy.mul(dPx.y)), dPx.x.mul(dy).sub(dPy.x.mul(dx)))
      .div(select(abs(det).greaterThan(0.0000001), det, float(1)));
  };
};

/** TSL twin of wheelLines. Section = lanes (-1 paths, -2 doors), width, centre gap, half. */
export function wheelLinesNode(section: AnyNode, lane: AnyNode) {
  const split = section.z.greaterThan(0);
  const middle = select(split, float(0), lane.add(.5).mul(section.y).sub(section.w));
  const offset = select(split, section.w.add(section.z.mul(.5)).mul(.5), float(WHEEL_OFFSET));
  return vec2(middle.sub(offset), middle.add(offset));
}

/** Two lane strips, junction tiles, tyre detail, boot prints and dirt. */
export const TILE_CAPACITY = 6, DETAIL_LAYER = 2 + TILE_CAPACITY, WALK_LAYER = DETAIL_LAYER + 1, DIRT_LAYER = WALK_LAYER + 1;
const SEAM_SLOPE = 1.5;
/** Share of the loose snow pressed at a seam's vertices from which it counts as fully driven. */
const SEAM_PRESSED = .4;

export interface SnowBindings {
  readonly atlas: AnyNode;
  readonly rects: AnyNode;
  readonly active: AnyNode;
  /** The roads past the terrain's grid. */
  readonly corridor: CorridorBindings;
}

export function vertexOnlySnow(builder: AnyNode) {
  const backend = builder.renderer.backend;
  return backend.isWebGLBackend || (backend.device?.limits?.maxSampledTexturesPerShaderStage ?? 32) <= 16;
}

// The low seven bits are the old profile/frame code (up to 65).
// The upper bits are one plus the most interior tile index, zero outside.
export function snowTileCode(maps: SnowBindings, code: AnyNode, xz: AnyNode) {
  const room = float(0).toVar(), id = uint(0).toVar();
  If(maps.active.greaterThan(0).and(code.greaterThan(uint(0))), () => {
    for (let i = 0; i < TILE_CAPACITY; i++) {
      const rect = maps.rects.element(int(i)), delta = abs(xz.sub(rect.xy));
      const d = rect.w.sub(max(delta.x, delta.y)).toVar();
      If(d.greaterThan(room), () => { room.assign(d); id.assign(uint(i + 1)); });
    }
  });
  return code.add(id.mul(uint(128)));
}

/** A cubic B-spline removes flat facets when a texel spans many pixels. */
function relief(atlas: AnyNode, layer: AnyNode, uv: AnyNode, dx: AnyNode, dy: AnyNode) {
  const tap = (at: AnyNode) => atlas.sample(at).depth(layer);
  const seen = tap(uv).grad(dx, dy).toVar();
  const close = smoothstep(.5, 1.5, max(dot(dx, dx), dot(dy, dy)).sqrt().mul(TRACK_SIZE)).oneMinus().toVar();
  If(close.greaterThan(0), () => {
    const at = uv.mul(TRACK_SIZE).sub(.5).toVar(), f = fract(at).toVar(), base = floor(at).add(.5).toVar();
    const f2 = f.mul(f).toVar(), f3 = f2.mul(f).toVar();
    const w0 = f.oneMinus().pow(3).div(6).toVar(), w1 = f3.mul(3).sub(f2.mul(6)).add(4).div(6).toVar();
    const w3 = f3.div(6).toVar(), low = w0.add(w1).toVar(), high = low.oneMinus().toVar();
    const a = base.sub(1).add(w1.div(low)).div(TRACK_SIZE).toVar(), b = base.add(1).add(w3.div(high)).div(TRACK_SIZE).toVar();
    const smooth = tap(a).level(0).mul(low.x).add(tap(vec2(b.x, a.y)).level(0).mul(high.x)).mul(low.y)
      .add(tap(vec2(a.x, b.y)).level(0).mul(low.x).add(tap(b).level(0).mul(high.x)).mul(high.y));
    seen.assign(mix(seen, smooth, close));
  });
  return seen;
}

const SnowPixel = struct({ track: "vec4", stain: "vec4", lump: "float", cover: "float", cut: "float", slope: "vec2" }, "ForgeSnowPixel");

function freshCover(t: AnyNode, fresh: AnyNode) {
  const start = t.mul(c.freshShift);
  return smoothstep(start, start.add(c.freshBand), fresh);
}

function bareShare(press: AnyNode, thaw: AnyNode) {
  const start = mix(c.thawFrom, c.thawTo, thaw);
  return select(thaw.greaterThan(0), smoothstep(start, start.add(c.thawBand), press), float(0));
}

function wornDepth(depth: AnyNode, excess: AnyNode, pressed: AnyNode, ridge: AnyNode, bare: AnyNode) {
  const worn = max(min(c.packed, depth), depth.sub(excess.mul(pressed)).add(ridge));
  return mix(worn, min(worn, c.bareDepth), bare);
}

function colourCover(t: AnyNode, fresh: AnyNode, grain: AnyNode) {
  return freshCover(t, clamp(fresh.add(grain.sub(.5).mul(1.2).mul(fresh).mul(fresh.oneMinus())), 0, 1));
}

// Four corners in one u32 vector. Convert through i32 for negative road coordinates.
function bankNoise(point: AnyNode) {
  const i = floor(point).toVar(), f = smoothstep(vec2(0), vec2(1), fract(point)).toVar();
  const x = uint(int(i.x)).mul(uint(1597334677)).toVar(), y = uint(int(i.y)).mul(uint(3812015801)).toVar();
  const x1 = x.add(uint(1597334677)), y1 = y.add(uint(3812015801));
  const v = uvec4(x, x1, x, x1).bitXor(uvec4(y, y, y1, y1)).toVar();
  const a = v.bitXor(v.shiftRight(uvec4(15))).mul(uvec4(2654435769)).toVar();
  const h = vec4(a.bitXor(a.shiftRight(uvec4(13))).mul(uvec4(3266489917)).shiftRight(uvec4(8))).div(8388608).sub(1);
  const row = mix(h.xz, h.yw, f.x).toVar();
  return mix(row.x, row.y, f.y);
}

// Twin of ploughedSnow. Depth before wear, bank share and dirt on its road-facing side.
export function plough(depth: AnyNode, frame: AnyNode, section: AnyNode, framed: AnyNode, walk: AnyNode,
  amount: AnyNode, fresh: AnyNode, fade: AnyNode, opening: AnyNode, pixel: boolean) {
  const out = vec4(depth, 0, 0, 0).toVar();
  const keep = mix(...p.keep, fresh);
  If(section.x.greaterThan(0).and(section.z.equal(0)).and(frame.z.greaterThan(fade.mul(p.traffic[0]))).and(depth.greaterThan(keep)), () => {
    const share = smoothstep(...p.traffic, frame.z.div(max(fade, .00001))).mul(smoothstep(0, p.amount, amount)).mul(fade).toVar();
    const removed = depth.sub(keep).toVar();
    const churn = max(0, frame.w);
    If(framed, () => {
      const s = abs(frame.x).sub(section.w).toVar();
      const room = select(walk.x.lessThan(0), float(1e4), walk.x.sub(section.w)).toVar();
      const u = s.add(mix(...p.inner, clamp(room.sub(p.tight).div(p.room), 0, 1))).toVar();
      const sidewalk = s.greaterThanEqual(room);
      const cleared = select(sidewalk, float(0), max(smoothstep(...p.clear, u).oneMinus(), churn));
      out.x.subAssign(removed.mul(share).mul(max(cleared, opening)));
      const closed = share.mul(max(opening, select(sidewalk, float(0), churn)).oneMinus()).toVar();
      If(closed.greaterThan(0).and(u.greaterThan(-p.wander)).and(u.lessThan(p.end + p.wander)), () => {
        const phase = select(frame.x.lessThan(0), float(Math.PI), float(0));
        const wave = sin(frame.y.mul(p.slow).add(phase).add(sin(frame.y.mul(p.bend)).mul(1.4))).toVar();
        const at = u.sub(wave.mul(p.wander)).toVar();
        out.y.assign(closed.mul(smoothstep(0, p.rise, at)).mul(smoothstep(p.fall, p.end, at).oneMinus()));
        If(out.y.greaterThan(0), () => {
          const point = vec2(frame.y, frame.x.add(select(frame.x.lessThan(0), float(17), float(0)))).div(p.cell).toVar();
          const noise = mix(bankNoise(point), bankNoise(point.mul(2)), p.detail);
          const lumps = wave.mul(p.swell).add(1).add(noise.mul(p.amplitude));
          const crest = max(depth.mul(p.height), removed.div(removed.add(p.melt))).mul(lumps);
          out.x.addAssign(max(0, crest.sub(out.x)).mul(out.y));
        });
        if (pixel) {
          const face = smoothstep(.15, p.rise, at).oneMinus().toVar();
          out.z.assign(closed.mul(mix(.5, 1, face)).mul(smoothstep(p.rise, .65, at).oneMinus()).mul(smoothstep(-.2, 0, at)));
          // How far up the road face, in metres of about its height.
          out.w.assign(smoothstep(0, p.rise, at).mul(p.climb));
        }
      });
    }).Else(() => { out.x.subAssign(removed.mul(share).mul(churn)); });
  });
  return out;
}

function walkWear(atlas: AnyNode, frame: AnyNode, path: AnyNode, section: AnyNode, walk: AnyNode, bank: AnyNode, reliefScale: AnyNode,
  depth: AnyNode, t: AnyNode, weather: AnyNode, band: AnyNode, bare: AnyNode, visible: AnyNode,
  result: AnyNode, drawn: AnyNode, seam: AnyNode, xz: AnyNode, dx: AnyNode, dy: AnyNode, px: AnyNode, py: AnyNode, far: boolean) {
  const calm = drawn === undefined ? select(path, float(0), frame.w).toVar() : clamp(frame.w.negate(), 0, 1);
  // Below zero for the pixels: beside a kerb the road reads its share of churned snow from the same number.
  if (drawn === undefined) frame.w.assign(calm.negate());
  const left = frame.x.lessThan(0);
  const u = select(path, frame.x, abs(frame.x).sub(walk.x.add(walk.y).mul(.5))).toVar();
  const half = select(path, section.w, walk.y.sub(walk.x).mul(.5)).toVar();
  const at = frame.y.add(select(path, float(w.pathPhase), select(left, float(0), float(w.rightPhase)))).toVar();
  const wide = min(mix(...w.width, t), half.mul(w.maxShare)).toVar();
  const room = clamp(half.sub(wide), 0, w.wander).mul(calm.oneMinus()).toVar();
  const slow = at.mul(w.slow), fast = at.mul(w.fast).add(w.shift);
  const offset = u.sub(room.mul(sin(slow).mul(w.waves[0]).add(sin(fast).mul(w.waves[1])))).toVar();
  const border = half.add(select(path, float(w.pathMargin), float(0))).sub(abs(u)).toVar();
  const inside = smoothstep(wide.sub(w.innerFade), wide.add(w.outerFade), abs(offset)).oneMinus()
    .mul(smoothstep(0, w.border, border)).mul(bank.oneMinus()).toVar();
  band.assign(inside);
  // Only ordinary paths fill in. A door walk still uses the path's prints.
  const fresh = select(section.x.equal(-1), weather.x, float(0)).toVar();
  const cover = freshCover(t, fresh).toVar();
  visible.assign(cover.oneMinus());
  const pressed = inside.mul(mix(...w.pressure, smoothstep(0, w.full, t))).mul(cover.mul(c.buried).oneMinus());
  const press = pressed.div(w.pressure[1]);
  bare.assign(bareShare(press, weather.y));
  result.x.assign(wornDepth(depth, max(0, depth.sub(c.packed)), pressed, float(0), bare));
  const slush = mix(...w.slush, t).mul(select(path, float(w.pathSlush), float(1)));
  result.y.assign(inside.mul(slush));
  if (drawn === undefined || far) return;
  const near = smoothstep(...c.fineFade, distance(cameraPosition.xz, xz)).oneMinus().toVar();
  If(seam, () => {
    // No metres to lay prints along: crumbs by world position fill the gap between two sidewalks.
    bare.assign(0);
    const trodden = clamp(depth.sub(drawn).div(depth.sub(c.packed).max(.001)), 0, 1).toVar();
    const crumbs = atlas.sample(xz.div(c.crumbSize)).depth(int(DETAIL_LAYER)).grad(px.div(c.crumbSize), py.div(c.crumbSize)).g
      .mul(2).sub(1).mul(near).mul(smoothstep(0, .4, trodden)).toVar();
    visible.assign(colourCover(t, fresh, crumbs.mul(.5).add(.5)).oneMinus());
    result.x.assign(drawn.add(crumbs.mul(w.denseHeight * .4).mul(visible).mul(reliefScale)));
    result.y.assign(trodden.mul(slush));
    result.w.assign(crumbs.mul(w.light).add(1));
  }).ElseIf(near.greaterThan(0).and(border.greaterThan(0)), () => {
    const size = vec2(...w.size), scale = size.mul(w.stretch);
    const slope = room.mul(cos(slow).mul(w.slow * w.waves[0]).add(cos(fast).mul(w.fast * w.waves[1]))).toVar();
    const sign = select(path.or(left.not()), float(1), float(-1));
    const grad = (d: AnyNode) => vec2(d.x.mul(sign).sub(d.y.mul(slope)), d.y).div(scale).toVar();
    const uv = vec2(offset, at).div(scale).add(vec2(.5, 0)).toVar();
    const rb = relief(atlas, int(WALK_LAYER), uv, grad(dx), grad(dy)).rb.mul(2).sub(1).toVar();
    If(path.not(), () => { bare.assign(bareShare(press.sub(rb.y.mul(.06).mul(near)), weather.y)); });
    visible.assign(colourCover(t, fresh, rb.y.mul(.5).add(.5)).oneMinus());
    const mirror = select(path.or(left), float(1), float(-1));
    const singleUV = vec2(u.mul(mirror), at).div(size).add(vec2(.5, 0)).toVar();
    const singleScale = vec2(sign.mul(mirror), 1).div(size);
    const g = relief(atlas, int(WALK_LAYER), singleUV, dx.mul(singleScale), dy.mul(singleScale)).g.mul(2).sub(1).toVar();
    const dense = inside.mul(smoothstep(...w.dense, t)).toVar();
    const single = inside.oneMinus().mul(smoothstep(...w.single, t)).mul(smoothstep(0, w.singleBorder, border)).mul(bank.oneMinus()).toVar();
    const height = dense.mul(rb.x).mul(w.denseHeight).add(single.mul(g).mul(w.singleHeight));
    result.x.assign(max(min(depth, c.packed - w.reliefFloor), result.x.add(near.mul(height).mul(visible).mul(reliefScale))));
    const shade = dense.mul(rb.y.mul(w.light).add(min(0, rb.x).mul(w.denseShade))).add(single.mul(min(0, g)).mul(w.singleShade));
    result.w.assign(near.mul(shade).add(1));
    If(path, () => { result.y.addAssign(smoothstep(w.earth[0], w.earth[1], rb.x.negate()).mul(w.earth[2]).mul(dense)); });
  });
}

function snowDirt(atlas: AnyNode, weather: AnyNode, t: AnyNode, xz: AnyNode, px: AnyNode, py: AnyNode, reliefScale: AnyNode,
  where: AnyNode, spray: AnyNode, beyond: AnyNode, bank: AnyNode, visible: AnyNode, result: AnyNode, stain: AnyNode, lump: AnyNode, far: boolean) {
  const range = far ? null : distance(cameraPosition.xz, xz);
  const dirty = t.greaterThan(.12).and(far ? where.greaterThan(0) : where.greaterThan(0).or(spray)).or(bank.z.greaterThan(0));
  const active = weather.w.greaterThan(0).and(visible.greaterThan(0)).and(dirty);
  const end = c.fineFade[1] * 1.6;
  If(far ? active : active.and(range.lessThan(end)), () => {
    const rotate = (p: AnyNode) => vec2(dot(p, vec2(.8, -.6)), dot(p, vec2(.6, .8))).div(17);
    const broad = atlas.sample(rotate(xz)).depth(int(DIRT_LAYER)).grad(rotate(px), rotate(py)).r.toVar();
    const near = atlas.sample(xz.div(4.1)).depth(int(DIRT_LAYER)).grad(px.div(4.1), py.div(4.1)).rgb.toVar();
    const patch = smoothstep(.22, .9, near.r.mul(.65).add(broad.mul(.5)));
    if (!far) If(spray, () => {
      const spots = smoothstep(.42, .75, near.r.mul(.6).add(broad.mul(.4)));
      where.assign(max(where, smoothstep(0, 1.3, beyond).oneMinus().mul(spots).mul(.6)));
    });
    const strength = weather.w.mul(mix(.25, 1, weather.z)).mul(smoothstep(.12, .85, t)).mul(where).mul(bank.y.oneMinus());
    const roadFace = weather.w.mul(mix(.75, 1, weather.z)).mul(bank.z).mul(max(patch, bank.w.div(p.climb).oneMinus().mul(.4)));
    const dirt = clamp(max(strength.mul(patch), roadFace), 0, 1).mul(visible).toVar();
    if (!far) dirt.mulAssign(smoothstep(end - 10, end, range).oneMinus());
    stain.xy.assign(vec2(dirt, near.g.mul(dirt)));
    lump.assign(near.b);
    if (far) return;
    const lumps = near.b.mul(255).sub(128).div(128).mul(.006).mul(dirt);
    result.x.addAssign(lumps.mul(smoothstep(...c.fineFade, range).oneMinus()).mul(reliefScale));
  });
}

/** Differentiate metres before branching, then scale by the chosen lane. */
export function trackGradients(frame: AnyNode, xz: AnyNode) {
  return { dx: dFdx(frame.xy).toVar(), dy: dFdy(frame.xy).toVar(), px: dFdx(xz).toVar(), py: dFdy(xz).toVar() };
}

type TrackGradients = ReturnType<typeof trackGradients>;

function frameSeam({ dx, dy, px, py }: TrackGradients) {
  return dx.x.mul(dx.x).add(dy.x.mul(dy.x)).greaterThan(dot(px, px).add(dot(py, py)).mul(SEAM_SLOPE ** 2)).toVar();
}

function laneInside(section: AnyNode, framed: AnyNode, a: AnyNode, gap: AnyNode, frame: AnyNode) {
  const edge = select(section.w.lessThan(c.narrowHalf), min(c.edge, section.w.mul(c.narrowShare)), float(c.edge));
  const stripInside = smoothstep(section.w.sub(edge), section.w, a).oneMinus()
    .mul(select(gap.greaterThan(0), smoothstep(gap, gap.add(c.centreEdge), a), float(1)));
  const lane = select(framed, stripInside, float(0)).toVar();
  return lane.add(max(0, frame.w).mul(lane.oneMinus())).toVar();
}

// A repeating lane strip gives way to the junction's world-space picture.
function trackPicture(maps: SnowBindings, frame: AnyNode, section: AnyNode, framed: AnyNode, id: AnyNode, slot: AnyNode,
  xz: AnyNode, gradients?: TrackGradients, cubic = false) {
  const a = abs(frame.x), gap = section.z.mul(.5);
  const rect = maps.rects.element(max(int(0), slot.sub(int(1)))).toVar();
  const delta = xz.sub(rect.xy).toVar();
  const room = select(slot.greaterThan(int(0)), rect.w.sub(max(abs(delta.x), abs(delta.y))), float(0));
  const weight = smoothstep(TILE_METRES / TRACK_SIZE / 2, 1, room).toVar();
  const neutral = vec4(RIM / (1 + RIM), 0, .5, 128 / 255);
  const value = neutral.toVar();
  If(weight.lessThan(1).and(framed).and(a.lessThan(section.w)), () => {
    const split = gap.greaterThan(0);
    const lane = select(split, float(0), clamp(floor(frame.x.add(section.w).div(section.y)), 0, section.x.sub(1))).toVar();
    const odd = int(lane).mod(int(2)).equal(int(1));
    const pair = wheelLinesNode(section, lane);
    const offset = frame.x.sub(pair.x.add(pair.y).mul(.5));
    const scale = vec2(select(odd, float(-1), float(1)).mul(2 * WHEEL_OFFSET / STRIP_WIDTH).div(pair.y.sub(pair.x)), 1 / STRIP_LENGTH);
    const uv = vec2(offset, frame.y.add(select(odd, float(27), float(0)))).mul(scale).add(vec2(.5, 0));
    const room = select(split, section.w, section.y.mul(.5)).sub(abs(offset));
    const fade = smoothstep(0, .22, room).mul(smoothstep(1.65, 1.95, abs(offset.mul(scale.x).mul(STRIP_WIDTH))).oneMinus());
    const tap = maps.atlas.sample(uv).depth(id.add(int(lane)).mod(int(2)));
    value.assign(mix(neutral, gradients ? tap.grad(gradients.dx.mul(scale), gradients.dy.mul(scale)) : tap.level(0), fade));
  });
  If(weight.greaterThan(0), () => {
    const uv = delta.div(TILE_METRES).add(.5).toVar();
    const tap = maps.atlas.sample(uv).depth(int(rect.z));
    const seen = !gradients ? tap.level(0)
      : cubic ? relief(maps.atlas, int(rect.z), uv, gradients.px.div(TILE_METRES), gradients.py.div(TILE_METRES))
      : tap.grad(gradients.px.div(TILE_METRES), gradients.py.div(TILE_METRES));
    value.assign(mix(value, seen, weight));
  });
  return { value, weight };
}

/** The film follows the wheel lines after the snow is gone. No relief or foot traffic. */
export function wheelLineNode(maps: SnowBindings, records: AnyNode, amount: AnyNode, frame: AnyNode,
  packed: AnyNode, xz: AnyNode, gradients: TrackGradients) {
  const line = float(0).toVar();
  const code = int(packed).mod(int(128)), slot = int(packed).div(int(128));
  const t = frame.z.mul(amount);
  If(maps.active.greaterThan(0).and(code.greaterThan(int(1))).and(t.greaterThan(m.traffic[0])), () => {
    const id = code.div(int(2)), index = id.sub(int(1)).mul(int(2));
    const section = records.element(index).toVar(), framed = code.mod(int(2)).equal(int(1));
    const a = abs(frame.x), gap = section.z.mul(.5);
    const walks = records.element(index.add(int(1)));
    const walk = select(frame.x.lessThan(0), walks.xy, walks.zw);
    const seam = frameSeam(gradients);
    const onRoad = framed.not().or(a.greaterThanEqual(gap).and(walk.x.lessThan(0).or(a.lessThan(walk.x))));
    const inside = laneInside(section, framed, a, gap, frame);
    If(section.x.greaterThan(0).and(seam.or(onRoad)).and(inside.greaterThan(0).or(slot.greaterThan(int(0)))), () => {
      const { value, weight } = trackPicture(maps, frame, section, framed, id, slot, xz, gradients);
      const rut = value.r.mul(1 + RIM).sub(RIM), light = value.g;
      // At a seam only the junction is reliable. Its tracks can also cross a lane edge.
      inside.assign(select(seam, weight, max(inside, weight.mul(smoothstep(.02, .2, max(rut, light))))));
      const groove = smoothstep(...m.line, max(rut, light.mul(.6)));
      line.assign(inside.mul(groove).mul(smoothstep(...m.traffic, t)).mul(mix(1 - m.grain, 1, value.b)));
    });
  });
  return line;
}

interface TrackPixel {
  drawn: AnyNode;
  thin: typeof THIN_TRACKS;
  far?: boolean;
  reframe?: () => RoadFrame;
  gradients?: TrackGradients;
  /** The road's own film: how white it is. It has no churn at a mouth, so there the junction's picture leads. */
  white?: AnyNode;
}

/** Twin of sampleSnowTracks and wornSnowTracks. The packed result is
 * height for the gradient, slush, wet, brightness. Only pixels see relief. */
export function trackWearNode(maps: SnowBindings, records: AnyNode, amount: AnyNode, weather: AnyNode, fade: AnyNode, unworn: AnyNode,
  given: AnyNode, packed: AnyNode, xz: AnyNode, fallback: AnyNode, fallbackMelt: AnyNode, pixel?: TrackPixel) {
  const { drawn, far = false, reframe, gradients, white } = pixel ?? {}, detail = !!pixel && !far;
  return Fn((builder: AnyNode) => {
    const compact = vertexOnlySnow(builder);
    if (pixel && compact) return SnowPixel(vec4(drawn, fallback), vec4(0, 0, fallbackMelt.xy), float(.5), fallbackMelt.z.oneMinus(), float(0), vec2(0));
    // Dirt, grit, greying, meltwater. A path opens straight onto the terrain.
    const stain = vec4(0).toVar(), opening = float(0).toVar();
    const lump = float(.5).toVar(), cut = float(0).toVar(), slope = pixel ? vec2(0).toVar() : null;
    const result = vec4(unworn, 0, 0, 1).toVar();
    const frame = detail && reframe ? given.toVar() : given;
    const sampleGradients = gradients ?? (pixel ? trackGradients(given, xz) : undefined);
    const { dx, dy, px, py } = sampleGradients ?? { dx: null, dy: null, px: null, py: null };
    const code = detail && reframe ? int(packed).mod(int(128)).toVar() : int(packed).mod(int(128)), slot = int(packed).div(int(128));
    const active = maps.active.greaterThan(0).and(amount.greaterThan(0)).and(code.greaterThan(int(0)))
      .and(frame.z.greaterThan(0)).and((white ?? unworn).greaterThan(0));
    If(pixel ? active : active.and(unworn.greaterThan(c.packed).or(weather.y.greaterThan(0))), () => {
      const reliefScale = detail ? smoothstep(0, c.packed * 1.8, unworn).toVar() : null;
      // Two road frames meet inside one triangle: across means nothing between its vertices.
      const seam = detail ? frameSeam(sampleGradients!) : null;
      if (detail && reframe) If(seam, () => {
        const own = reframe();
        // A path runs into a road at an angle: there the picture must not go on.
        const record = (at: AnyNode) => at.div(int(2)).sub(int(1)).mul(int(2));
        const road = (at: AnyNode) => at.mod(int(2)).equal(int(1)).and(records.element(record(at)).x.greaterThan(0));
        If(own.around.reduce((all, at) => all.and(road(at)), own.found.and(road(own.code))), () => {
          // Lanes and sidewalks only: the snow beside them is shaped by its vertices.
          const a = abs(own.frame.x), walks = records.element(record(own.code).add(int(1)));
          const walk = select(own.frame.x.lessThan(0), walks.xy, walks.zw);
          If(a.lessThan(records.element(record(own.code)).w).or(a.greaterThanEqual(walk.x).and(a.lessThanEqual(walk.y))), () => {
            frame.xy.assign(own.frame);
            code.assign(own.code);
            dx.assign(own.x.mul(px.x).add(own.z.mul(px.y)));
            dy.assign(own.x.mul(py.x).add(own.z.mul(py.y)));
            seam.assign(false);
          });
        });
      });
      const id = code.div(int(2)), index = id.sub(int(1)).mul(int(2));
      const section = records.element(index).toVar(), framed = code.mod(int(2)).equal(int(1));
      const a = abs(frame.x), gap = section.z.mul(.5);
      const inside = laneInside(section, framed, a, gap, frame);
      // With no frame of its own, how far the vertices themselves are pressed says what is driven.
      if (detail) If(seam, () => {
        // The film has no drawn height. Keep its old zero pressure until thaw, then trust the junction.
        const pressed = white ? select(weather.y.greaterThan(0), float(1), float(0))
          : smoothstep(0, SEAM_PRESSED, unworn.sub(drawn).div(unworn.sub(c.packed).max(.001)));
        // Thin snow is not pressed at all: there the junction's picture alone says it.
        inside.assign(mix(1, pressed, smoothstep(c.packed, c.packed * 1.8, unworn)));
      });
      const walks = records.element(index.add(int(1)));
      const walk = select(frame.x.lessThan(0), walks.xy, walks.zw);
      const path = section.x.lessThan(0);
      const onWalk = walk.x.greaterThan(0).and(a.greaterThanEqual(walk.x)).and(a.lessThanEqual(walk.y));
      // Between two frames only the vertices know: sidewalks meet where their band runs straight.
      const sidewalk = framed.and(detail ? select(seam, frame.w.lessThan(-.5), onWalk) : onWalk);
      const onRoad = framed.not().or(a.greaterThanEqual(gap).and(walk.x.lessThan(0).or(a.lessThan(walk.x))));
      const valid = detail ? seam.or(onRoad) : onRoad;
      // The grid packs traffic times fade. With a corridor the final height already fades,
      // so compute the full road profile here, including the crest and the sidewalk.
      const handover = !compact && (!pixel || reframe)
        ? (maps.corridor.grid as AnyNode).z.greaterThan(0).and(path.not()).and(unworn.greaterThan(mix(...p.keep, weather.x))) : null;
      const use = handover ? vec4(frame.xy, select(handover, frame.z.div(max(fade, .00001)), frame.z), frame.w) : frame;
      const ploughed = plough(unworn, use, section, framed, walk, amount, weather.x,
        handover ? select(handover, float(1), fade) : fade, fallback.x, !!pixel);
      // Between two frames the coordinates mean nothing.
      const bank = detail ? select(seam, vec4(unworn, 0, 0, 0), ploughed).toVar() : ploughed;
      const depth = bank.x;
      result.x.assign(depth);
      inside.mulAssign(bank.y.oneMinus());
      // Keep road colour up to the handover. Paths still leave with the grid.
      const traffic = detail ? select(path, frame.z, frame.z.div(max(fade, .02)).mul(smoothstep(0, .06, fade))) : use.z;
      const t = min(1, traffic.mul(amount)).toVar();
      const visible = float(1).toVar();
      const bare = float(0).toVar(), band = float(0).toVar(), where = float(0).toVar();
      If(path.or(sidewalk), () => {
        walkWear(maps.atlas, frame, path, section, walk, bank.y, reliefScale, depth, t, weather, band, bare, visible, result, drawn, seam, xz, dx, dy, px, py, far);
        opening.assign(select(path, bare, float(0)));
        if (pixel) where.assign(band.mul(select(path, float(.4), float(.8))));
      }).ElseIf(section.x.greaterThan(0).and(white ? inside.greaterThan(0).or(slot.greaterThan(int(0))) : inside.greaterThan(0)).and(valid), () => {
        const { value, weight } = trackPicture(maps, frame, section, framed, id, slot, xz, sampleGradients, detail);
        const raw = value.r.mul(1 + RIM).sub(RIM);
        if (white) inside.assign(max(inside, weight.mul(smoothstep(.02, .2, max(raw, value.g)))));
        band.assign(inside);
        const rut = raw.mul(mix(...c.rutStrength, min(1, t.div(c.fullRut))));
        // Vertices carry the wheel lines alone, as wornSnowTracks does for the wheels.
        const light = pixel ? value.g.mul(mix(...c.lightStrength, t)) : float(0);
        const flat = smoothstep(c.blanket[0], c.blanket[1], t).mul(c.blanket[2]);
        const between = pixel ? flat.mul(value.b.mul(2).sub(1).mul(c.blanketVariation).add(1)) : flat;
        const shaded = inside.mul(mix(between, 1, max(rut, light)));
        bare.assign(bareShare(shaded, weather.y));
        const excess = max(0, depth.sub(c.packed));
        const ridge = min(c.ridgeMax, max(0, rut.add(light).negate()).mul(excess)).mul(inside);
        result.x.assign(wornDepth(depth, excess, shaded, ridge, bare));
        if (pixel || compact) {
          // Tyre lines run along the wheel line at its own metres across; which way it runs hardly matters to
          // streaks this long, so world metres serve along it. Crumbs of trampled snow lie between the lines.
          const fine = far ? float(0) : float(0).toVar();
          if (detail) {
            const near = smoothstep(...c.fineFade, distance(cameraPosition.xz, xz)).oneMinus().mul(inside).toVar();
            If(near.greaterThan(0), () => {
              const wide = max(dot(px, px), dot(py, py)).sqrt(), narrow = min(dot(px, px), dot(py, py)).sqrt().mul(1.5).min(wide);
              const side = value.a.sub(128 / 255).mul(255 / SIDE_SCALE);
              const tyre = maps.atlas.sample(vec2(side.div(c.tyreSize[0]).add(.5), xz.x.add(xz.y).mul(Math.SQRT1_2 / c.tyreSize[1])))
                .depth(int(DETAIL_LAYER)).grad(vec2(narrow.div(c.tyreSize[0]), 0), vec2(0, wide.div(c.tyreSize[1]))).r;
              const crumbs = maps.atlas.sample(xz.div(c.crumbSize)).depth(int(DETAIL_LAYER)).grad(px.div(c.crumbSize), py.div(c.crumbSize)).g;
              fine.assign(mix(crumbs, tyre, smoothstep(.05, .45, max(raw, value.g))).mul(2).sub(1).mul(near));
            });
          }
          const grooves = vec2(raw.sub(fine.mul(c.tyreDry)), max(raw, value.g)).toVar();
          const strength = float(1).toVar();
          if (pixel) If(unworn.lessThan(pixel.thin.fade[1]), () => {
            // A broad mip leaves metre-long changes.
            const { size, footprint, variation, fade, midtones } = pixel.thin;
            const grad = (d: AnyNode, axis: AnyNode) => select(length(d).lessThan(footprint), axis.mul(footprint), d).div(size);
            const patch = maps.atlas.sample(xz.div(size)).depth(int(DIRT_LAYER))
              .grad(grad(px, vec2(1, 0)), grad(py, vec2(0, 1))).r.toVar();
            const thin = smoothstep(...fade, unworn).oneMinus();
            const change = smoothstep(...midtones, patch).mul(2).sub(1).mul(variation).mul(thin).toVar();
            grooves.addAssign(smoothstep(vec2(0), vec2(.2), grooves).mul(change));
            strength.assign(change.add(1));
          });
          const wet = inside.mul(smoothstep(...c.wetGroove, grooves.x))
            .mul(min(1, smoothstep(...c.wetTraffic, t.add(value.b.sub(.5).mul(c.wetGrain))).mul(strength)));
          const slush = inside.sub(wet).mul(min(1, smoothstep(...c.slushTraffic, t).mul(strength)))
            .mul(mix(between.mul(c.slushBetween), 1, smoothstep(...c.slushGroove, grooves.y)));
          result.yzw.assign(vec3(slush, wet, value.b.mul(c.wetNoise).add(c.wetLight).add(fine.mul(c.fineLight))));
          if (pixel) {
            if (detail) result.x.addAssign(fine.mul(c.fineHeight).mul(reliefScale));
            const rim = max(0, raw.negate()).div(RIM);
            where.assign(inside.mul(max(slush, rim).mul(.45).add(.55)));
            If(far ? framed : white ? framed.and(inside.greaterThan(0)) : framed.and(seam.not()), () => { where.assign(max(where, smoothstep(section.w.sub(.7), section.w, a))); });
            if (detail) If(seam.and(weight.lessThan(1)), () => {
              result.x.assign(mix(drawn, result.x, weight));
              result.yz.mulAssign(weight);
            });
          }
        }
      });
      if (pixel || compact) {
        // Colour precedes compaction. The vertex-only fallback keeps its old depth gate.
        visible.mulAssign(white ?? (pixel ? smoothstep(0, pixel.thin.colour, unworn) : max(smoothstep(c.packed, c.packed * 1.8, unworn), smoothstep(0, .05, weather.y))));
        result.yz.mulAssign(visible);
        result.w.assign(mix(1, result.w, visible));
        stain.z.assign(weather.z.mul(.6).mul(band).mul(smoothstep(0, .5, t)).mul(visible));
        stain.w.assign(smoothstep(.05, .5, bare).mul(.8));
        result.z.assign(max(result.z, stain.w));
        if (pixel) {
          // Only the layer above the film can hide a deep track.
          cut.assign(select(path, float(0), white ? bare : bare.sub(clamp((far ? result.x : drawn).sub(.03).div(.1), 0, 1).mul(.5))));
          if (far) {
            snowDirt(maps.atlas, weather, t, xz, px, py, reliefScale, where, null, null, bank, visible, result, stain, lump, true);
            return;
          }
          // On a junction the outline's own fade is the distance: spray ends with it, before the triangles do.
          const beyond = select(framed, a.sub(section.w), frame.w.oneMinus().mul(1.3));
          const edge = framed.and(beyond.greaterThanEqual(0)).and(beyond.lessThan(1.3));
          const mouth = framed.not().and(frame.w.greaterThan(0)).and(frame.w.lessThan(1));
          // The passage through a bank is walked on as much as the sidewalk.
          If(framed.and(path.or(seam).not()), () => { where.assign(max(where, fallback.x.mul(.8))); });
          snowDirt(maps.atlas, weather, t, xz, px, py, reliefScale, where, path.or(seam).not().and(edge.or(mouth)), beyond, bank, visible, result, stain, lump, false);
          If(seam, () => { result.x.assign(drawn); }).ElseIf(bank.y.greaterThan(0), () => {
            const near = smoothstep(...p.fade, distance(cameraPosition.xz, xz)).oneMinus().toVar();
            If(near.greaterThan(0), () => {
              // Lay the picture up the steep face: projected from above it would run down in streaks.
              const det = px.x.mul(py.y).sub(px.y.mul(py.x));
              const out = vec2(dx.x.mul(py.y).sub(dy.x.mul(px.y)), px.x.mul(dy.x).sub(py.x.mul(dx.x)))
                .mul(sign(det)).mul(select(frame.x.lessThan(0), float(-1), float(1)));
              const up = out.div(max(length(out), .0000001)).toVar(), at = xz.add(up.mul(bank.w)).toVar();
              const face = select(bank.w.lessThan(p.climb), float(1), float(0));
              const gx = px.add(up.mul(dot(px, up)).mul(face)).div(p.tile).toVar(), gy = py.add(up.mul(dot(py, up)).mul(face)).div(p.tile).toVar();
              const tap = (x: number, z: number) => maps.atlas.sample(at.add(vec2(x, z)).div(p.tile))
                .depth(int(DETAIL_LAYER)).grad(gx, gy).b.mul(2).sub(1);
              const centre = tap(0, 0).toVar(), strength = bank.y.mul(near).toVar();
              slope.assign(vec2(tap(p.step, 0), tap(0, p.step)).sub(centre).mul(p.relief / p.step).mul(strength));
              result.w.mulAssign(centre.mul(select(centre.lessThan(0), float(.25), float(.05))).mul(strength).add(1));
            });
          });
        }
      }
    });
    if (compact) {
      fallback.assign(result.yzw);
      fallbackMelt.assign(vec3(stain.zw, opening));
    }
    return pixel ? SnowPixel(result, stain, lump, opening.oneMinus(), cut, slope) : result;
  })();
}

export function snowWear(pixel: AnyNode, amount: AnyNode, traffic: AnyNode, meltRoughness = .08) {
  const wear = pixel.get("track"), stain = pixel.get("stain");
  const slush = wear.y, wet = wear.z;
  const whenActive = (base: AnyNode, changed: AnyNode) => Fn(() => {
    const result = base.toVar();
    If(amount.greaterThan(0), () => { result.assign(changed); });
    return result;
  })();
  const tracks = smoothstep(.58, .9, traffic.mul(amount)).mul(wet).mul(clamp(float(1.5).sub(wear.w), 0, 1));
  return {
    cover: pixel.get("cover"),
    tint(snow: AnyNode) {
      const old = snow.mul(mix(vec3(1), vec3(.74, .75, .77), stain.z));
      const churned = mix(old, old.mul(vec3(...c.slushTint)), slush);
      const dirtColor = vec3(.24, .185, .14).mul(pixel.get("lump").mul(.5).add(.75));
      const dirty = mix(churned, dirtColor, stain.x.mul(.85)).mul(stain.y.mul(.35).oneMinus());
      return whenActive(snow, mix(dirty, vec3(...c.wetColor), wet).mul(mix(vec3(1), vec3(...c.trackDirt), tracks)).mul(wear.w));
    },
    roughness(r: AnyNode) {
      const packed = mix(mix(r, c.slushRoughness, slush), .75, stain.x);
      return whenActive(r, mix(mix(packed, c.wetRoughness, wet), meltRoughness, stain.w));
    },
    /** Pressed snow shines, but mirrors nothing (screenReflections.ts). Meltwater does. */
    mirror: select(amount.greaterThan(0).and(wet.greaterThan(.001)), smoothstep(0, .4, stain.w), float(1)),
    glow: whenActive(float(1), slush.oneMinus().mul(wet.oneMinus()).mul(stain.x.oneMinus())),
  };
}

/** Called in the unlit editor branch only. The frame comes entirely from varyings. */
export function snowTrafficColor(records: AnyNode, frame: AnyNode, packed: AnyNode) {
  const grey = vec3(.18);
  if (!frame || !packed) return grey;
  const code = int(packed).mod(int(128));
  const index = max(code.div(int(2)).sub(int(1)), int(0)).mul(int(2));
  const section = records.element(index).toVar();
  const walks = records.element(index.add(int(1))).toVar();
  const across = frame.x, distance = abs(across);
  const walk = select(across.lessThan(0), walks.xy, walks.zw);
  const sidewalk = distance.greaterThanEqual(walk.x).and(distance.lessThanEqual(walk.y));
  const lane = clamp(floor(across.add(section.w).div(max(section.y, .001))), 0, max(0, section.x.sub(1)));
  const pair = wheelLinesNode(section, lane);
  const wheels = min(abs(across.sub(pair.x)), abs(across.sub(pair.y))).lessThanEqual(.15)
    .and(distance.lessThanEqual(section.w));
  const road = select(wheels, vec3(1, .015, .01), vec3(.01, .045, .28));
  const paved = select(sidewalk, vec3(.02, .85, .12), road);
  const color = select(section.x.lessThan(0), vec3(1, .8, .01),
    select(code.mod(int(2)).equal(int(0)), vec3(.58, .04, .92), paved)).toVar();
  const tick = abs(fract(frame.y.div(5).add(.5)).sub(.5)).lessThan(.012);
  const marked = select(tick, mix(color, vec3(1), .65), color);
  return select(code.greaterThan(int(0)).and(frame.z.greaterThan(0)), marked.mul(frame.z), grey);
}

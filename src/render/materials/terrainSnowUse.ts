import { SNOW_TRAFFIC as c } from "../../engine/environment/snowTraffic.ts";
import { SNOW_WALK as w } from "../../engine/environment/snowWalk.ts";
import { RIM, SIDE_SCALE, STRIP_WIDTH, STRIP_LENGTH, TILE_METRES, TRACK_SIZE } from "../../engine/environment/snowTrackMap.ts";
import * as TSLTyped from "three/tsl";
import { WHEEL_OFFSET } from "../../engine/terrain/snowUse.ts";

// Mirror terrain.ts's untyped TSL arithmetic and dynamic uniform indexing.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyNode = any;
const { Fn, If, dFdx, dFdy, dot, cameraPosition, distance, uint, smoothstep, vec4, abs, clamp, cos, float, floor, fract, int, max, min, mix, select, sin, vec2, vec3 } =
  TSLTyped as unknown as Record<string, AnyNode>;

/** TSL twin of wheelLines. Section = lanes (-1 for paths), width, centre gap, half. */
export function wheelLinesNode(section: AnyNode, lane: AnyNode) {
  const split = section.z.greaterThan(0);
  const middle = select(split, float(0), lane.add(.5).mul(section.y).sub(section.w));
  const offset = select(split, section.w.add(section.z.mul(.5)).mul(.5), float(WHEEL_OFFSET));
  return vec2(middle.sub(offset), middle.add(offset));
}

/** Two lane strips, junction tiles, tyre detail and boot prints. */
export const TILE_CAPACITY = 6, DETAIL_LAYER = 2 + TILE_CAPACITY, WALK_LAYER = DETAIL_LAYER + 1;
const SEAM_SLOPE = 1.5;
/** Share of the loose snow pressed at a seam's vertices from which it counts as fully driven. */
const SEAM_PRESSED = .4;

export interface SnowBindings {
  readonly atlas: AnyNode;
  readonly rects: AnyNode;
  readonly active: AnyNode;
}

function vertexOnly(builder: AnyNode) {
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

function freshCover(t: AnyNode, fresh: AnyNode) {
  const start = t.mul(c.freshShift);
  return smoothstep(start, start.add(c.freshBand), fresh);
}

function colourCover(t: AnyNode, fresh: AnyNode, grain: AnyNode) {
  return freshCover(t, clamp(fresh.add(grain.sub(.5).mul(1.2).mul(fresh).mul(fresh.oneMinus())), 0, 1));
}

function walkWear(atlas: AnyNode, frame: AnyNode, path: AnyNode, section: AnyNode, walk: AnyNode,
  depth: AnyNode, t: AnyNode, freshSnow: AnyNode, result: AnyNode, drawn: AnyNode, seam: AnyNode, xz: AnyNode, dx: AnyNode, dy: AnyNode, px: AnyNode, py: AnyNode) {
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
    .mul(smoothstep(0, w.border, border)).toVar();
  // Match wornSnowTracks: snowfall can bury a standalone path, but not a sidewalk.
  const fresh = select(path, freshSnow, float(0)).toVar();
  const cover = freshCover(t, fresh).toVar();
  const visible = cover.oneMinus().toVar();
  const pressed = inside.mul(mix(...w.pressure, smoothstep(0, w.full, t))).mul(cover.mul(c.buried).oneMinus());
  result.x.assign(max(c.packed, depth.sub(depth.sub(c.packed).mul(pressed))));
  const slush = mix(...w.slush, t).mul(select(path, float(w.pathSlush), float(1)));
  result.y.assign(inside.mul(slush));
  if (drawn === undefined) { result.y.mulAssign(visible); return; }
  const near = smoothstep(...c.fineFade, distance(cameraPosition.xz, xz)).oneMinus().toVar();
  If(seam, () => {
    // No metres to lay prints along: crumbs by world position fill the gap between two sidewalks.
    const trodden = clamp(depth.sub(drawn).div(depth.sub(c.packed).max(.001)), 0, 1).toVar();
    const crumbs = atlas.sample(xz.div(c.crumbSize)).depth(int(DETAIL_LAYER)).grad(px.div(c.crumbSize), py.div(c.crumbSize)).g
      .mul(2).sub(1).mul(near).mul(smoothstep(0, .4, trodden)).toVar();
    visible.assign(colourCover(t, fresh, crumbs.mul(.5).add(.5)).oneMinus());
    result.x.assign(drawn.add(crumbs.mul(w.denseHeight * .4).mul(visible)));
    result.y.assign(trodden.mul(slush));
    result.w.assign(crumbs.mul(w.light).add(1));
  }).ElseIf(near.greaterThan(0).and(border.greaterThan(0)), () => {
    const size = vec2(...w.size), scale = size.mul(w.stretch);
    const slope = room.mul(cos(slow).mul(w.slow * w.waves[0]).add(cos(fast).mul(w.fast * w.waves[1]))).toVar();
    const sign = select(path.or(left.not()), float(1), float(-1));
    const grad = (d: AnyNode) => vec2(d.x.mul(sign).sub(d.y.mul(slope)), d.y).div(scale).toVar();
    const uv = vec2(offset, at).div(scale).add(vec2(.5, 0)).toVar();
    const rb = relief(atlas, int(WALK_LAYER), uv, grad(dx), grad(dy)).rb.mul(2).sub(1).toVar();
    visible.assign(colourCover(t, fresh, rb.y.mul(.5).add(.5)).oneMinus());
    const mirror = select(path.or(left), float(1), float(-1));
    const singleUV = vec2(u.mul(mirror), at).div(size).add(vec2(.5, 0)).toVar();
    const singleScale = vec2(sign.mul(mirror), 1).div(size);
    const g = relief(atlas, int(WALK_LAYER), singleUV, dx.mul(singleScale), dy.mul(singleScale)).g.mul(2).sub(1).toVar();
    const dense = inside.mul(smoothstep(...w.dense, t)).toVar();
    const single = inside.oneMinus().mul(smoothstep(...w.single, t)).mul(smoothstep(0, w.singleBorder, border)).toVar();
    const height = dense.mul(rb.x).mul(w.denseHeight).add(single.mul(g).mul(w.singleHeight));
    result.x.assign(max(c.packed - w.reliefFloor, result.x.add(near.mul(height).mul(visible))));
    const shade = dense.mul(rb.y.mul(w.light).add(min(0, rb.x).mul(w.denseShade))).add(single.mul(min(0, g)).mul(w.singleShade));
    result.w.assign(near.mul(shade).add(1));
    If(path, () => { result.y.addAssign(smoothstep(w.earth[0], w.earth[1], rb.x.negate()).mul(w.earth[2]).mul(dense)); });
  });
  result.y.mulAssign(visible);
  result.w.assign(mix(1, result.w, visible));
}

/** Twin of sampleSnowTracks and wornSnowTracks. The packed result is
 * height for the gradient, slush, wet, brightness. Only pixels see relief. */
export function trackWearNode(maps: SnowBindings, records: AnyNode, amount: AnyNode, freshSnow: AnyNode, depth: AnyNode,
  frame: AnyNode, packed: AnyNode, xz: AnyNode, fallback: AnyNode, drawn?: AnyNode) {
  const pixel = drawn !== undefined;
  return Fn((builder: AnyNode) => {
    const compact = vertexOnly(builder);
    if (pixel && compact) return vec4(drawn, fallback);
    const result = vec4(depth, 0, 0, 1).toVar();
    // Derivatives must precede all non-uniform control flow. Differentiate
    // metres, then transform the gradients by the chosen lane's signed scale.
    const dx = pixel ? dFdx(frame.xy).toVar() : null, dy = pixel ? dFdy(frame.xy).toVar() : null;
    const px = pixel ? dFdx(xz).toVar() : null, py = pixel ? dFdy(xz).toVar() : null;
    const code = int(packed).mod(int(128)), slot = int(packed).div(int(128));
    If(maps.active.greaterThan(0).and(amount.greaterThan(0)).and(code.greaterThan(int(0)))
      .and(frame.z.greaterThan(0)).and(depth.greaterThan(c.packed)), () => {
      const id = code.div(int(2)), index = id.sub(int(1)).mul(int(2));
      const section = records.element(index).toVar(), framed = code.mod(int(2)).equal(int(1));
      const a = abs(frame.x), gap = section.z.mul(.5);
      const edge = select(section.w.lessThan(c.narrowHalf), min(c.edge, section.w.mul(c.narrowShare)), float(c.edge));
      const stripInside = smoothstep(section.w.sub(edge), section.w, a).oneMinus()
        .mul(select(gap.greaterThan(0), smoothstep(gap, gap.add(c.centreEdge), a), float(1)));
      const lane = select(framed, stripInside, float(0)).toVar();
      const inside = lane.add(max(0, frame.w).mul(lane.oneMinus())).toVar();
      // Where two road frames meet inside one triangle, across means nothing between
      // its vertices. How far the vertices themselves are pressed says what is driven.
      const seam = pixel ? dx.x.mul(dx.x).add(dy.x.mul(dy.x)).greaterThan(dot(px, px).add(dot(py, py)).mul(SEAM_SLOPE ** 2)).toVar() : null;
      if (pixel) If(seam, () => {
        inside.assign(smoothstep(0, SEAM_PRESSED, depth.sub(drawn).div(depth.sub(c.packed).max(.001))));
      });
      const walks = records.element(index.add(int(1)));
      const walk = select(frame.x.lessThan(0), walks.xy, walks.zw);
      const path = section.x.lessThan(0);
      const onWalk = walk.x.greaterThan(0).and(a.greaterThanEqual(walk.x)).and(a.lessThanEqual(walk.y));
      // Between two frames only the vertices know: sidewalks meet where their band runs straight.
      const sidewalk = framed.and(pixel ? select(seam, frame.w.lessThan(-.5), onWalk) : onWalk);
      const onRoad = framed.not().or(a.greaterThanEqual(gap).and(walk.x.lessThan(0).or(a.lessThan(walk.x))));
      const valid = pixel ? seam.or(onRoad) : onRoad;
      If(path.or(sidewalk), () => {
        walkWear(maps.atlas, frame, path, section, walk, depth, min(1, frame.z.mul(amount)).toVar(), freshSnow, result, drawn, seam, xz, dx, dy, px, py);
      }).ElseIf(section.x.greaterThan(0).and(inside.greaterThan(0)).and(valid), () => {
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
          value.assign(mix(neutral, pixel ? tap.grad(dx.mul(scale), dy.mul(scale)) : tap.level(0), fade));
        });
        If(weight.greaterThan(0), () => {
          const uv = delta.div(TILE_METRES).add(.5).toVar();
          const seen = pixel ? relief(maps.atlas, int(rect.z), uv, px.div(TILE_METRES), py.div(TILE_METRES))
            : maps.atlas.sample(uv).depth(int(rect.z)).level(0);
          value.assign(mix(value, seen, weight));
        });
        const t = min(1, frame.z.mul(amount)).toVar();
        const raw = value.r.mul(1 + RIM).sub(RIM);
        const rut = raw.mul(mix(...c.rutStrength, min(1, t.div(c.fullRut))));
        // Vertices carry the wheel lines alone, as wornSnowTracks does for the wheels.
        const light = pixel ? value.g.mul(mix(...c.lightStrength, t)) : float(0);
        const flat = smoothstep(c.blanket[0], c.blanket[1], t).mul(c.blanket[2]);
        const between = pixel ? flat.mul(value.b.mul(2).sub(1).mul(c.blanketVariation).add(1)) : flat;
        const pressed = inside.mul(mix(between, 1, max(rut, light)));
        const excess = depth.sub(c.packed);
        const ridge = min(c.ridgeMax, max(0, rut.add(light).negate()).mul(excess)).mul(inside);
        result.x.assign(max(c.packed, depth.sub(excess.mul(pressed)).add(ridge)));
        if (pixel || compact) {
          // Tyre lines run along the wheel line at its own metres across; which way it runs hardly matters to
          // streaks this long, so world metres serve along it. Crumbs of trampled snow lie between the lines.
          const fine = float(0).toVar();
          if (pixel) {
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
          const wet = inside.mul(smoothstep(...c.wetGroove, raw.sub(fine.mul(c.tyreDry)))).mul(smoothstep(...c.wetTraffic, t.add(value.b.sub(.5).mul(c.wetGrain))));
          const slush = inside.sub(wet).mul(smoothstep(...c.slushTraffic, t))
            .mul(mix(between.mul(c.slushBetween), 1, smoothstep(...c.slushGroove, max(raw, value.g))));
          result.yzw.assign(vec3(slush, wet, value.b.mul(c.wetNoise).add(c.wetLight).add(fine.mul(c.fineLight))));
          if (pixel) {
            result.x.addAssign(fine.mul(c.fineHeight));
            If(seam.and(weight.lessThan(1)), () => {
              result.x.assign(mix(drawn, result.x, weight));
              result.yz.mulAssign(weight);
            });
          }
        }
      });
    });
    if (compact) fallback.assign(result.yzw);
    return result;
  })();
}

export function snowWear(wear: AnyNode, amount: AnyNode, traffic: AnyNode) {
  const slush = wear.y, wet = wear.z;
  const whenActive = (base: AnyNode, changed: AnyNode) => Fn(() => {
    const result = base.toVar();
    If(amount.greaterThan(0), () => { result.assign(changed); });
    return result;
  })();
  const dirt = smoothstep(.58, .9, traffic.mul(amount)).mul(wet).mul(clamp(float(1.5).sub(wear.w), 0, 1));
  return {
    tint: (snow: AnyNode) => whenActive(snow, mix(mix(snow, snow.mul(vec3(...c.slushTint)), slush),
      vec3(...c.wetColor), wet).mul(mix(vec3(1), vec3(...c.trackDirt), dirt)).mul(wear.w)),
    roughness: (r: AnyNode) => whenActive(r, mix(mix(r, c.slushRoughness, slush), c.wetRoughness, wet)),
    glow: whenActive(float(1), slush.oneMinus().mul(wet.oneMinus())),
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

// The broken look of a track's edge (terrainTracks.ts): a tyre tears soft ground, so its rut has a wandering edge and
// lumps along the walls and the pushed-up rim. The lit pass only: the drawn heights and the physics keep the field's
// smooth shape. After github.com/dxu/wobble-fx (snow/docs/snow/tracks.mjs, MIT).
import * as TSLTyped from "three/tsl";
import { hash12Node, valueNoiseNode } from "./waterRipples.ts";

type Node = any;
const TSL = TSLTyped as unknown as Record<string, any>;

/** How far the edge wanders (m), over which lengths (m). */
const WANDER = [[0.075, 0.42], [0.035, 0.13]] as const;
/** The lumps: size and height (m). */
const LUMPS = [[0.12, 0.013], [0.047, 0.0045]] as const;
/** A lump fades out while it is this many pixels wide. */
const LUMP_PIXELS = [2, 5] as const;
/** The wall slope and the rim height (m) that are fully broken up. */
const WALL = [0.08, 0.45] as const;
const RIM = 0.018;
/** How dark the gaps between lumps are. */
const GAPS = 0.42;
/** Light passes through snow: what is left of that shade there. */
const SNOW_GAPS = 0.5;
/** Snow breaks into higher lumps than wet ground. */
const SNOW_HEIGHT = 1.7;

/** vec3(value 0..1, slope along x, along y) of value noise. */
const noiseWithSlope = (p: Node): Node => {
  const { floor, fract, mix, vec2, vec3 } = TSL;
  const i = floor(p).toVar(), f = fract(p).toVar();
  const u = f.mul(f).mul(f.mul(-2).add(3)).toVar();
  const du = f.mul(vec2(1).sub(f)).mul(6);
  const a = hash12Node(i).toVar(), b = hash12Node(i.add(vec2(1, 0))).toVar(), c = hash12Node(i.add(vec2(0, 1))).toVar(), d = hash12Node(i.add(vec2(1, 1))).toVar();
  const twist = a.sub(b).sub(c).add(d).toVar();
  return vec3(mix(mix(a, b, u.x), mix(c, d, u.x), u.y), vec2(b.sub(a), c.sub(a)).add(twist.mul(u.yx)).mul(du));
};

/** Where the lit pass reads the track for world X/Z: the edge wanders. */
export function trackWander(world: Node): Node {
  const { vec2 } = TSL;
  return WANDER.reduce((at: Node, [metres, length], i) => {
    const p = world.div(length).add(i * 37.7);
    return at.add(vec2(valueNoiseNode(p), valueNoiseNode(p.add(71.3))).sub(0.5).mul(2 * metres));
  }, world);
}

/** How broken the ground is (0..1): the walls (`slope` the track's height slope) and the rim. */
export const trackBroken = (slope: Node, rim: Node): Node =>
  TSL.max(TSL.smoothstep(WALL[0], WALL[1], TSL.length(slope)), TSL.smoothstep(0, RIM, rim));

/** vec3(height slope along world X, along Z, shade) of the lumps; `pixel` the pixel's length on the ground (m), `snow` its share. */
export function trackLumps(world: Node, broken: Node, pixel: Node, snow: Node): Node {
  const { float, mix, smoothstep, vec2, vec3 } = TSL;
  const gaps = mix(1, SNOW_GAPS, snow);
  const rise = mix(1, SNOW_HEIGHT, snow);
  let slope: Node = vec2(0), shade: Node = float(1);
  LUMPS.forEach(([size, height], i) => {
    const n = noiseWithSlope(world.div(size).add(i * 19.1)).toVar();
    const keep = smoothstep(LUMP_PIXELS[0], LUMP_PIXELS[1], float(size).div(pixel)).mul(broken).toVar();
    slope = slope.add(n.yz.mul(rise.mul(height / size)).mul(keep));
    shade = shade.mul(float(1).sub(smoothstep(0.55, 0.1, n.x).mul(gaps.mul(GAPS / (i + 1))).mul(keep)));
  });
  return vec3(slope, shade);
}

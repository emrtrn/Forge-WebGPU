// The lugs an off-road tyre presses into its track (terrainTracks.ts). The CPU keeps, per 12.5 cm cell, how the last
// tyre stood there (engine/terrain/terrainTread.ts); here each pixel works out the pattern from its four nearest
// cells, each on its own line, and blends them. The lit pass only, and only on marked ground.
import * as TSLTyped from "three/tsl";
import { TREAD_HALF_WIDTH_RANGE, TREAD_PITCH } from "../../engine/terrain/terrainTread.ts";
import { valueNoiseNode } from "./waterRipples.ts";

type Node = any;
const TSL = TSLTyped as unknown as Record<string, any>;

/** Rows of lugs on each half of the tyre: from and to across it (0 middle, 1 edge), how far a row lags the other half and leans (pitches). */
const ROWS = [
  { across: [0.05, 0.43], lag: 0.5, lean: 0.55 },
  { across: [0.52, 0.98], lag: 0, lean: -0.45 },
] as const;
/** A lug's share of the pitch; the rest is the gap that leaves a ridge. */
const LUG = 0.6;
/** How deep a lug presses (m), at most this share of the track's depth; snow takes a deeper print. */
const PRESS = 0.013;
const SNOW_PRESS = 1.7;
const PRESS_SHARE = 0.3;
/** Width (m) of a lug's crumbled edge. */
const EDGE = 0.034;
/** How dark a pressed lug is on soil, and what is left of that in snow, which light passes through. */
const SHADE = 0.4;
const SNOW_SHADE = 0.55;
/** The tread fades out while a lug's gap (m) is this many pixels wide. */
const GAP = 0.045;
const GAP_PIXELS = [1.5, 4] as const;
/** The print is uneven: its least share, and over which length (m). */
const FAINTEST = 0.55;
const UNEVEN = 0.38;

/** vec2(1 inside `from`..`to`, its slope) with an edge `soft` wide. */
const band = (x: Node, from: number, to: number, soft: Node): Node => {
  const { clamp, min, select, vec2 } = TSL;
  const t = clamp(min(x.sub(from), x.negate().add(to)).div(soft).add(0.5), 0, 1).toVar();
  return vec2(t.mul(t).mul(t.mul(-2).add(3)), t.mul(t.oneMinus()).mul(6).div(soft).mul(select(x.lessThan((from + to) / 2), 1, -1)));
};

/** vec3(pressed 0..1, its slope across the tyre and along it, per metre) at `u` across (-1..1) and `phase` along. */
const lugs = (u: Node, phase: Node, half: Node): Node => {
  const { abs, float, fract, select, vec3 } = TSL;
  const side = select(u.lessThan(0), -1, 1).toVar(), a = abs(u).toVar(), pitch = half.mul(TREAD_PITCH).toVar();
  let sum: Node = vec3(0);
  for (const { across, lag, lean } of ROWS) {
    const q = fract(phase.add(side.mul(0.25)).add(lag).add(a.mul(lean)));
    const row = band(a, across[0], across[1], float(EDGE).div(half)).toVar(), lug = band(q, (1 - LUG) / 2, (1 + LUG) / 2, float(EDGE).div(pitch)).toVar();
    sum = sum.add(vec3(row.x.mul(lug.x), row.y.mul(lug.x).add(row.x.mul(lug.y).mul(lean)).mul(side).div(half), row.x.mul(lug.y).div(pitch)));
  }
  return sum;
};

/**
 * vec3(height slope along world X, along Z, shade) of the tread. `cell(ivec2)` reads a tread texel by its world cell,
 * `depth` the track's (m), `pixel` the pixel's length on the ground (m), `broken` the walls' and rim's share, `snow`
 * the snow's.
 */
export function trackTread(world: Node, cellSize: Node, cell: (at: Node) => Node, depth: Node, pixel: Node, broken: Node, snow: Node): Node {
  const { If, clamp, cos, dot, float, floor, fract, min, mix, sin, smoothstep, vec2, vec3 } = TSL;
  const result = vec3(0, 0, 1).toVar();
  const keep = smoothstep(GAP_PIXELS[0], GAP_PIXELS[1], float(GAP).div(pixel)).mul(broken.mul(0.75).oneMinus()).toVar();
  If(keep.greaterThan(0).and(depth.greaterThan(0)), () => {
    const grid = world.div(cellSize).sub(0.5).toVar(), low = floor(grid).toVar(), f = fract(grid).toVar();
    const sum = vec3(0).toVar(), weight = float(0).toVar();
    for (const [x, z] of [[0, 0], [1, 0], [0, 1], [1, 1]] as const) {
      const at = low.add(vec2(x, z)).toVar();
      const texel = cell(at).mul(255).toVar();
      If(texel.w.greaterThan(0.5), () => {
        const share = (x ? f.x : f.x.oneMinus()).mul(z ? f.y : f.y.oneMinus()).toVar();
        const turn = texel.x.mul(Math.PI / 128).toVar(), s = sin(turn).toVar(), c = cos(turn).toVar();
        const half = texel.w.mul(TREAD_HALF_WIDTH_RANGE / 255).toVar();
        const away = world.sub(at.add(0.5).mul(cellSize)).toVar();
        const u = texel.z.sub(128).div(127).add(dot(away, vec2(c, s.negate())).div(half));
        const phase = texel.y.add(0.5).div(256).add(dot(away, vec2(s, c)).div(half.mul(TREAD_PITCH)));
        const lug = lugs(u.toVar(), phase, half).toVar();
        // Across the tyre is (cos, -sin) on world X/Z, along it (sin, cos).
        sum.addAssign(vec3(lug.x, lug.y.mul(c).add(lug.z.mul(s)), lug.z.mul(c).sub(lug.y.mul(s))).mul(share));
        weight.addAssign(share);
      });
    }
    If(weight.greaterThan(0), () => {
      // A cell without tread says nothing about its neighbour's: only a pixel nearly all its own fades.
      const strength = keep.mul(smoothstep(0, 0.3, weight)).mul(mix(FAINTEST, 1, smoothstep(0.25, 0.6, valueNoiseNode(world.div(UNEVEN))))).toVar();
      const press = min(depth.mul(PRESS_SHARE), PRESS).toVar();
      sum.divAssign(weight);
      result.assign(vec3(sum.yz.mul(press.mul(strength).mul(mix(1, SNOW_PRESS, snow)).negate()),
        sum.x.mul(strength).mul(clamp(press.div(PRESS), 0, 1)).mul(mix(SHADE, SHADE * SNOW_SHADE, snow)).oneMinus()));
    });
  });
  return result;
}

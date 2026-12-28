// The snow's fine surface: LT_Snow's normal map (tools/terrain-surfaces/snowGrain.ts) read from above at two repeats,
// the wide one for clods and the near one for grains. Snow holds only on gentle slopes, so one projection is enough.
// After github.com/dxu/wobble-fx (snow/docs/snow/ground.mjs, MIT).
import { uniform as uniformNode } from "three/tsl";
import { Vector2 } from "three/webgpu";
import * as TSLTyped from "three/tsl";
import { snowLookSetting, type SnowLookSettings } from "../../engine/environment/snowLook.ts";
import { valueNoiseNode } from "./waterRipples.ts";

type Node = any;
const TSL = TSLTyped as unknown as Record<string, any>;

/** Metres per repeat of the two reads, and how strongly each tilts the surface. */
const WIDE = { metres: 1.3, strength: 0.5 };
const NEAR = { metres: 0.42, strength: 0.42 };
/** The near read is turned (radians), so the repeats never line up. */
const TURN = 0.64;
/** Texels across the map, for how small a grain is on screen. */
const TEXELS = 1024;
/** Real snow stays grainy from further off: the grain counts more as it shrinks, up to this. */
const KEEP = 2.6;
/** Grain is strong in some places and almost gone in others: metres, least, extra. */
const PATCH = { metres: 1.1, least: 0.55, extra: 0.6 };
/** The most a steep grain's side darkens: it stands in a gap between others. */
const PIT = 0.3;

/** The snow normal map (RGB, 0..1) at `uv` with its gradients. */
export type SampleSnowNormal = (uv: Node, dx: Node, dy: Node) => Node;

export function createSnowGrain(sampleNormal: SampleSnowNormal) {
  /** x strength, y the reciprocal size. */
  const look = uniformNode(new Vector2(1, 1));
  const c = Math.cos(TURN), s = Math.sin(TURN);
  return {
    /** vec3(height slope along world X, along Z, shade); (0, 0, 1) where `active` is false. */
    node(xz: Node, active: Node): Node {
      const { Fn, If, clamp, dFdx, dFdy, dot, float, length, max, smoothstep, sqrt, vec2, vec3 } = TSL;
      const turn = (p: Node): Node => vec2(p.x.mul(c).add(p.y.mul(s)), p.y.mul(c).sub(p.x.mul(s)));
      const back = (p: Node): Node => vec2(p.x.mul(c).sub(p.y.mul(s)), p.x.mul(s).add(p.y.mul(c)));
      const slopeOf = (rgb: Node): Node => {
        const n = rgb.mul(2).sub(1);
        return n.xy.negate().div(max(n.z, 0.2));
      };
      return Fn(() => {
        const out = vec3(0, 0, 1).toVar("forgeSnowGrain");
        // Taken before the branches: a derivative inside one is undefined at its edge.
        const p = xz.mul(look.y).toVar();
        const dx = dFdx(p).toVar(), dy = dFdy(p).toVar();
        const pixel = max(length(dx), length(dy)).toVar();
        // Past a quarter repeat per pixel the wide read is flat.
        If(active.and(look.x.greaterThan(0)).and(pixel.lessThan(WIDE.metres * 0.25)), () => {
          const wide = slopeOf(sampleNormal(p.div(WIDE.metres), dx.div(WIDE.metres), dy.div(WIDE.metres)));
          const near = back(slopeOf(sampleNormal(turn(p).div(NEAR.metres), turn(dx).div(NEAR.metres), turn(dy).div(NEAR.metres)))).toVar();
          const keep = clamp(sqrt(pixel.mul(TEXELS / NEAR.metres)), 1, KEEP);
          const patchy = smoothstep(0.2, 0.8, valueNoiseNode(p.div(PATCH.metres))).mul(PATCH.extra).add(PATCH.least);
          const strength = patchy.mul(look.x).toVar();
          const slope = wide.mul(WIDE.strength).add(near.mul(keep.mul(NEAR.strength))).mul(strength);
          const steep = dot(near, near).mul(8).toVar();
          out.assign(vec3(slope, float(1).sub(steep.div(steep.add(1)).mul(PIT).mul(clamp(strength, 0, 1)))));
        });
        return out;
      })();
    },
    update(settings: Partial<SnowLookSettings> | null | undefined): void {
      (look.value as Vector2).set(snowLookSetting(settings, "snowGrain"), 1 / snowLookSetting(settings, "snowGrainSize"));
    },
  };
}

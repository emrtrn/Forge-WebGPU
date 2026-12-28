// Glints on snow: ice crystals scattered over the surface, each with one face that flashes when it mirrors a light into
// the lens. Nothing is stored: a crystal's place, tilt and luck come from the number of its square. The squares grow
// with the pixels they cover, in steps of two that fade into each other, so a glint is a dot of the same size on screen
// near and far and stays whole in every jittered frame of the temporal antialiasing. The light decides the rest
// (snowLighting.ts): in a shadow and under a dull sky nothing flashes.
// After github.com/dxu/wobble-fx (snow/docs/snow/sparkle.mjs, MIT), which draws points. The hash is PCG3D (Jarzynski, Olano; MIT).
import * as TSLTyped from "three/tsl";
import { Vector2 } from "three/webgpu";
import { snowLookSetting, type SnowLookSettings } from "../../engine/environment/snowLook.ts";

type Node = any;
const TSL = TSLTyped as unknown as Record<string, any>;

/** A square's edge in pixels, and the least in metres. */
const SQUARE_PIXELS = 6;
const SQUARE_MIN = 0.006;
/** A glint's radius: pixels, and the least in metres (a crystal right at the lens). */
const DOT_PIXELS = 1.15;
const DOT_MIN = 0.0008;
/** Crystals lie roughly flat: the upward pull on a random tilt. */
const FLAT = 1.35;
/** Glints fade out between these distances (m). */
const FAR = [45, 90] as const;

/** Three random numbers (0..1) for a square of a level. */
const pcg3d = (x: Node, y: Node, z: Node): Node => {
  const { Fn, uint, uvec3, vec3 } = TSL;
  return Fn(() => {
    const v = uvec3(x, y, z).mul(uint(1664525)).add(uint(1013904223)).toVar();
    const stir = (): void => {
      v.x.addAssign(v.y.mul(v.z));
      v.y.addAssign(v.z.mul(v.x));
      v.z.addAssign(v.x.mul(v.y));
    };
    stir();
    v.assign(v.bitXor(v.shiftRight(uvec3(16))));
    stir();
    return vec3(v).div(4294967296);
  })();
};

export function createSnowSparkle() {
  /** x strength, y share of the squares that hold a crystal. */
  const look = TSL.uniform(new Vector2(1, 0.5));
  /** One of the two sizes a pixel sees: vec4(the face's normal in the view, its brightness). */
  const level = (xz: Node, share: Node, step: 0 | 1): Node => {
    const { Fn, If, abs, cameraViewMatrix, cos, dFdx, dFdy, exp2, float, floor, fract, int, ivec2, length, log2, max, min, normalize, positionView, select, sin, smoothstep, sqrt, vec2, vec3, vec4 } = TSL;
    return Fn(() => {
      const out = vec4(0, 1, 0, 0).toVar();
      // Taken before the branch: a derivative inside one is undefined at its edge.
      const dx = dFdx(xz).toVar(), dy = dFdy(xz).toVar();
      const far = length(positionView).toVar();
      If(share.greaterThan(0.01).and(look.x.greaterThan(0)).and(far.lessThan(FAR[1])), () => {
        const across = max(length(dx), length(dy)).toVar();
        const det = dx.x.mul(dy.y).sub(dx.y.mul(dy.x)).toVar();
        const area = max(abs(det), 1e-12).toVar();
        // Looking along the ground a pixel is long and thin: neither its length nor its width alone sets the square.
        const wanted = log2(max(max(across.mul(SQUARE_PIXELS / 2), sqrt(area).mul(SQUARE_PIXELS)), SQUARE_MIN)).toVar();
        const at = floor(wanted).add(step);
        const weight = step === 0 ? float(1).sub(fract(wanted)) : fract(wanted);
        const size = exp2(at).toVar();
        const cell = floor(xz.div(size)).toVar();
        const id = ivec2(cell);
        const place = pcg3d(id.x, id.y, int(at)).toVar();
        const face = pcg3d(id.x, id.y, int(at).add(977)).toVar();
        // Kept off the square's edge, so the dot is never cut.
        const away = xz.sub(cell.add(place.xy.mul(0.6).add(0.2)).mul(size)).toVar();
        // The offset in pixels, whatever the slant.
        const safe = select(det.lessThan(0), area.negate(), area);
        const pixels = length(vec2(dy.y.mul(away.x).sub(dy.x.mul(away.y)), dx.x.mul(away.y).sub(dx.y.mul(away.x))).div(safe));
        const radius = max(float(DOT_PIXELS), float(DOT_MIN).div(sqrt(area)));
        const inside = float(1).sub(smoothstep(0.35, 1, pixels.div(radius)));
        const up = face.y.mul(2).sub(1), around = face.x.mul(2 * Math.PI), side = sqrt(max(float(1).sub(up.mul(up)), 0));
        const tilt = vec3(cos(around).mul(side), up.add(FLAT), sin(around).mul(side));
        // A few blaze. Most barely show.
        const luck = face.z;
        const strength = luck.mul(0.1).add(0.03).add(luck.pow(6).mul(0.9)).add(luck.pow(18).mul(5));
        const present = select(place.z.lessThan(look.y), float(1), float(0));
        const fade = float(1).sub(smoothstep(FAR[0], FAR[1], far));
        out.assign(vec4(normalize(cameraViewMatrix.mul(vec4(tilt, 0)).xyz),
          inside.mul(strength).mul(present).mul(weight).mul(fade).mul(min(share, 1)).mul(look.x)));
      });
      return out;
    })();
  };
  return {
    /** `xz` in world metres; `share` how much of the surface is snow. */
    nodes: (xz: Node, share: Node): readonly [Node, Node] => [level(xz, share, 0), level(xz, share, 1)],
    update(settings: Partial<SnowLookSettings> | null | undefined): void {
      (look.value as Vector2).set(snowLookSetting(settings, "snowSparkle"), snowLookSetting(settings, "snowSparkleDensity"));
    },
  };
}

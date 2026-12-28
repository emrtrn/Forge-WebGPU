// Weather snow on a plant's wood and leaves (plantDrawing.ts, impostorMaterial.ts, herbShading.ts). Snow does not
// whiten a crown evenly: it lies in pads on what faces up and leaves the rest bare. The share of the surface that is
// white follows the plain rule (snow taken × how far up it faces); `clumps` gathers it, 0 spreads it evenly. The pads
// come from noise on the plant at rest, so wind carries them along. A leaf card seen from below shows its needles, not
// the snow on top of it. A pad thins at its edge and lies in the crown's shade; the light through the leaf stops under it.
import * as TSLTyped from "three/tsl";
import type { Node } from "three/webgpu";

type Any = any;
const TSL = TSLTyped as unknown as Record<string, Any>;
type Float = Node<"float">;
type Vec3 = Node<"vec3">;

/** Pads in metres, wider than they are tall, and the lumps that break their edge. */
const PAD = [0.62, 0.3] as const;
const LUMP = [0.1, 0.06] as const;
const HERB_SCALE = 3;
/** What a card seen from below still shows: snow at the edges and through the gaps. */
const BELOW = 0.08;
/** An impostor holds no card to look under: the share of its snow a crown seen level shows, and one seen from above. */
const IMPOSTOR_SEEN = [0.76, 1] as const;
/** A branch is narrower than a pad: its line of snow stays, only its ends break. */
const WOOD_FULL = 1.7;
/** Half the width of a pad's edge, in shares of the cover. */
const EDGE = 0.07;
/** A pad's colour where it is thin. */
const THIN = [0.74, 0.8, 0.88] as const;

const hash13 = (p: Any): Any => {
  const { dot, fract } = TSL;
  const a = fract(p.mul(0.1031));
  const q = a.add(dot(a, a.zyx.add(31.32)));
  return fract(q.x.add(q.y).mul(q.z));
};

const noise3 = (p: Any): Any => {
  const { floor, fract, mix, vec3 } = TSL;
  const i = floor(p).toVar(), f = fract(p).toVar();
  const u = f.mul(f).mul(f.mul(-2).add(3)).toVar();
  const at = (x: number, y: number, z: number): Any => hash13(i.add(vec3(x, y, z)));
  const row = (y: number, z: number): Any => mix(at(0, y, z), at(1, y, z), u.x);
  return mix(mix(row(0, 0), row(1, 0), u.y), mix(row(0, 1), row(1, 1), u.y), u.z);
};

/** The plant at rest around its origin (m, world directions), each instance reading its own part of the noise. */
export const snowPlace = (offset: Vec3, seed: Node<"uint">): Vec3 => offset.add(TSL.vec3(TSL.hash(seed.add(101)), TSL.hash(seed.add(211)), TSL.hash(seed.add(307))).mul(64));

export interface PlantSnowInput {
  /** The plant's snow × how far this place faces up, 0..1. */
  readonly amount: Float;
  /** `snowPlace`, a varying. */
  readonly place: Vec3;
  readonly clumps: Float;
  /** Crown light, 1 outside; absent: no crown. */
  readonly light?: Float | null;
  readonly kind?: "leaf" | "herb" | "wood";
  /** How much of the snow here the view shows (`cardSeen`, `impostorSeen`); absent: all. */
  readonly seen?: Float | null;
}

/** From the card's real face, not the crown normal it is lit with. In uniform control flow (a derivative). */
export function cardSeen(): Float {
  const { cameraViewMatrix, cross, dFdx, dFdy, dot, mix, normalize, positionView, positionViewDirection, select, smoothstep, vec4 } = TSL;
  const face = normalize(cross(dFdx(positionView), dFdy(positionView)));
  const up = dot(face, cameraViewMatrix.mul(vec4(0, 1, 0, 0)).xyz);
  const toward = select(dot(face, positionViewDirection).lessThan(0), up.negate(), up);
  return mix(BELOW, 1, smoothstep(-0.12, 0.3, toward)).toVar();
}

/** `up`: the y of the direction from the plant to the camera. */
export const impostorSeen = (up: Float): Float => TSL.mix(IMPOSTOR_SEEN[0], IMPOSTOR_SEEN[1], TSL.smoothstep(0, 0.7, up));

/** How much of the pixel is snow, and the pad's depth there (0 its edge or a hollow, 1 full). */
export function plantSnow({ amount, place, clumps, light, seen, kind }: PlantSnowInput): { cover: Float; depth: Float } {
  const { Fn, If, clamp, mix, smoothstep, vec2, vec3 } = TSL;
  const pads = Fn(() => {
    const even = clamp(amount, 0, 1).toVar();
    const out = vec2(even, 1).toVar();
    If(even.greaterThan(0).and(clumps.greaterThan(0)), () => {
      const p = (place as Any).mul(kind === "herb" ? HERB_SCALE : 1);
      const pad = noise3(p.div(vec3(PAD[0], PAD[1], PAD[0])));
      const lump = noise3(p.div(vec3(LUMP[0], LUMP[1], LUMP[0])));
      // Two noises pile up around one half: stretched, so a share of the cover is about that share of the surface.
      const level = clamp(pad.mul(0.76).add(lump.mul(0.24)).sub(0.5).mul(1.75).add(0.5), 0, 1);
      let reaching = kind === "wood" ? clamp(even.mul(WOOD_FULL), 0, 1) : light ? even.mul(mix(0.35, 1, light)) : even;
      if (seen) reaching = reaching.mul(seen);
      const over = reaching.mul(1 + 2 * EDGE).sub(EDGE).sub(level).toVar();
      out.assign(mix(out, vec2(smoothstep(-EDGE, EDGE, over), clamp(over.mul(3), 0, 1).mul(lump.mul(0.6).add(0.55)).min(1)), clumps));
    });
    return out;
  })().toVar();
  return { cover: pads.x, depth: pads.y };
}

/** `rgb` under that snow; the crown's `shade` darkens it as it does the leaves. */
export function underSnow(rgb: Vec3, snowColor: Vec3, { cover, depth }: { cover: Float; depth: Float }, clumps: Float, shade?: Float | null): Vec3 {
  const { mix, vec3 } = TSL;
  const pad = (snowColor as Any).mul(mix(vec3(...THIN), vec3(1, 1, 1), depth));
  return mix(rgb, shade ? pad.mul(mix(1, shade, clumps)) : pad, cover);
}

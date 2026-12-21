// The look of a river's falls (engine/water/riverFalls.ts) in the river's own material: the sheet is the
// river's ribbon, so water and fall share one surface and one draw.
//
// A drop that left the lip at time T is at age `a` now, with T = time - a. The pattern is a function of T and the
// place across the fall alone, so it speeds up and stretches with the fall by itself.

import type { Node, Texture } from "three/webgpu";
import * as TSL from "three/tsl";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type ShaderNode = any;
const { attribute, clamp, float, Fn, max, mix, smoothstep, texture, vec2, vec3 } = TSL;

export interface RiverFallLook {
  readonly foam: number;
  readonly breakup: number;
  readonly strands: number;
  readonly plunge: number;
}

/** Seconds of falling after which the water is as white as it gets. */
const WHITE_SECONDS = 1.1;

export function createRiverFallNodes(look: RiverFallLook, foamTexture: Texture, at: ShaderNode, time: ShaderNode) {
  // x share of the sheet (0 on the river), y metres across, z seconds since the lip, w 0 mid-sheet .. 1 at its border.
  const fall: ShaderNode = attribute("waterFall", "vec4");
  const plunge: ShaderNode = attribute("waterPlunge", "float");
  // x foam of the sheet, y how much of it is there, z boiling foam at the foot.
  const masks: ShaderNode = Fn(() => {
    const across = fall.y.mul(look.strands).toVar(), released = fall.z.sub(time).toVar();
    const wide = texture(foamTexture, vec2(across.mul(0.33), released.mul(0.37))).r;
    const fine = texture(foamTexture, vec2(across.mul(1.21).add(0.37), released.mul(0.83).add(0.19))).r;
    const strand = mix(wide, fine, 0.42).toVar();
    const white = smoothstep(0, WHITE_SECONDS, fall.z).toVar();
    const bright = smoothstep(0.38, 0.8, strand);
    const foam = clamp(mix(0.12, 0.62, white).add(bright.mul(mix(0.35, 0.6, white))).mul(look.foam * 1.35), 0, 1);
    const open = white.mul(0.5).add(0.12).mul(look.breakup).add(smoothstep(0.55, 1, fall.w).mul(0.2 + look.breakup * 0.5)).toVar();
    const cover = smoothstep(open.sub(0.14), open.add(0.16), strand.add(0.12));
    // The foot boils outwards from the sheet: two layers drift apart and are never still.
    const point = at.xz.mul(0.42).toVar();
    const drift = vec2(time.mul(0.21), time.mul(-0.16));
    const boil = max(texture(foamTexture, point.add(drift)).r, texture(foamTexture, point.mul(1.7).sub(drift).add(0.41)).r);
    const foot = plunge.mul(smoothstep(plunge.mul(0.75).oneMinus(), 1.05, boil.add(plunge.mul(0.12)))).mul(look.plunge);
    return vec3(foam, cover, foot);
  })().toVar();
  return {
    /** 1 on the sheet, 0 on the river. */
    share: fall.x,
    /** The river's foam with the sheet's own and the boil at its foot. */
    foam: (river: ShaderNode): ShaderNode => clamp(mix(river, masks.x, fall.x).add(masks.z), 0, 1),
    /** Opacity of the sheet between its strands; 1 on the river. */
    cover: mix(float(1), max(masks.y, masks.z.clamp(0, 1)), fall.x) as Node<"float">,
  };
}

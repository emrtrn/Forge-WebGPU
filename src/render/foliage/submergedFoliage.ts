// Submerged plants swaying in the water (docs/planned/PLE_PROCEDURAL_LAKE_ECOSYSTEM_PLAN.md, PLE-05). An
// instance-shading hook (gpu/instanceShading.ts) for the batches of types with `underwaterSway`: not the wind's
// (foliageWind.ts), the water's own slow, small motion, every instance at its own phase.
//
// - Sway: the vertex moves by the type's amplitude (tip travel at scale 1, metres) × the instance's scale × the
//   square of its height share (template Y over the sway height), along two slow sines at the type's period, in
//   a direction and phase hashed from the instance's origin.
// - Press: a plant taller than the water over it is pressed under the surface. The instance's seed carries the
//   depth at its origin (engine/water/ecosystem/lakeSubmerged.ts); the vertex sinks by the share of its height
//   the plant cannot keep and leans that much aside, so the stems read as bent over under the surface. An
//   instance whose seed carries no depth keeps its height.
//
// Far from the camera the sway stops (as the floating pads do, floatingFoliage.ts): a leaf a pixel wide moving a
// fraction of a pixel a frame shows as sparkle under TRAA. The press is the same at every distance. One clock and
// camera for every submerged batch; a type's amplitude, period and height are uniforms (the program is shared).

import { cos, distance, dot, float, Fn, fract, max, select, sin, smoothstep, uniform, vec2, vec3 } from "three/tsl";
import { Vector3, type Node } from "three/webgpu";
import { SUBMERGED_DEPTH_STEP, SUBMERGED_HAS_DEPTH, SUBMERGED_PRESS_MIN, SUBMERGED_TOP_MARGIN } from "../../engine/water/ecosystem/lakeSubmerged.ts";
import type { InstanceShading } from "../gpu/instanceShading.ts";
import { herbWaterOffset } from "../plant/herbShading.ts";
import { FLOATING_RIDE_FAR, FLOATING_RIDE_NEAR } from "./floatingFoliage.ts";

export interface UnderwaterSway {
  /** Tip travel at scale 1, metres. */
  readonly amplitude: number;
  /** Seconds per sway. */
  readonly period: number;
  /** Height above the pivot where the sway is full (the plant's height), metres. */
  readonly height: number;
}

export interface SubmergedFoliage {
  /** The clock (the water binding's seconds) and the view's camera position (null: keep the last). */
  update(seconds: number, camera: { readonly x: number; readonly y: number; readonly z: number } | null): void;
  /** The hook of one submerged type's batch. */
  shading(sway: UnderwaterSway): InstanceShading;
}

const TAU = 6.2831853;
/** Share of the pressed-away height a vertex leans aside. */
const PRESS_LEAN = 0.6;

export function createSubmergedFoliage(): SubmergedFoliage {
  const time = uniform(0);
  const camera = uniform(new Vector3());
  return {
    update(seconds, position) {
      time.value = seconds;
      if (position) camera.value.set(position.x, position.y, position.z);
    },
    shading(sway) {
      const amplitude = uniform(Math.max(0, sway.amplitude));
      const period = uniform(Math.max(0.1, sway.period));
      const height = uniform(Math.max(1e-3, sway.height));
      return (_material, instance) => {
        const offset = Fn(() => {
          const origin = instance.origin;
          const above = instance.basis.mul(instance.template).y.toVar();
          const hash = fract(sin(dot(origin.xz, vec2(12.9898, 78.233))).mul(43758.5453)).toVar();
          const heading = hash.mul(TAU).toVar();
          const across = vec2(cos(heading), sin(heading));
          // The press: lakeSubmerged.ts `submergedPress`.
          const seed = instance.seed;
          const known = seed.bitAnd(SUBMERGED_HAS_DEPTH).notEqual(0);
          const depth = float(seed.bitAnd(0xffff)).mul(SUBMERGED_DEPTH_STEP);
          const top = max(height.mul(instance.scale), 1e-3);
          const press = select(known, depth.sub(SUBMERGED_TOP_MARGIN).div(top).clamp(SUBMERGED_PRESS_MIN, 1), float(1));
          const sunk = max(above, 0).mul(float(1).sub(press));
          // The sway: two slow sines across each other, still far away.
          const rise = instance.template.y.div(height).clamp(0, 1);
          const still = smoothstep(FLOATING_RIDE_NEAR, FLOATING_RIDE_FAR, distance(origin, camera));
          const reach = amplitude.mul(instance.scale).mul(rise.mul(rise)).mul(float(1).sub(still));
          const phase = time.mul(TAU).div(period).add(hash.mul(TAU * 3));
          const along = sin(phase).mul(reach), side = sin(phase.mul(0.71).add(heading)).mul(reach.mul(0.45));
          const lean = sunk.mul(PRESS_LEAN);
          return vec3(
            across.x.mul(along.add(lean)).sub(across.y.mul(side)),
            sunk.negate(),
            across.y.mul(along.add(lean)).add(across.x.mul(side)),
          );
        })() as unknown as Node<"vec3">;
        return { worldOffset: herbWaterOffset(instance, offset) };
      };
    },
  };
}

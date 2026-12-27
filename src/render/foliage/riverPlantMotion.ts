// PRE-08. Shared by the river ring and the WebGPU contact probe. The water
// binding supplies direction and already slowed local speed at the actual root.
import { dot, float, fract, max, min, sin, smoothstep, uniform, vec2, vec3 } from "three/tsl";
import type { Node } from "three/webgpu";
import { SUBMERGED_PRESS_MIN, SUBMERGED_TOP_MARGIN } from "../../engine/water/ecosystem/lakeSubmerged.ts";
import type { InstanceShading, InstanceShadingNodes } from "../gpu/instanceShading.ts";
import type { FoliageTypeDraw } from "./foliageBatches.ts";
import type { FoliageWind } from "./foliageWind.ts";

export function riverShoot(type: FoliageTypeDraw, waterline = 0) {
  const submerged = !waterline && !!type.underwater;
  const height = Math.max(0.01, waterline || type.underwater?.height || type.sway?.height || 0.2);
  // A long flowering shoot gives more than a rosette; watercress grows upright.
  const flex = waterline ? (height >= 0.25 ? 0.16 : 0.1) : 0.065;
  const amplitude = submerged ? type.underwater!.amplitude : height * flex;
  const period = submerged ? type.underwater!.period : waterline ? 3.8 : 3;
  return { height, amplitude, period, submerged, waterline };
}
export type RiverShoot = ReturnType<typeof riverShoot>;

const TAU = Math.PI * 2;
const WIND_TIP = 0.007;
const LEAN = 0.58;
const MAX_LIFT = 0.45;

/** Padding includes the full loss of height of a pressed stem, its downstream
 * lean and the largest combined current, wave and wind excursion. */
export function riverMotionPadding(shoot: RiverShoot | undefined, waveHeight: number, minScale: number) {
  const inverse = 1 / Math.max(0.001, minScale);
  if (!shoot) return (waveHeight * 1.4 * 1.3 * 1.4 + 0.06) * inverse;
  const press = shoot.submerged ? shoot.height * (1 - SUBMERGED_PRESS_MIN) : 0;
  const travel = shoot.amplitude + press * LEAN + (shoot.submerged ? 0 : WIND_TIP * 4 * inverse);
  return Math.hypot(travel, shoot.waterline ? MAX_LIFT * shoot.height : press);
}

type Material = Parameters<InstanceShading>[0];
type Role = Parameters<InstanceShading>[2];

export function createRiverBend(shoot: RiverShoot, wind: FoliageWind) {
  const height = uniform(shoot.height), amplitude = uniform(shoot.amplitude);
  const frequency = uniform(TAU / Math.max(1, shoot.period));
  const downwind = wind.shading({ amplitude: WIND_TIP, height: 0.045, frequency: 0.85, source: "height", instancePhase: 1 }, 0);
  return (material: Material, instance: InstanceShadingNodes, role: Role, time: Node<"float">, rest: Node<"float">,
    direction: Node<"vec2">, speed: Node<"float">, column: Node<"float">) => {
    const above = max(instance.basis.mul(instance.template).y, 0);
    const top = max(height.mul(instance.scale), 0.001);
    const fraction = above.div(top).clamp(0, 1);
    // Static press survives LOD changes; the lateral part relaxes in still water.
    const press = shoot.submerged ? column.sub(SUBMERGED_TOP_MARGIN).div(top).clamp(SUBMERGED_PRESS_MIN, 1) : float(1);
    const sunk = above.mul(float(1).sub(press));
    const force = speed.div(speed.add(0.7));
    const hash = fract(sin(dot(instance.origin.xz, vec2(12.9898, 78.233))).mul(43758.5453));
    const cycle = time.mul(frequency).mul(force.mul(0.65).add(0.75));
    // Change frequency without multiplying the phase offset. Otherwise neighbours
    // part of a cycle apart can end up in lockstep on the transverse wave.
    const phase = hash.mul(TAU).sub(fraction.mul(0.85)).sub(instance.template.x.mul(1.7));
    const live = float(1).sub(rest);
    const reach = amplitude.mul(instance.scale).mul(fraction.mul(fraction)).mul(force);
    const along = reach.mul(sin(cycle.add(phase)).mul(0.16).mul(live).add(0.62)).add(sunk.mul(LEAN).mul(force));
    const across = sin(cycle.mul(1.37).add(phase)).mul(0.39).mul(reach).mul(live);
    const drift = direction.mul(along).add(vec2(direction.y.negate(), direction.x).mul(across));
    let lateral = drift;
    if (!shoot.submerged) {
      // Reuse the world's weather-scaled wind and gusts, only on the portion in air.
      const exposed = max(above.sub(column), 0);
      const air = downwind(material, { ...instance, template: vec3(0, exposed, 0) }, role)?.worldOffset;
      if (air) lateral = drift.add(air.xz.mul(live));
    }
    return { lateral, sunk, top, follow: smoothstep(0, 0.9, fraction),
      liftLimit: min(top.mul(MAX_LIFT), column.mul(0.75)) };
  };
}

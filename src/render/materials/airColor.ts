// The colour of the air for unlit particles in the late layer: the fog's, as the weather and the hour leave it.
import { Color } from "three/webgpu";
import type { Vec3Tuple } from "../../engine/environment/precipitationMotion.ts";
import type { RenderEnvironment } from "../sync/renderBinding.ts";

/** Where the level has no fog: an overcast day's, dimmed by the hour. */
const DAY_AIR: Vec3Tuple = [0.5, 0.55, 0.6];
const scratch = new Color();

/** Linear colour of the air now: what a drop, a flake or a puff of mist shows. */
export function airColor({ override }: RenderEnvironment): Vec3Tuple {
  if (override?.fog) {
    scratch.set(override.fog.color);
    return [scratch.r, scratch.g, scratch.b];
  }
  const day = override?.ambientMultiplier ?? 1;
  const night = override?.nightAmbient;
  return DAY_AIR.map((value, i) => value * day + (night ? night.color[i]! * night.intensity * 0.05 : 0)) as Vec3Tuple;
}

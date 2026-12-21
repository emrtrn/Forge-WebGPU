// Foliage wind sway on the GPU-driven batches (vegetation plan PG2; plan 5c
// decision 5: wind from WES, from vertex weights when the mesh carries them,
// else Forge's height formula). An instance-shading hook (gpu/instanceShading.ts)
// so the GPU path, its shadow views and the WebGL2 twin sway alike.
//
// - `height`: Forge WebGL's engine/render-three/windSway.ts unchanged: a
//   squared height mask in template metres (instance scale 1), a downwind lean
//   plus a flutter at the type's frequency with a per-instance phase from the
//   origin, gusts as a slow wave travelling downwind, faded out toward the
//   type's cull end.
// - `vertex`: the generated plant's `_wind` attribute (x trunk bend, y branch
//   sway, z phase, w leaf flutter; engine/procgen/tree): the trunk leans as
//   the height mask did, branches sway at their own phase, leaves flutter
//   fast and small. A mesh without the attribute falls back to `height`.
//
// Wind and time are uniforms shared by every batch of a world: a wind change
// never rebuilds a program. A type's sway and fade end are uniforms too, so
// types of one material share their programs (three keys them by WGSL text).

import { attribute, cos, distance, dot, float, Fn, fract, renderGroup, sin, smoothstep, uniform, vec2, vec3 } from "three/tsl";
import { Vector2, Vector3, type Node } from "three/webgpu";
import type { ResolvedWind } from "../../engine/environment/wind.ts";
import type { InstanceShading, InstanceShadingNodes } from "../gpu/instanceShading.ts";

export interface FoliageSway {
  readonly amplitude: number;
  readonly height: number;
  readonly frequency: number;
  readonly source: "height" | "vertex";
  /**
   * 0..1: how much of a full cycle an instance's sway phase is shifted by a hash of its origin (PLE-02: reeds
   * of one stand do not swing in step). Absent or 0: the phase follows the origin smoothly, as before.
   */
  readonly instancePhase?: number;
}

export interface FoliageWind {
  /** The frame's wind, its simulation seconds and the camera position. */
  update(wind: ResolvedWind, seconds: number, view: { x: number; y: number; z: number }): void;
  /** The hook of one type's sway; `fadeEnd` <= 0 never fades; `scale` multiplies it (a plant family's flexibility). */
  shading(sway: FoliageSway, fadeEnd: number, scale?: Node<"float">): InstanceShading;
}

const TAU = 6.2831853;

/** One type's sway as shader inputs: uniforms, not constants (the program is shared). */
interface SwayNodes {
  readonly amplitude: Node<"float">;
  readonly height: Node<"float">;
  readonly frequency: Node<"float">;
  /** Share of a cycle the origin's hash shifts the phase by (a uniform: 0 keeps the program's numbers). */
  readonly instancePhase: Node<"float">;
  /** Null: never fades. */
  readonly fadeEnd: Node<"float"> | null;
}

export function createFoliageWind(): FoliageWind {
  // The world clock and wind are common to all species in this pass.
  const time = uniform(0).setGroup(renderGroup);
  const direction = uniform(new Vector2(0, 1)).setGroup(renderGroup);
  const strength = uniform(0).setGroup(renderGroup);
  const gust = uniform(0).setGroup(renderGroup);
  const viewOrigin = uniform(new Vector3()).setGroup(renderGroup);

  const common = (instance: InstanceShadingNodes, sway: SwayNodes) => {
    const fadeEnd = instance.fadeEnd ?? sway.fadeEnd;
    const fade = fadeEnd ? float(1).sub(smoothstep(fadeEnd.mul(0.75), fadeEnd, distance(instance.origin, viewOrigin))) : float(1);
    // A hash of the origin (0..1) shifts each instance's own phases; the gust wave stays coherent.
    const jitter = fract(sin(dot(instance.origin.xz, vec2(12.9898, 78.233))).mul(43758.5453)).mul(sway.instancePhase).mul(TAU);
    const phase = dot(instance.origin.xz, vec2(0.37, 0.23)).add(jitter);
    const wave = float(0.5).add(sin(dot(instance.origin.xz, direction).mul(0.08).sub(time.mul(1.3))).mul(0.5));
    const gusting = gust.mul(wave).mul(wave);
    const flutter = sin(time.mul(sway.frequency.mul(TAU)).add(phase));
    const downwind = vec3(direction.x, 0, direction.y);
    return { fade, phase, jitter, gusting, flutter, downwind };
  };

  const heightOffset = (instance: InstanceShadingNodes, sway: SwayNodes): Node<"vec3"> => {
    const { fade, gusting, flutter, downwind } = common(instance, sway);
    const mask = instance.template.y.div(sway.height).clamp(0, 1);
    const amount = sway.amplitude.mul(strength).mul(mask.mul(mask)).mul(fade).mul(float(0.6).add(flutter.mul(0.4)).add(gusting));
    return downwind.mul(amount);
  };

  const vertexOffset = (instance: InstanceShadingNodes, sway: SwayNodes): Node<"vec3"> => {
    const { fade, jitter, gusting, flutter, downwind } = common(instance, sway);
    const weights = attribute("_wind", "vec4");
    const scale = sway.amplitude.mul(strength).mul(fade);
    const lean = weights.x.mul(float(0.6).add(flutter.mul(0.4)).add(gusting));
    const branchPhase = time.mul(sway.frequency.mul(TAU * 1.7)).add(weights.z.mul(TAU)).add(jitter);
    const branch = weights.y.mul(sin(branchPhase)).mul(float(0.5).add(gusting));
    // Leaves: a small fast flutter, partly vertical, its own phase.
    const leafPhase = time.mul(sway.frequency.mul(TAU * 4.3)).add(weights.z.mul(TAU * 3)).add(jitter);
    const leaf = weights.w.mul(0.08).mul(strength).mul(fade);
    return downwind.mul(scale.mul(lean.add(branch))).add(vec3(cos(leafPhase), sin(leafPhase.mul(1.3)), sin(leafPhase)).mul(leaf));
  };

  return {
    update(wind, seconds, view) {
      time.value = seconds;
      direction.value.set(wind.direction[0], wind.direction[1]);
      strength.value = wind.strength;
      gust.value = wind.gust;
      viewOrigin.value.set(view.x, view.y, view.z);
    },
    shading(sway, fadeEnd, scale) {
      const nodes: SwayNodes = {
        amplitude: uniform(sway.amplitude), height: uniform(Math.max(sway.height, 1e-4)), frequency: uniform(sway.frequency),
        instancePhase: uniform(Math.min(1, Math.max(0, sway.instancePhase ?? 0))),
        fadeEnd: fadeEnd > 0 ? uniform(fadeEnd) : null,
      };
      return (_material, instance) => {
        if (sway.amplitude <= 0) return;
        const worldOffset = sway.source === "vertex"
          // The geometry's attributes are part of the program key: branch per geometry.
          ? Fn((builder) => ((builder as unknown as { geometry?: { getAttribute(name: string): unknown } }).geometry?.getAttribute("_wind")
            ? vertexOffset(instance, nodes) : heightOffset(instance, nodes)))() as unknown as Node<"vec3">
          : heightOffset(instance, nodes);
        return { worldOffset: scale ? worldOffset.mul(scale) : worldOffset };
      };
    },
  };
}

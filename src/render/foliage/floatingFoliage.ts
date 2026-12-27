// Floating plants riding the lakes' waves (docs/planned/PLE_PROCEDURAL_LAKE_ECOSYSTEM_PLAN.md, PLE-04). An
// instance-shading hook (gpu/instanceShading.ts) for the batches of floating types: every vertex rises by its
// lake's own surface wave at the vertex's world X/Z (render/water/lakeMaterial.ts `createLakeWaveNodes`, read
// only: the same components, phases, shore fade and clock), plus `floatingLift`, so pads stay on the water in
// phase with it, in the main, shadow and reflection views alike. Nothing of the water's drawing changes.
//
// The lakes come from the world's lake shape registry: a table of up to FLOATING_MAX_LAKES lakes in one uniform
// array (box, level / height / shore depth / time, anchor, three components), shared by every floating batch;
// a wave change rewrites the table, never a program. An instance takes the lake whose box holds its origin and
// whose level it stands on; the water's depth under it is in its seed (engine/water/ecosystem/lakeFloating.ts).
//
// Far from the camera the ride gives way to rest: a pad's vertex settles from the wave to its crest (the water's
// height there never passes `gain`, the components' weights summing to 1), so it is never under the water at any
// distance, and a pad a pixel wide no longer moves a fraction of a pixel a frame, which TRAA shows as sparkle.

import { abs, Break, clamp, dot, float, Fn, If, int, Loop, max, min, mix, sin, smoothstep, uniform, uniformArray, vec2, vec3 } from "three/tsl";
import { Vector3, Vector4, type Node } from "three/webgpu";
import { lakeIceCalm } from "../../engine/water/lakeIce.ts";
import { LAKE_WAVE_COMPONENTS, lakeWaveTime } from "../../engine/water/lakeWaves.ts";
import { FLOATING_DEPTH_STEP, FLOATING_LIFT, FLOATING_LIFT_PER_HEIGHT, FLOATING_SLOPE_MAX } from "../../engine/water/ecosystem/lakeFloating.ts";
import type { LakeShape } from "../../engine/water/ecosystem/lakeShapes.ts";
import type { InstanceShading } from "../gpu/instanceShading.ts";
import { herbWaterOffset } from "../plant/herbShading.ts";

export const FLOATING_MAX_LAKES = 16;
/** Vec4 slots per lake: box, (level, height, shore depth, time), (anchor X, anchor Z), three components. */
const SLOTS = 6;
/** An instance stands on a lake's level when its origin is within this many metres of it. */
const ON_LEVEL = 0.25;
/** Metres from the camera where a floating instance starts settling from riding the waves to resting on their crest, and where it rests. */
export const FLOATING_RIDE_NEAR = 30;
export const FLOATING_RIDE_FAR = 50;

type Vec4Array = { element(index: Node<"int">): Node<"vec4"> };

interface Lake {
  readonly shape: LakeShape;
  readonly box: readonly [number, number, number, number];
}

/** What the table reads: the lake shape registry. */
export interface FloatingLakeSource {
  all(): readonly LakeShape[];
  subscribe(listener: () => void): () => void;
}

export interface FloatingWaves {
  /** The waves' clock (the water binding's seconds) and the view's camera position (null: keep the last). */
  update(seconds: number, camera: { readonly x: number; readonly y: number; readonly z: number } | null): void;
  /** The hook of a floating type's batch. */
  readonly shading: InstanceShading;
  /** Test hook: the table as written. */
  readonly table: readonly Vector4[];
  dispose(): void;
}

export function createFloatingWaves(source: FloatingLakeSource): FloatingWaves {
  const table = Array.from({ length: FLOATING_MAX_LAKES * SLOTS }, () => new Vector4());
  const count = uniform(0, "int");
  const camera = uniform(new Vector3(), "vec3");
  let lakes: Lake[] = [];
  let warned = false;

  const write = (): void => {
    const shapes = source.all().filter((shape) => shape.waves);
    if (shapes.length > FLOATING_MAX_LAKES && !warned) {
      warned = true;
      console.warn(`forge render: ${shapes.length} lakes with waves, floating plants ride the first ${FLOATING_MAX_LAKES}`);
    }
    lakes = shapes.slice(0, FLOATING_MAX_LAKES).map((shape) => {
      const { min: [x, z], nx, nz, spacing } = shape.input;
      return { shape, box: [x, z, x + nx * spacing, z + nz * spacing] as const };
    });
    lakes.forEach(({ shape, box }, index) => {
      const base = index * SLOTS, { parameters, origin } = shape.waves!;
      table[base]!.set(...box);
      table[base + 1]!.set(shape.input.level, parameters.height, Math.max(parameters.shoreDepth, 1e-4), 0);
      table[base + 2]!.set(origin[0], origin[1], lakeIceCalm(shape.iceAmount ?? 0), 0);
      parameters.components.forEach((component, c) => table[base + 3 + c]!.set(...component));
    });
    count.value = lakes.length;
  };
  write();
  const unsubscribe = source.subscribe(write);

  const nodes = uniformArray(table, "vec4") as unknown as Vec4Array;
  const shading: InstanceShading = (_material, instance) => {
    const offset = Fn(() => {
      const origin = instance.origin;
      const world = origin.add(instance.basis.mul(instance.template)).toVar();
      // lakeFloating.ts `floatingVertexDepth`: the seed's depth at the origin and its slope, at this vertex.
      const seed = instance.seed;
      const slope = vec2(float(seed.shiftRight(8).bitAnd(0xff)), float(seed.bitAnd(0xff))).div(127.5).sub(1).mul(FLOATING_SLOPE_MAX);
      const depth = max(float(seed.shiftRight(16).bitAnd(0xff)).mul(FLOATING_DEPTH_STEP).add(dot(slope, world.xz.sub(origin.xz))), 0).toVar();
      const lift = float(0).toVar();
      // The main view's distance for every role, so the shadow and the reflection settle with it.
      const rest = smoothstep(FLOATING_RIDE_NEAR, FLOATING_RIDE_FAR, origin.sub(camera).length());
      Loop({ start: int(0), end: count, type: "int", condition: "<" }, ({ i }) => {
        const base = (i as Node<"int">).mul(SLOTS);
        const box = nodes.element(base);
        const lake = nodes.element(base.add(1));
        If(origin.x.greaterThanEqual(box.x).and(origin.z.greaterThanEqual(box.y)).and(origin.x.lessThanEqual(box.z)).and(origin.z.lessThanEqual(box.w))
          .and(abs(origin.y.sub(lake.x)).lessThan(ON_LEVEL)), () => {
          // createLakeWaveNodes' height: the shore fade, the depth limit, three weighted components.
          const anchor = nodes.element(base.add(2));
          const local = world.xz.sub(anchor.xy);
          const t = clamp(depth.div(lake.z), 0, 1);
          const gain = min(lake.y, depth.mul(0.25)).mul(t.mul(t).mul(t.mul(-2).add(3)));
          let height: Node<"float"> = float(0);
          LAKE_WAVE_COMPONENTS.forEach((component, c) => {
            const k = nodes.element(base.add(3 + c));
            height = height.add(sin(dot(local, k.xy).sub(lake.w.mul(k.z)).add(k.w)).mul(component[4]));
          });
          // floatingLift: over the water mesh's straight lines between its vertices. Far: the crest (height 1).
          lift.assign(mix(height, float(1), rest).mul(gain).mul(anchor.z).add(lake.y.mul(FLOATING_LIFT_PER_HEIGHT)));
          Break();
        });
      });
      return vec3(0, lift.add(FLOATING_LIFT), 0);
    })() as unknown as Node<"vec3">;
    return { worldOffset: herbWaterOffset(instance, offset) };
  };

  return {
    update(seconds, position) {
      if (position) camera.value.set(position.x, position.y, position.z);
      lakes.forEach(({ shape }, index) => {
        table[index * SLOTS + 1]!.w = lakeWaveTime(seconds, shape.waves!.parameters);
        table[index * SLOTS + 2]!.z = lakeIceCalm(shape.iceAmount ?? 0);
      });
    },
    shading,
    table,
    dispose: unsubscribe,
  };
}

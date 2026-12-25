// PRE-07a trial: the seed addresses one of 16 hand-set anchors. PRE-07b decides final storage.
import { dot, Fn, int, max, mix, smoothstep, uniform, uniformArray, vec2, vec3 } from "three/tsl";
import { Vector3, Vector4, type Node } from "three/webgpu";
import { FLOATING_LIFT, FLOATING_LIFT_PER_HEIGHT } from "../../engine/water/ecosystem/lakeFloating.ts";
import type { RiverSurfaceAnchor } from "../../engine/water/ecosystem/riverFloating.ts";
import { riverWaveTime, type RiverWaveSettings } from "../../engine/water/riverWaves.ts";
import type { InstanceShading } from "../gpu/instanceShading.ts";
import { createRiverWaveNodes } from "../water/riverWaveNodes.ts";
import { FLOATING_RIDE_FAR, FLOATING_RIDE_NEAR } from "./floatingFoliage.ts";

const MAX_ANCHORS = 16, SLOTS = 4;
type View = { seconds(): number; camera(): Pick<Vector3, "x" | "y" | "z"> };

export function createRiverFloatingWaves(settings: RiverWaveSettings, options: View) {
  const table = Array.from({ length: MAX_ANCHORS * SLOTS }, () => new Vector4());
  const nodes = uniformArray(table, "vec4") as unknown as { element(index: Node<"int">): Node<"vec4"> };
  const time = uniform(0).onRenderUpdate(() => riverWaveTime(options.seconds()));
  const eye = new Vector3();
  const camera = uniform(eye).onRenderUpdate(() => eye.copy(options.camera()));
  const crestOnly = uniform(0);
  const waves = createRiverWaveNodes(settings, time);
  const lift = FLOATING_LIFT + FLOATING_LIFT_PER_HEIGHT * settings.waveHeight;

  const shading: InstanceShading = (_material, instance) => {
    const offset = Fn(() => {
      const base = int(instance.seed).mul(SLOTS);
      const anchor = nodes.element(base), flow = nodes.element(base.add(1));
      const slopes = nodes.element(base.add(2)), across = nodes.element(base.add(3));
      const world = instance.origin.add(instance.basis.mul(instance.template));
      const d = world.xz.sub(anchor.xy).toVar();
      const at = flow.xy.add(vec2(dot(across.xy, d), dot(across.zw, d)));
      const depth = max(flow.z.add(dot(slopes.zw, d)), 0);
      const quick = waves.quick(flow.w.add(dot(anchor.zw, d)));
      const rest = max(crestOnly, smoothstep(FLOATING_RIDE_NEAR, FLOATING_RIDE_FAR, instance.origin.sub(camera).length()));
      const rise = mix(waves.height(at, depth, quick), waves.crest(depth, quick), rest);
      return vec3(0, dot(slopes.xy, d).add(rise).add(lift), 0);
    })() as unknown as Node<"vec3">;
    return { worldOffset: offset };
  };

  return {
    setAnchors(anchors: readonly RiverSurfaceAnchor[]) {
      if (anchors.length > MAX_ANCHORS) throw new Error(`River trial supports at most ${MAX_ANCHORS} floating anchors`);
      anchors.forEach((a, index) => {
        const base = index * SLOTS;
        table[base]!.set(a.x, a.z, a.grad.speed?.[0] ?? 0, a.grad.speed?.[1] ?? 0);
        table[base + 1]!.set(a.travel, a.lateral, a.depth, a.speed);
        table[base + 2]!.set(...a.grad.level, ...a.grad.depth);
        table[base + 3]!.set(...a.grad.travel, ...a.grad.lateral);
      });
    },
    setMode(mode: "ride" | "crest") { crestOnly.value = mode === "crest" ? 1 : 0; },
    shading,
  };
}

// Four neighbouring RGBA32F texels per anchor. Integer loads work on both backends.
import { dot, Fn, int, ivec2, max, mix, smoothstep, textureLoad, uniform, vec2, vec3 } from "three/tsl";
import { DataTexture, FloatType, RGBAFormat, Vector3, type Node } from "three/webgpu";
import { FLOATING_LIFT, FLOATING_LIFT_PER_HEIGHT } from "../../engine/water/ecosystem/lakeFloating.ts";
import type { RiverSurfaceAnchor } from "../../engine/water/ecosystem/riverFloating.ts";
import { riverWaveTime, type RiverWaveSettings } from "../../engine/water/riverWaves.ts";
import type { InstanceShading } from "../gpu/instanceShading.ts";
import { createRiverWaveNodes } from "../water/riverWaveNodes.ts";
import { FLOATING_RIDE_FAR, FLOATING_RIDE_NEAR } from "./floatingFoliage.ts";

const PER_ROW = 1024, SLOTS = 4;
type View = { seconds(): number; camera(): Pick<Vector3, "x" | "y" | "z"> };

export function createRiverFloatingWaves(settings: RiverWaveSettings, options: View) {
  const table = new DataTexture(null, PER_ROW * SLOTS, 1, RGBAFormat, FloatType);
  const time = uniform(0).onRenderUpdate(() => riverWaveTime(options.seconds()));
  const eye = new Vector3();
  const camera = uniform(eye).onRenderUpdate(() => eye.copy(options.camera()));
  const crestOnly = uniform(0);
  const waves = createRiverWaveNodes(settings, time);
  const lift = FLOATING_LIFT + FLOATING_LIFT_PER_HEIGHT * settings.waveHeight;

  const shading: InstanceShading = (_material, instance) => {
    const offset = Fn(() => {
      const index = int(instance.seed);
      const x = index.mod(int(PER_ROW)).mul(int(SLOTS)), y = index.div(int(PER_ROW));
      const read = (slot: number) => textureLoad(table, ivec2(x.add(int(slot)), y));
      const anchor = read(0), flow = read(1), slopes = read(2), across = read(3);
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
      const height = Math.max(1, Math.ceil(anchors.length / PER_ROW));
      const data = new Float32Array(PER_ROW * height * 16);
      anchors.forEach((a, index) => {
        data.set([a.x, a.z, a.grad.speed?.[0] ?? 0, a.grad.speed?.[1] ?? 0,
          a.travel, a.lateral, a.depth, a.speed, ...a.grad.level, ...a.grad.depth,
          ...a.grad.travel, ...a.grad.lateral], index * 16);
      });
      table.image = { data, width: PER_ROW * SLOTS, height };
      table.needsUpdate = true;
    },
    setMode(mode: "ride" | "crest") { crestOnly.value = mode === "crest" ? 1 : 0; },
    shading,
    dispose: () => table.dispose(),
  };
}

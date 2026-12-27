// Four neighbouring RGBA32F texels per pad, five for a root (flow and level).
import { dot, Fn, int, ivec2, max, mix, smoothstep, textureLoad, uniform, vec2, vec3 } from "three/tsl";
import { DataTexture, FloatType, RGBAFormat, Vector3, type Node } from "three/webgpu";
import { FLOATING_LIFT, FLOATING_LIFT_PER_HEIGHT } from "../../engine/water/ecosystem/lakeFloating.ts";
import { riverSurfaceAnchor, type RiverSurfaceAnchor } from "../../engine/water/ecosystem/riverFloating.ts";
import type { RiverShape } from "../../engine/water/ecosystem/riverShapes.ts";
import { RiverSurfaceQuery } from "../../engine/water/riverSurface.ts";
import { riverWaveTime, type RiverWaveSettings } from "../../engine/water/riverWaves.ts";
import type { InstanceShading } from "../gpu/instanceShading.ts";
import { herbWaterOffset } from "../plant/herbShading.ts";
import { createRiverWaveNodes } from "../water/riverWaveNodes.ts";
import { FLOATING_RIDE_FAR, FLOATING_RIDE_NEAR } from "./floatingFoliage.ts";
import type { FoliageWind } from "./foliageWind.ts";
import { createRiverBend, type RiverShoot } from "./riverPlantMotion.ts";

const PER_ROW = 1024;
type View = { seconds(): number; camera(): Pick<Vector3, "x" | "y" | "z"> };

export function createRiverFloatingWaves(settings: RiverWaveSettings, options: View, wind?: FoliageWind) {
  const slots = wind ? 5 : 4;
  const table = new DataTexture(null, PER_ROW * slots, 1, RGBAFormat, FloatType);
  const time = uniform(0).onRenderUpdate(() => riverWaveTime(options.seconds()));
  const eye = new Vector3();
  const camera = uniform(eye).onRenderUpdate(() => eye.copy(options.camera()));
  const crestOnly = uniform(0);
  const waves = createRiverWaveNodes(settings, time);
  const lift = FLOATING_LIFT + FLOATING_LIFT_PER_HEIGHT * settings.waveHeight;

  const motion = (shoot?: RiverShoot): InstanceShading => {
    const bend = shoot && wind ? createRiverBend(shoot, wind) : null;
    return (material, instance, role) => {
      const worldOffset = Fn(() => {
        const index = int(instance.seed);
        const x = index.mod(int(PER_ROW)).mul(int(slots)), y = index.div(int(PER_ROW));
        const read = (slot: number) => textureLoad(table, ivec2(x.add(int(slot)), y));
        const anchor = read(0), flow = read(1), slopes = read(2), across = read(3);
        const rest = max(crestOnly, smoothstep(FLOATING_RIDE_NEAR, FLOATING_RIDE_FAR, instance.origin.sub(camera).length()));
        const root = bend ? read(4) : null;
        const column = root ? max(root.z.sub(instance.origin.y), 0) : null;
        const offset = bend && root && column ? bend(material, instance, role, time, rest, root.xy,
          max(flow.w.mul(settings.flowSpeed), 0), column) : null;
        if (offset && !shoot?.waterline) return vec3(offset.lateral.x, offset.sunk.negate(), offset.lateral.y);
        const world = instance.origin.add(instance.basis.mul(instance.template));
        // The tip samples its wave at its new position, even in a crosswind.
        const d = world.xz.sub(anchor.xy).add(offset?.lateral ?? vec2(0)).toVar();
        const at = flow.xy.add(vec2(dot(across.xy, d), dot(across.zw, d)));
        const depth = max(flow.z.add(dot(slopes.zw, d)), 0);
        const quick = waves.quick(flow.w.add(dot(anchor.zw, d)));
        const rise = mix(waves.height(at, depth, quick), waves.crest(depth, quick), rest);
        const offsetY = dot(slopes.xy, d).add(rise);
        // Rooted stems bend up to the waterline. Only pads need the full lift.
        if (offset && column) {
          const height = offsetY.add(0.006).add(column.sub(offset.top)).clamp(offset.liftLimit.negate(), offset.liftLimit);
          return vec3(offset.lateral.x, height.mul(offset.follow), offset.lateral.y);
        }
        return vec3(0, offsetY.add(lift), 0);
      })() as unknown as Node<"vec3">;
      return { worldOffset: herbWaterOffset(instance, worldOffset) };
    };
  };

  return {
    setAnchors(anchors: readonly (RiverSurfaceAnchor | undefined)[]) {
      const height = Math.max(1, Math.ceil(anchors.length / PER_ROW));
      if (table.image.height !== height) table.dispose();
      const data = table.image.height === height && table.image.data instanceof Float32Array
        ? table.image.data : new Float32Array(PER_ROW * height * slots * 4);
      anchors.forEach((a, index) => {
        if (!a) return;
        const start = index * slots * 4;
        data.set([a.x, a.z, a.grad.speed?.[0] ?? 0, a.grad.speed?.[1] ?? 0,
          a.travel, a.lateral, a.depth, a.speed, ...a.grad.level, ...a.grad.depth,
          ...a.grad.travel, ...a.grad.lateral], start);
        if (wind) data.set([a.flowX, a.flowZ, a.level, 0], start + 16);
      });
      table.image = { data, width: PER_ROW * slots, height };
      table.needsUpdate = true;
    },
    setMode(mode: "ride" | "crest") { crestOnly.value = mode === "crest" ? 1 : 0; },
    shading: motion(),
    rootedShading: motion,
    dispose: () => table.dispose(),
  };
}

// Unlike floating pads, flowering shoots may occur anywhere along the river.
// Allocate a wave sample only for a living root, recycling slots as cells leave.
export function createStreamWaves(shape: RiverShape, view: View, wind: FoliageWind) {
  const query = new RiverSurfaceQuery(shape.ribbon.surface, shape.origin);
  const waves = createRiverFloatingWaves(shape.waves!, view, wind);
  const anchors: (RiverSurfaceAnchor | undefined)[] = [], free: number[] = [];
  const owners = new Map<string, Uint32Array>();
  const hooks = new Map<string, InstanceShading>();
  function remove(owner: string) {
    const slots = owners.get(owner);
    if (!slots) return;
    for (const i of slots) { anchors[i] = undefined; free.push(i); }
    owners.delete(owner);
  }
  let dirty = false;
  return {
    version: shape.version, remove, dispose: waves.dispose,
    shading(shoot: RiverShoot) {
      const key = JSON.stringify(shoot);
      if (!hooks.has(key)) hooks.set(key, waves.rootedShading(shoot));
      return hooks.get(key)!;
    },
    owns(hook: InstanceShading) {
      for (const value of hooks.values()) if (hook === value) return true;
      return false;
    },
    set(owner: string, matrices: Float32Array, count: number) {
      remove(owner);
      const seeds = new Uint32Array(count), placed = new Float32Array(16 * count);
      let n = 0;
      for (let i = 0; i < count * 16; i += 16) {
        const x = matrices[i + 12]!, z = matrices[i + 14]!;
        const a = riverSurfaceAnchor(shape.ribbon, query, x, z, shape.calm);
        if (!a || a.level <= matrices[i + 13]!) continue;
        const slot = free.pop() ?? anchors.length;
        anchors[slot] = a;
        placed.set(matrices.subarray(i, i + 16), n * 16);
        seeds[n++] = slot;
      }
      const slots = seeds.subarray(0, n);
      if (n) { owners.set(owner, slots); dirty = true; }
      return { matrices: placed.subarray(0, n * 16), seeds: slots };
    },
    flush() {
      if (dirty) waves.setAnchors(anchors);
      dirty = false;
    },
  };
}

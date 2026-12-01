import type { Node } from "three/webgpu";
import * as TSL from "three/tsl";
import type { ActorId } from "../../core/index.ts";
import { CooperativeWork } from "../../engine/work/cooperativeWork.ts";
import { packedWaterScalars, TerrainWaterAtlas, waterScalar } from "./terrainWaterAtlas.ts";

export interface TerrainWaterEffect {
  readonly caustics: boolean;
  readonly ocean?: boolean;
  readonly shoreWetness?: (point: Node<"vec3">) => Node<"float">;
  /** Depth and valid connected water coverage at world XZ. */
  sample?(xz: Node<"vec2">): Node<"vec2">;
}

const EMPTY: readonly TerrainWaterEffect[] = [];

export function createTerrainWaterEffects() {
  const byTerrain = new Map<ActorId, ReadonlyMap<string, TerrainWaterEffect>>();
  const snapshots = new Map<ActorId, readonly TerrainWaterEffect[]>();
  const time = TSL.uniform(0);
  const sun = TSL.uniform(1);
  const enabled = TSL.uniform(true);
  const publish = (terrain: ActorId, next: ReadonlyMap<string, TerrainWaterEffect>) => {
    if (next.size === 0) { byTerrain.delete(terrain); snapshots.delete(terrain); return; }
    byTerrain.set(terrain, next);
    snapshots.set(terrain, [...next.values()]);
  };
  return {
    time, sun, enabled,
    set(terrain: ActorId, key: string, effect: TerrainWaterEffect | null) {
      const old = byTerrain.get(terrain);
      if ((old?.get(key) ?? null) === effect) return;
      const next = new Map(old);
      if (effect) next.set(key, effect);
      else next.delete(key);
      publish(terrain, next);
    },
    sources(terrain: ActorId) { return snapshots.get(terrain) ?? EMPTY; },
  };
}

export type TerrainWaterEffects = ReturnType<typeof createTerrainWaterEffects>;

/** The existing caustic mask is independent of terrain shore wetness. */
async function prepareCausticMask(bounds: readonly [number, number, number, number], spacing: number,
  sample: (x: number, z: number) => { depth: number } | null, atlas: TerrainWaterAtlas, work: CooperativeWork) {
  const [minX, minZ, maxX, maxZ] = bounds;
  const width = Math.max(1, Math.min(512, Math.ceil((maxX - minX) / spacing)));
  const height = Math.max(1, Math.min(512, Math.ceil((maxZ - minZ) / spacing)));
  const span = [Math.max(maxX - minX, spacing), Math.max(maxZ - minZ, spacing)] as const;
  const pixels = packedWaterScalars(width * height);
  function* raster(): Generator<void, void> {
    for (let z = 0; z < height; z++) {
      for (let x = 0; x < width; x++) {
        const result = sample(minX + span[0] * (x + 0.5) / width, minZ + span[1] * (z + 0.5) / height);
        if (!result || result.depth <= 0) continue;
        pixels[z * width + x] = result.depth;
      }
      yield;
    }
  }
  await work.run("water-terrain-effect", raster());
  const read = atlas.add(pixels);
  return (point: Node<"vec2">) => {
    const uv = point.sub(TSL.vec2(minX, minZ)).div(TSL.vec2(...span)).toVar();
    const cell = TSL.ivec2(TSL.floor(uv.mul(TSL.vec2(width, height))).clamp(TSL.vec2(0), TSL.vec2(width - 1, height - 1))).toVar();
    const depth = waterScalar(read, cell.y.mul(width).add(cell.x)).toVar();
    const valid = uv.x.greaterThanEqual(0).and(uv.x.lessThan(1)).and(uv.y.greaterThanEqual(0)).and(uv.y.lessThan(1));
    return TSL.vec2(depth, TSL.float(valid.and(depth.greaterThan(0))));
  };
}

export async function prepareLocalWaterEffect(bounds: readonly [number, number, number, number], spacing: number,
  sample: (x: number, z: number) => { depth: number } | null, caustics: boolean, work: CooperativeWork,
  prepareShore?: (atlas: TerrainWaterAtlas) => Promise<NonNullable<TerrainWaterEffect["shoreWetness"]>>,
): Promise<TerrainWaterEffect & { dispose(): void }> {
  const atlas = new TerrainWaterAtlas();
  const mask = caustics ? await prepareCausticMask(bounds, spacing, sample, atlas, work) : null;
  const shore = await prepareShore?.(atlas);
  await atlas.prepare(work);
  return { caustics, ...(mask ? { sample: mask } : {}), ...(shore ? { shoreWetness: shore } : {}), dispose: () => atlas.dispose() };
}

export function terrainWaterLighting(sources: readonly TerrainWaterEffect[], effects: TerrainWaterEffects, point: Node<"vec3">) {
  return TSL.Fn(() => {
    const oceanWetness = TSL.float(0).toVar();
    const shoreWetness = TSL.float(0).toVar();
    const caustics = TSL.float(0).toVar();
    TSL.If(effects.enabled, () => {
      for (const source of sources) {
        if (source.shoreWetness) shoreWetness.assign(TSL.max(shoreWetness, source.shoreWetness(point)));
        if (source.sample) {
          const sample = source.sample;
          const hit = sample(point.xz).toVar();
          const underWater = TSL.If(hit.y.greaterThan(0.5), () => {
            if (source.ocean) oceanWetness.assign(TSL.max(oceanWetness, TSL.float(1).sub(TSL.smoothstep(0.05, 1.45, hit.x))));
            if (source.caustics) caustics.assign(TSL.max(caustics, TSL.smoothstep(0.035, 0.22, hit.x)
              .mul(TSL.exp(hit.x.mul(-0.48)))));
          });
          if (source.ocean) underWater.ElseIf(hit.x.greaterThan(-1.4), () => {
            const adjacent = TSL.max(TSL.max(sample(point.xz.add(TSL.vec2(0.6, 0))).y, sample(point.xz.sub(TSL.vec2(0.6, 0))).y),
              TSL.max(sample(point.xz.add(TSL.vec2(0, 0.6))).y, sample(point.xz.sub(TSL.vec2(0, 0.6))).y));
            oceanWetness.assign(TSL.max(oceanWetness, adjacent.mul(0.44)));
          });
        }
      }
    });
    const x = point.x.mul(3.6), z = point.z.mul(3.6);
    const time = effects.time;
    const first = TSL.sin(x.add(TSL.sin(z.mul(1.37).sub(time))).add(time.mul(0.52)));
    const second = TSL.sin(z.mul(0.9).add(TSL.sin(x.mul(1.1).add(time.mul(0.7)))).sub(time.mul(0.64)));
    const ridge = TSL.pow(TSL.float(1).sub(TSL.abs(first.add(second)).mul(0.5)), 13);
    return TSL.vec3(oceanWetness, caustics.mul(ridge).mul(effects.sun), shoreWetness);
  })();
}

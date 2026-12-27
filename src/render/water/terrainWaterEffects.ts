import type { Node } from "three/webgpu";
import * as TSL from "three/tsl";
import type { ActorId } from "../../core/index.ts";
import { SNOW_WATER_DEPTH } from "../../engine/environment/terrainSnow.ts";
import { CooperativeWork } from "../../engine/work/cooperativeWork.ts";
import { SWASH_BAND_HEIGHT, SWASH_OUTSIDE } from "../../engine/water/shoreSwash.ts";
import { causticRidge } from "./shoreSwash.ts";
import { createSnowWaterLines, type SnowWaterLine } from "../materials/waterLineSnow.ts";
import { packedWaterScalars, TerrainWaterAtlas, waterScalar, WaterDataPool } from "./terrainWaterAtlas.ts";

export interface TerrainWaterEffect {
  readonly caustics: boolean;
  /** Mean surface for snow on static meshes. Terrain keeps its own depth mask. */
  readonly snowLine?: SnowWaterLine;
  readonly riverBank?: (xz: Node<"vec2">) => Node<"float">;
  readonly ocean?: boolean;
  readonly calm?: Node<"float">;
  /** Shore field at a point: x wetness, y the swash band coordinate (engine/water/shoreSwash.ts). */
  readonly shore?: (point: Node<"vec3">) => Node<"vec2">;
  /** Depth and valid connected water coverage at world XZ. */
  sample?(xz: Node<"vec2">): Node<"vec2">;
  /** Continuous connected depth for snow displacement and the drawn-height CPU probe. */
  readonly smoothDepth?: (xz: Node<"vec2">) => Node<"float">;
  readonly depthAt?: (x: number, z: number) => number;
  /** The shore wave on the ground at a band coordinate: x wetness, y foam (render/water/shoreSwash.ts). */
  readonly swash?: (point: Node<"vec3">, band: Node<"float">) => Node<"vec2">;
  /** The caustics' sway with the surface waves; without it the caustics flow (the river). */
  readonly sway?: (xz: Node<"vec2">) => Node<"vec4">;
}

const EMPTY: readonly TerrainWaterEffect[] = [];

export function createTerrainWaterEffects(webgpu = false) {
  const byTerrain = new Map<ActorId, ReadonlyMap<string, TerrainWaterEffect>>();
  const snapshots = new Map<ActorId, readonly TerrainWaterEffect[]>();
  const time = TSL.uniform(0);
  const sun = TSL.uniform(1);
  const enabled = TSL.uniform(true);
  let lines: ReturnType<typeof createSnowWaterLines> | undefined;
  let changed = false;
  const publish = (terrain: ActorId, next: ReadonlyMap<string, TerrainWaterEffect>) => {
    if (next.size === 0) { byTerrain.delete(terrain); snapshots.delete(terrain); return; }
    byTerrain.set(terrain, next);
    snapshots.set(terrain, [...next.values()]);
  };
  return {
    time, sun, enabled, pool: new WaterDataPool(),
    // Opt in before the first material, even if the water is still loading or disabled.
    enableSnowLines() { lines ??= createSnowWaterLines(webgpu); },
    get snowMask() { return lines?.mask; },
    syncSnowLines() {
      if (!changed || !lines) return;
      const active: SnowWaterLine[] = [];
      for (const sources of snapshots.values()) {
        for (const effect of sources) if (effect.snowLine) active.push(effect.snowLine);
      }
      lines.set(active);
      changed = false;
    },
    disposeSnowLines() { lines?.dispose(); },
    set(terrain: ActorId, key: string, effect: TerrainWaterEffect | null) {
      const old = byTerrain.get(terrain);
      if ((old?.get(key) ?? null) === effect) return;
      if (old?.get(key)?.snowLine !== effect?.snowLine) changed = true;
      const next = new Map(old);
      if (effect) next.set(key, effect);
      else next.delete(key);
      publish(terrain, next);
    },
    sources(terrain: ActorId) { return snapshots.get(terrain) ?? EMPTY; },
  };
}

export type TerrainWaterEffects = ReturnType<typeof createTerrainWaterEffects>;

/** Existing connected-water masks also keep a terrain rut film below the open water from reflecting twice. */
export function terrainWaterCoverage(sources: readonly TerrainWaterEffect[], xz: Node<"vec2">): Node<"float"> | null {
  const samples = sources.flatMap((source) => source.sample ? [source.sample] : []);
  if (samples.length === 0) return null;
  return samples.reduce<Node<"float">>((coverage, sample) => TSL.max(coverage, sample(xz).y), TSL.float(0));
}

/** Combine overlapping sources by deepest connected water. */
export function terrainSnowMask(sources: readonly TerrainWaterEffect[]) {
  const wet = sources.filter(source => source.sample);
  if (!wet.length) return null;
  return (xz: Node<"vec2">) => {
    let depth: Node<"float"> = TSL.float(0);
    for (const source of wet) {
      if (source.smoothDepth) depth = TSL.max(depth, source.smoothDepth(xz));
      else {
        const hit = source.sample!(xz).toVar();
        depth = TSL.max(depth, hit.x.mul(hit.y));
      }
    }
    return TSL.smoothstep(0, SNOW_WATER_DEPTH, depth).oneMinus();
  };
}

async function prepareDepthMask(bounds: readonly [number, number, number, number], spacing: number,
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
  const uvAt = (point: Node<"vec2">) => point.sub(TSL.vec2(minX, minZ)).div(TSL.vec2(...span)).toVar();
  const inside = (uv: Node<"vec2">) => uv.x.greaterThanEqual(0).and(uv.x.lessThan(1)).and(uv.y.greaterThanEqual(0)).and(uv.y.lessThan(1));
  const nearest = (point: Node<"vec2">) => {
    const uv = uvAt(point);
    const cell = TSL.ivec2(TSL.floor(uv.mul(TSL.vec2(width, height))).clamp(TSL.vec2(0), TSL.vec2(width - 1, height - 1))).toVar();
    const depth = waterScalar(read, cell.y.mul(width).add(cell.x)).toVar();
    return TSL.vec2(depth, TSL.float(inside(uv).and(depth.greaterThan(0))));
  };
  const smoothDepth = TSL.Fn(([point]: [Node<"vec2">]) => {
    const uv = uvAt(point);
    const depth = TSL.float(0).toVar();
    TSL.If(inside(uv), () => {
      const last = TSL.vec2(width - 1, height - 1);
      const grid = uv.mul(TSL.vec2(width, height)).sub(0.5).clamp(TSL.vec2(0), last).toVar();
      const lo = TSL.ivec2(TSL.floor(grid)), hi = TSL.ivec2(TSL.min(TSL.vec2(lo).add(1), last));
      const f = TSL.fract(grid);
      const at = (x: Node<"int">, z: Node<"int">) => waterScalar(read, z.mul(width).add(x));
      depth.assign(TSL.mix(TSL.mix(at(lo.x, lo.y), at(hi.x, lo.y), f.x), TSL.mix(at(lo.x, hi.y), at(hi.x, hi.y), f.x), f.y));
    });
    return depth;
  });
  // The CPU height probe reuses the raster so its four samples match the vertex shader even at clipped banks.
  const depthAt = (x: number, z: number) => {
    const u = (x - minX) / span[0], v = (z - minZ) / span[1];
    if (u < 0 || u >= 1 || v < 0 || v >= 1) return 0;
    const gx = Math.max(0, Math.min(width - 1, u * width - 0.5)), gz = Math.max(0, Math.min(height - 1, v * height - 0.5));
    const x0 = Math.floor(gx), x1 = Math.min(x0 + 1, width - 1);
    const z0 = Math.floor(gz), z1 = Math.min(z0 + 1, height - 1);
    const fx = gx - x0, fz = gz - z0;
    const row = (iz: number) => pixels[iz * width + x0]! * (1 - fx) + pixels[iz * width + x1]! * fx;
    return row(z0) * (1 - fz) + row(z1) * fz;
  };
  return { sample: nearest, smoothDepth, depthAt };
}

export async function prepareLocalWaterEffect(bounds: readonly [number, number, number, number], spacing: number,
  sample: (x: number, z: number) => { depth: number } | null, caustics: boolean, work: CooperativeWork, pool: WaterDataPool,
  prepareShore?: (atlas: TerrainWaterAtlas) => Promise<NonNullable<TerrainWaterEffect["shore"]>>,
): Promise<TerrainWaterEffect & { dispose(): void }> {
  const atlas = new TerrainWaterAtlas(pool);
  const mask = await prepareDepthMask(bounds, spacing, sample, atlas, work);
  const shore = await prepareShore?.(atlas);
  await atlas.prepare(work);
  return { caustics, ...mask, ...(shore ? { shore } : {}), dispose: () => atlas.dispose() };
}

/** x ocean wetness, y caustics, z shore wetness, w shore wave foam (render/materials/waterLighting.ts). */
export function terrainWaterLighting(sources: readonly TerrainWaterEffect[], effects: TerrainWaterEffects, point: Node<"vec3">) {
  return TSL.Fn(() => {
    const oceanWetness = TSL.float(0).toVar();
    const shoreWetness = TSL.float(0).toVar();
    const caustics = TSL.float(0).toVar();
    const foam = TSL.float(0).toVar();
    TSL.If(effects.enabled, () => {
      for (const source of sources) {
        const band = TSL.float(SWASH_OUTSIDE).toVar();
        if (source.shore) {
          const shore = source.shore(point).toVar();
          shoreWetness.assign(TSL.max(shoreWetness, shore.x));
          band.assign(shore.y);
        }
        if (source.sample && (source.caustics || source.ocean)) {
          const sample = source.sample;
          const hit = sample(point.xz).toVar();
          const underWater = TSL.If(hit.y.greaterThan(0.5), () => {
            if (source.ocean) {
              const swashBand = source.swash ? TSL.smoothstep(0.018, 0.085, hit.x) : TSL.float(1);
              oceanWetness.assign(TSL.max(oceanWetness, TSL.smoothstep(0.05, 1.45, hit.x).oneMinus().mul(swashBand)));
            }
            if (source.caustics) {
              const light = TSL.smoothstep(0.035, 0.22, hit.x).mul(TSL.exp(hit.x.mul(-0.48)))
                .mul(causticRidge(point, effects.time, source.sway?.(point.xz) ?? null));
              caustics.assign(TSL.max(caustics, source.calm ? light.mul(source.calm) : light));
            }
            if (source.ocean) band.assign(hit.x.negate());
          });
          if (source.ocean) underWater.ElseIf(hit.x.greaterThan(-1.4), () => {
            if (!source.swash) {
              const adjacent = TSL.max(TSL.max(sample(point.xz.add(TSL.vec2(0.6, 0))).y, sample(point.xz.sub(TSL.vec2(0.6, 0))).y),
                TSL.max(sample(point.xz.add(TSL.vec2(0, 0.6))).y, sample(point.xz.sub(TSL.vec2(0, 0.6))).y));
              oceanWetness.assign(TSL.max(oceanWetness, adjacent.mul(0.44)));
            }
            // Above the sea the band climbs in height; a dry pit below sea level stays outside it.
            TSL.If(hit.x.lessThanEqual(0), () => { band.assign(hit.x.negate().div(SWASH_BAND_HEIGHT)); });
          });
        }
        if (source.swash) {
          const swash = source.swash;
          TSL.If(band.lessThan(1.5), () => {
            const wave = swash(point, band);
            const ground = (source.calm ? wave.mul(source.calm) : wave).toVar();
            shoreWetness.assign(TSL.max(shoreWetness, ground.x));
            foam.assign(TSL.max(foam, ground.y));
          });
        }
      }
    });
    return TSL.vec4(oceanWetness, caustics.mul(effects.sun), shoreWetness, foam);
  })();
}

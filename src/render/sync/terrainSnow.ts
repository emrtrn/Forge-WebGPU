import { localWeather } from "../../engine/terrain/terrainWeatherPaint.ts";
import { DataUtils } from "three/webgpu";
import { LAYER_WEATHER_DEFAULTS } from "../../engine/environment/layerWeather.ts";
import { roadSnowOffset, sampleSnowSurface } from "../../engine/environment/snowSurface.ts";
import type { SnowTrackMap } from "../../engine/environment/snowTrackMap.ts";
import { snowTrackReader, snowWear } from "../../engine/environment/snowTraffic.ts";
import type { SnowUse, SnowUseProfile } from "../../engine/terrain/snowUse.ts";
import { terrainSnowSlope } from "../../engine/environment/terrainSnow.ts";
import { TERRAIN_RENDER_LAYERS, TERRAIN_WEIGHT_BLOCKS } from "../../engine/terrain/terrainRenderData.ts";
import type { TerrainDrawnNode } from "../../engine/terrain/terrainVisualHeight.ts";
import type { SurfaceCoverInput } from "../materials/surfaceCover.ts";
import type { TerrainLayerInput } from "../resources/terrains.ts";

interface SnowGrid {
  readonly width: number;
  readonly height: number;
  readonly spacing: number;
  readonly normals: Uint16Array;
  readonly weights: Uint8Array;
  readonly weatherPaint?: Uint8Array | undefined;
  readonly normalStride: number;
}

function bilinear(x: number, z: number, grid: SnowGrid, at: (index: number) => number): number {
  const sx = Math.max(0, Math.min(grid.width - 1, x));
  const sz = Math.max(0, Math.min(grid.height - 1, z));
  const x0 = Math.floor(sx), x1 = Math.min(grid.width - 1, x0 + 1);
  const z0 = Math.floor(sz), z1 = Math.min(grid.height - 1, z0 + 1);
  const fx = sx - x0, fz = sz - z0;
  const a = at(z0 * grid.width + x0), b = at(z0 * grid.width + x1);
  const c = at(z1 * grid.width + x0), d = at(z1 * grid.width + x1);
  const top = a + (b - a) * fx;
  return top + (c + (d - c) * fx - top) * fz;
}

export interface TerrainSnowSampling {
  readonly tracks?: SnowTrackMap | null | undefined;
  readonly profiles?: readonly SnowUseProfile[] | undefined;
  readonly water?: readonly { depthAt?: (x: number, z: number) => number }[];
  readonly origin: readonly [number, number, number];
  readonly tile: Omit<SnowGrid, "normalStride">;
  readonly far: Omit<SnowGrid, "normalStride">;
  readonly tileSlot: (x: number, z: number) => number;
  readonly layers: readonly TerrainLayerInput[];
  readonly cover: SurfaceCoverInput;
}

/** The height probe's CPU sampler reads the same packed normals and paint as the vertex shader. */
export function terrainSnowSample(input: TerrainSnowSampling) {
  const tile = { ...input.tile, normalStride: 2 };
  const far = { ...input.far, normalStride: 4 };
  const acceptance = input.layers.slice(0, TERRAIN_RENDER_LAYERS).map((layer) => layer.weather?.snowAccept ?? LAYER_WEATHER_DEFAULTS.snowAccept);
  const [ox, oy, oz] = input.origin;
  const { snowCoverage, snowDepth } = input.cover.state;
  const state = { snowCoverage, snowDepth };
  const wear = snowTrackReader();
  const weather = snowWear(input.cover.state, input.cover.settings);
  const cache = new Map<string, { rise: number; lift: number; snowAccept: number }>();
  return (node: TerrainDrawnNode, x: number, y: number, z: number, lift = 0, mask = 0, bank = 0, use?: SnowUse, pattern = mask) => {
    const slot = node.tile ? input.tileSlot(node.tile.x, node.tile.z) : -1;
    const key = `${slot}/${x}/${y}/${z}/${lift}/${mask}/${bank}/${pattern}`;
    const cached = cache.get(key);
    if (cached !== undefined) return cached;
    const grid = slot < 0 ? far : tile;
    const count = grid.width * grid.height;
    const tileSize = (tile.width - 1) * tile.spacing;
    const gx = (x - (node.tile?.x ?? 0) * tileSize) / grid.spacing;
    const gz = (z - (node.tile?.z ?? 0) * tileSize) / grid.spacing;
    const normalsStart = Math.max(0, slot) * count * grid.normalStride;
    const normal = (sx: number, sz: number, component: number): number => bilinear(sx, sz, grid,
      (i) => DataUtils.fromHalfFloat(grid.normals[normalsStart + i * grid.normalStride + component]!));
    const edge = slot >= 0 ? Math.min(gx, gz, tile.width - 1 - gx, tile.height - 1 - gz) : 0;
    const { normalY, hollow } = terrainSnowSlope(gx, gz, edge, grid.spacing, (sx, sz) => [normal(sx, sz, 0), normal(sx, sz, 1)]);
    let weighted = 0, total = 0;
    for (const [layer, share] of acceptance.entries()) {
      const block = Math.max(0, slot) * TERRAIN_WEIGHT_BLOCKS + Math.floor(layer / 4);
      const channel = layer % 4;
      const weight = bilinear(gx, gz, grid, (i) => grid.weights[(block * count + i) * 4 + channel]! / 255);
      total += weight;
      weighted += weight * share;
    }
    const position = [ox + x, oy + y + lift, oz + z] as const;
    const accepted = total > 0.0001 ? weighted / total : acceptance[0] ?? 1;
    const snowAccept = accepted + (1 - accepted) * mask;
    let waterDepth = 0;
    for (const source of input.water ?? []) waterDepth = Math.max(waterDepth, source.depthAt?.(position[0], position[2]) ?? 0);
    const local = localWeather(state, grid.weatherPaint, grid.width, grid.height, gx, gz, Math.max(0, slot), slot >= 0);
    const { depth } = sampleSnowSurface(local, input.cover.settings, {
      position, normalY: normalY + (1 - normalY) * mask, hollow: hollow * (1 - mask), snowAccept, waterDepth, road: pattern,
    });
    // The captured grid already includes camera fade in traffic. The frame
    // is fixed by x/z for the lifetime of this probe.
    const rise = use && weather.amount ? wear(input.tracks, depth, use, input.profiles?.[use.profile], position[0], position[2], weather) : depth;
    const sample = { rise, lift: roadSnowOffset(lift, rise, bank), snowAccept };
    cache.set(key, sample);
    return sample;
  };
}

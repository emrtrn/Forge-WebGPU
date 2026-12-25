import type { Vec3 } from "../../../core/index.ts";
import { normalizeFoliageTypeParams } from "../../foliage/foliageTypeParams.ts";
import { FoliageTerrainStore, worldTerrainFoliageSurface } from "../../foliage/proceduralFoliage.ts";
import { createFlatTerrainTile } from "../../terrain/terrainTypes.ts";
import { TerrainTileMap } from "../../terrain/terrainHeightQuery.ts";
import { finishWork } from "../../work/cooperativeWork.ts";
import { buildRiverWaterRibbon } from "../riverRibbon.ts";
import { resolveLakeEcosystemAround } from "./lakeEcosystemRules.ts";
import { riverEcosystemRules, type RiverEcosystemInput, type RiverEcosystemLayerInput } from "./riverEcosystemRules.ts";
import { riverHabitatSetSteps } from "./riverHabitatSet.ts";
import { resolveRiverReaches, type RiverReach } from "./riverReaches.ts";
import { riverReportSteps } from "./riverReport.ts";

export const origin: Vec3 = [0, 0, 0];
export const line = (x: number) => 16 + 5 * Math.sin(x * Math.PI / 48);
export const bed = (x: number, z: number) => (Math.abs(z - line(x)) - 3) / 5;

export function habitat(xs: number[], path: (x: number) => number, groundAt: typeof bed) {
  const points = xs.map((x, i) => ({ id: String(i), position: [x, 0, path(x)] as Vec3, width: 5, falloff: 0 }));
  const ribbon = buildRiverWaterRibbon({
    id: "brook", smooth: false, points,
    segments: points.slice(1).map(({ id }, i) => ({ id: "s" + id, startPointId: String(i), endPointId: id })),
  }, { surfaceLevel: 0, widthScale: 1, sampleSpacing: 1, heightAt: groundAt });
  return finishWork(riverHabitatSetSteps({ ribbon, origin, groundAt, body: "brook", terrain: "land", version: 1 }));
}

export const set = habitat(Array.from({ length: 33 }, (_, i) => i * 4 - 16), line, bed);
export function landOf(water: typeof set) {
  const land = worldTerrainFoliageSurface({ origin, spacing: 1, tileQuads: 128, tilesX: 1, tilesZ: 1, layers: [] },
    new TerrainTileMap(), new Map([["brook", water]]));
  land.heightAt = bed;
  land.normalAt = () => [0, 1, 0];
  return land;
}
export const surface = landOf(set);
export const point = (x: number) => ({ x, z: line(x) });
export const reach: RiverReach = { id: "middle", enabled: true, from: point(32), to: point(64), side: "both" };
export const ecosystem = { enabled: true, seed: 17, bankWidth: 5, reachBlend: 12, density: { bankPlants: 0.8 },
  layerDensity: [{ layer: "grass", multiplier: 1.25 }] };
const off = { enabled: false, min: 0, max: 0, falloff: 0 };
export const grass: RiverEcosystemLayerInput = {
  id: "grass", zone: "bank", foliageType: "grass", density: 1, distance: off, depth: off,
  cluster: { enabled: false, spacing: 1, radius: 1 }, slope: { min: 0, max: 90, falloff: 0 },
  noise: { amount: 0, scale: 1 }, edgeScale: 0.7,
};
export const tree = { ...grass, id: "tree", stand: "grove", keepClear: true,
  cluster: { enabled: true, spacing: 3, radius: 1.5, centre: true } };
export const layers = [
  tree, { ...tree, id: "willow" }, { ...grass, id: "roots", attachToStand: "grove" },
  { ...grass, id: "rocks", cluster: { ...tree.cluster, spacing: 6, radius: 3, packing: 0.75 },
    around: { layer: "tree", inner: 0.5, outer: 0 } },
  { ...grass, id: "moss", around: { layer: "rocks", inner: 0.2, outer: 2 } }, grass,
];
export const type = { ...normalizeFoliageTypeParams({ randomYaw: true }), footprint: Array(16).fill(0.4) };

export function fixtureReport(options: Partial<RiverEcosystemInput> = {}, profile = [grass],
  store = new FoliageTerrainStore(), collision = false, wall = false) {
  const def = { origin, spacing: 1, tileQuads: 128, tilesX: 1, tilesZ: 1, layers: [] };
  const tile = createFlatTerrainTile(def, 0, 0);
  for (let i = 0; i < tile.heights.length; i++) tile.heights[i] = bed(i % tile.size, Math.floor(i / tile.size));
  store.setTerrain("land", def);
  store.setTile("land", tile);
  store.setWater("brook", set);
  if (wall) store.setObstacles("brook", new Float32Array([8, 23, 1, 0, 3, 2, 0]));
  const typeOf = () => ({ ...type, footprint: [], cullEnd: 120, collision });
  const { spans, problems } = resolveRiverReaches(set, options.reaches ?? [], options.reachBlend);
  const result = riverEcosystemRules("brook", { ...ecosystem, ...options }, profile, spans, undefined, { water: set, typeOf });
  const resolved = resolveLakeEcosystemAround(result.rules, typeOf);
  return finishWork(riverReportSteps({
    river: "brook", seed: options.seed ?? ecosystem.seed, spans, blend: options.reachBlend ?? ecosystem.reachBlend, rules: resolved.rules, water: set,
    store, terrainId: "land", bounds: { minX: 0, minZ: 0, maxX: 128, maxZ: 128 }, typeOf,
    skipped: [...result.skipped, ...resolved.skipped], reachProblems: problems,
    lockProblems: "lockProblems" in result ? result.lockProblems : [],
  }));
}

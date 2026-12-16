import {
  MAX_GEOLOGY_LANDFORMS, type GeologyGully, type GeologyLandform, type TerrainGeology, type TerrainGeologySelection,
} from "../terrain/terrainGeology.ts";
import { briefProtectionSources, createBriefTerrain, LAKE_TRANSITION, WATER_BANK, WATER_BED_MARGIN, type BriefTerrain } from "./briefTerrain.ts";
import { sourceDistance, type DistanceSource } from "./field.ts";
import { benchBox, benchFootprint, benchOffset, planBenches, prepareBench, type SampledBench } from "./geologyBench.ts";
import { planDrainage } from "./geologyDrainage.ts";
import { createRegionalErosion } from "./geologyErosion.ts";
import { createLandformBuckets, nearestGully, type Segment } from "./geologyFootprints.ts";
import { CLEARANCE_FADE, smoothstep, type Bounds, type Height, type LandformPlanning } from "./geologyLandformMath.ts";
import { geologyCharacter, type GeologyProfile } from "./geologyProfile.ts";
import { COAST_ROCK_REACH } from "./geologyCoast.ts";
import { createCharacterSampler } from "./geologyRegions.ts";
import { oceanLandDistance } from "./island.ts";
import { fbm } from "./noise.ts";
import { briefWorldBounds, type WorldBrief } from "./worldBrief.ts";

/** Legs of a line measured together: short enough that its box lies close to it. */
const CLEARANCE_LEGS = 6;

interface ClearancePart { source: DistanceSource; margin: number; minX: number; minZ: number; maxX: number; maxZ: number }

/** A source cut into parts, each with the box its margin reaches. */
function clearanceParts(source: DistanceSource, margin: number): ClearancePart[] {
  const part = (piece: DistanceSource, points: readonly (readonly [number, number])[], radius: number): ClearancePart => {
    const reach = radius + margin, xs = points.map(([x]) => x), zs = points.map(([, z]) => z);
    return { source: piece, margin, minX: Math.min(...xs) - reach, minZ: Math.min(...zs) - reach, maxX: Math.max(...xs) + reach, maxZ: Math.max(...zs) + reach };
  };
  if (source.kind === "point") return [part(source, [source.position], source.radius ?? 0)];
  if (source.kind === "polygon") return [part(source, source.polygon, 0)];
  const { points, radii } = source;
  const parts: ClearancePart[] = [];
  for (let from = 0; from === 0 || from < points.length - 1; from += CLEARANCE_LEGS) {
    const piece = points.slice(from, from + CLEARANCE_LEGS + 1), widths = radii?.slice(from, from + CLEARANCE_LEGS + 1);
    if (piece.length) parts.push(part({ kind: "polyline", points: piece, ...(widths ? { radii: widths } : {}) }, piece, Math.max(0, ...(widths ?? []))));
  }
  return parts;
}

export function createClearance(brief: WorldBrief, terrain: BriefTerrain, { min, max }: Bounds): Height {
  const { settlements, pads, roads, water, valleyFloors } = briefProtectionSources(brief);
  const courses = new Map(terrain.courses.map((course) => [course.id, course]));
  const sources: Array<{ source: DistanceSource; margin: number }> = [
    ...settlements.map((source) => ({ source, margin: 8 })),
    ...pads.map(({ source, falloff }) => ({ source, margin: falloff })),
    ...roads.map((source) => ({ source, margin: 10 })),
    ...water.map((source, index) => {
      if (source.kind !== "polyline") return { source, margin: LAKE_TRANSITION + 4 };
      const entry = brief.water[index]!;
      return {
        source: { ...source, points: courses.get(entry.id)?.points ?? source.points },
        margin: (entry.width ?? 0) / 2 + WATER_BED_MARGIN + WATER_BANK + 4,
      };
    }),
    ...valleyFloors.map((source) => ({ source, margin: 6 })),
  ];
  const { ocean } = terrain;
  const parts = sources.flatMap(({ source, margin }) => clearanceParts(source, margin));
  // Neighbouring points mostly share their nearest part: measured first, it rules the others out.
  let nearest = 0;
  return (x, z) => {
    let distance = Math.min(x - min[0], max[0] - x, z - min[1], max[1] - z) - 16;
    if (ocean) distance = Math.min(distance, oceanLandDistance(ocean, x, z) - 8);
    if (ocean && terrain.coastRockMask) distance = Math.min(distance, ocean.distance(x, z) - COAST_ROCK_REACH - 8);
    const first = nearest;
    for (let i = -1; i < parts.length; i += 1) {
      const part = parts[i < 0 ? first : i];
      if (!part || i === first) continue;
      if (i >= 0) {
        // Outside its box a part is at least as far as the box; the slack covers rounding.
        const dx = Math.max(part.minX - x, x - part.maxX, 0), dz = Math.max(part.minZ - z, z - part.maxZ, 0);
        const limit = Math.max(0, distance) + 1e-6;
        if (dx * dx + dz * dz > limit * limit) continue;
      }
      const to = sourceDistance(x, z, part.source) - part.margin;
      if (to >= distance) continue;
      distance = to;
      if (i >= 0) nearest = i;
    }
    return distance;
  };
}

function gullyOffset(lines: readonly Segment[], x: number, z: number, seed: number): number {
  const { closest, width, depth } = nearestGully(lines, x, z);
  if (depth === 0 || closest >= width * width) return 0;
  const narrowed = width * (1 - 0.25 * Math.max(0, fbm(x / 18, z / 18, 3, seed + 227)));
  const r2 = closest / (narrowed * narrowed);
  return r2 < 1 ? -depth * (1 - r2) ** 2 : 0;
}

function createLandformHeight(
  height: Height, bounds: Bounds, clearance: Height, seed: number,
  benches: readonly SampledBench[], gullies: readonly GeologyGully[], ox: number, oz: number,
): Height {
  const footprintsAt = createLandformBuckets(bounds, benches, gullies, ox, oz);
  if (!footprintsAt) return height;
  return (worldX, worldZ) => {
    const h = height(worldX, worldZ);
    const x = worldX - ox, z = worldZ - oz;
    const footprints = footprintsAt(x, z);
    if (!footprints) return h;
    const distance = clearance(worldX, worldZ);
    if (distance <= 0) return h;
    let bench = 0, gully = 0;
    for (let i = 0; i < footprints.length; i += 1) {
      const shape = footprints[i]!;
      if (Array.isArray(shape)) gully = Math.min(gully, gullyOffset(shape, x, z, seed));
      else bench += benchOffset(shape, x, z, h, seed);
    }
    return h + (bench + gully) * smoothstep(distance / CLEARANCE_FADE);
  };
}

export function planGeologyLandforms(
  brief: WorldBrief, terrain: BriefTerrain, profile: GeologyProfile, selection: TerrainGeologySelection, seed: number,
): GeologyLandform[] {
  if (selection.generatorVersion < 2) return [];
  const params = geologyCharacter(profile, selection.character).landforms;
  if (!params) throw new Error(`geology generator ${selection.generatorVersion} requires landforms in profile ${selection.profile} for ${selection.character}`);
  const bounds = briefWorldBounds(brief);
  const clearance = createClearance(brief, terrain, bounds);
  const plan: LandformPlanning = { height: terrain.height, clearance, bounds, spacing: brief.terrain.spacing, seed };
  // The override scales bench frequency and the share of land eligible for dissection.
  const scale = selection.density === undefined ? 1 : selection.density / 0.5;
  const local = createCharacterSampler(profile, selection, bounds, terrain);
  const scaled = <P extends { density: number }>(at: (x: number, z: number) => P) => (x: number, z: number) => {
    const settings = at(x, z);
    return { profile: settings, density: Math.min(1, settings.density * scale) };
  };
  const benches = planBenches(plan, params.bench, Math.min(1, params.bench.density * scale),
    scaled(local((character) => character.landforms!.bench)));
  const height = createLandformHeight(plan.height, bounds, clearance, seed, benches, [], 0, 0);
  const gullies = planDrainage({ ...plan, height }, params.gully, Math.min(1, params.gully.density * scale),
    MAX_GEOLOGY_LANDFORMS - benches.length, scaled(local((character) => character.landforms!.gully)));
  return [...benches.map(({ bench }) => bench), ...gullies];
}

export function shapeBriefTerrain(
  brief: WorldBrief, terrain: BriefTerrain, geology: TerrainGeology | undefined, omitErosion = false,
): BriefTerrain {
  if (geology?.coast) terrain = createBriefTerrain(brief, { coast: geology.coast, ...(geology.offset ? { offset: geology.offset } : {}) });
  if (!geology || geology.selection.generatorVersion < 2 || !geology.landforms?.length) return terrain;
  const bounds = briefWorldBounds(brief);
  const clearance = createClearance(brief, terrain, bounds);
  const [ox, oz] = geology.offset ?? [0, 0];
  const heightAt = ox === 0 && oz === 0 ? terrain.height : (x: number, z: number) => terrain.height(x + ox, z + oz);
  const benches: SampledBench[] = [], gullies: GeologyGully[] = [];
  for (const form of geology.landforms) {
    if (form.kind === "bench") {
      const shape = benchFootprint(form);
      const box = benchBox(shape);
      if (box.right + ox >= bounds.min[0] && box.left + ox <= bounds.max[0]
        && box.bottom + oz >= bounds.min[1] && box.top + oz <= bounds.max[1]) benches.push(prepareBench(shape, heightAt));
    } else gullies.push(form);
  }
  const height = createLandformHeight(terrain.height, bounds, clearance, geology.seed, benches, gullies, ox, oz);
  if (geology.erosion && !omitErosion) {
    const erosion = createRegionalErosion(brief, bounds, height, clearance, geology, geology.erosion, benches, gullies);
    return { ...terrain, erosion, height: (x, z) => height(x, z) + erosion(x, z) };
  }
  return height === terrain.height ? terrain : { ...terrain, height };
}

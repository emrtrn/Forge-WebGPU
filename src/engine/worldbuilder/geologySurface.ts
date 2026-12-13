import { quantizeTerrainWeights } from "../terrain/terrainEdit.ts";
import { createGeologySampler, type GeologyCandidate, type TerrainGeology } from "../terrain/terrainGeology.ts";
import { createBriefTerrain, type BriefTerrain } from "./briefTerrain.ts";
import { briefClearings, paintWeights, PILOT_TUNING } from "./build/temporarySteps.ts";
import { createErosionPaint } from "./erosionPaint.ts";
import { geologyLattice } from "./geologyLattice.ts";
import { coverDensity, coverPaint, coverSnowLine, type GroundCover } from "./groundCover.ts";
import { COAST_ROCK_REACH, planGeologyCoast } from "./geologyCoast.ts";
import { planGeologyLandforms } from "./geologyLandforms.ts";
import { geologyCharacter, type GeologyProfile } from "./geologyProfile.ts";
import { geologyHash as hash } from "./noise.ts";
import { briefToWorld, briefWorldBounds, GROUND_VEGETATION_FACTORS, type WorldBrief } from "./worldBrief.ts";

export function planTerrainGeology(brief: WorldBrief, terrain: BriefTerrain, profile?: GeologyProfile): TerrainGeology | undefined {
  const selection = brief.geology;
  if (!selection) return undefined;
  if (profile?.version !== selection.profileVersion) throw new Error(`geology profile ${selection.profile}@${selection.profileVersion} is required`);
  if (selection.generatorVersion >= 4 && !profile.formations) throw new Error(`geology generator ${selection.generatorVersion} requires formations in profile ${selection.profile}`);
  const params = geologyCharacter(profile, selection.character);
  const coastal = selection.generatorVersion >= 5 && brief.terrain.coast && terrain.ocean &&
    (brief.terrainVersion === 3 || (selection.density ?? params.density ?? 1) > 0);
  if (coastal && !params.coast) throw new Error(`geology generator ${selection.generatorVersion} requires coast in profile ${selection.profile}`);
  const coast = coastal ? planGeologyCoast(brief, terrain, params.coast!) : undefined;
  if (coast) terrain = createBriefTerrain(brief, { coast });
  // Later versions use the same candidates and landforms as version 2.
  const seed = hash(brief.seed, 0, 0, 0x544745 + Math.min(selection.generatorVersion, 2));
  const { min, max } = briefWorldBounds(brief);
  const cellSize = Math.max(profile.cellSize, Math.ceil(Math.max(max[0] - min[0], max[1] - min[1]) / 60));
  const candidates: GeologyCandidate[] = [];
  const reserved = [
    ...brief.settlements.map((entry) => ({ center: briefToWorld(brief, entry.center), radius: entry.radius ?? 150 })),
    ...brief.landmarks.flatMap((entry) => entry.pad ? [{ center: briefToWorld(brief, entry.at), radius: Math.hypot(...entry.pad.size) / 2 + entry.pad.falloff }] : []),
  ];
  // `auto` takes its rock from landforms and models; only a fixed character adds the free-standing ellipses.
  const scattered = selection.character !== "auto";
  for (let j = Math.floor(min[1] / cellSize); scattered && j < max[1] / cellSize; j += 1) {
    for (let i = Math.floor(min[0] / cellSize); i < max[0] / cellSize; i += 1) {
      const roll = (channel: number): number => hash(seed, i, j, channel) / 2 ** 32;
      if (roll(0) >= (selection.density ?? params.density)) continue;
      const x = (i + 0.28 + 0.44 * roll(1)) * cellSize;
      const z = (j + 0.28 + 0.44 * roll(2)) * cellSize;
      const radius = params.radius * (0.75 + 0.25 * roll(3));
      const across = radius * params.aspect;
      if (across < brief.terrain.spacing || x - radius < min[0] || z - radius < min[1]
        || x + radius > max[0] || z + radius > max[1]) continue;
      if (terrain.ocean && terrain.ocean.distance(x, z) < radius + 8 + (coast ? COAST_ROCK_REACH : 0)) continue;
      const water = terrain.water(x, z), lake = terrain.lake(x, z);
      if ((water && water.distance < water.course.width / 2 + radius + 4) || (lake && lake.inside > -radius - 4)) continue;
      if (reserved.some(({ center, radius: margin }) => Math.hypot(x - center[0], z - center[1]) < margin + radius)) continue;
      const angle = selection.character === "terraced"
        ? (hash(seed, 0, 0, 5) / 2 ** 32 * 0.9 + roll(4) * 0.1) * Math.PI
        : roll(4) * 2 * Math.PI;
      candidates.push({ center: [x, z], radii: [radius, across], angle, rock: params.rock, soil: params.soil, exclusion: params.exclusion });
    }
  }
  const landforms = selection.generatorVersion >= 2 ? planGeologyLandforms(brief, terrain, profile, selection, seed) : undefined;
  const erosion = selection.generatorVersion >= 3 ? params.landforms?.erosion : undefined;
  if (selection.generatorVersion >= 3 && !erosion) {
    throw new Error(`geology generator ${selection.generatorVersion} requires erosion in profile ${selection.profile} for ${selection.character}`);
  }
  return { selection, seed, cellSize, candidates, ...(landforms ? { landforms } : {}), ...(erosion ? { erosion: { ...erosion } } : {}),
    ...(coast ? { coast } : {}) };
}

/** Shared base paint lattice. The build bakes roads and pads over these exact bytes. */
export function createGeologyPaint(
  brief: WorldBrief, terrain: BriefTerrain, cover: GroundCover | null, geology: TerrainGeology,
  { readHeight, deferErosion }: { readHeight?: (i: number, j: number) => number; deferErosion?: boolean } = {},
) {
  const { x0, z0, lastI, lastJ, spacing } = geologyLattice(brief);
  const height = readHeight ?? ((i, j) => Math.fround(terrain.height(x0 + spacing * i, z0 + spacing * j)));
  const geologyAt = createGeologySampler(geology);
  const snow: number[] = [];
  if (cover?.snow) {
    for (let j = 0; j <= 32; j += 1) {
      for (let i = 0; i <= 32; i += 1) snow.push(height(Math.round(lastI * i / 32), Math.round(lastJ * j / 32)));
    }
  }
  const paint = cover ? coverPaint(cover, brief, terrain, {
    forest: coverDensity(brief.cover?.forest), rocks: coverDensity(brief.cover?.rocks), fields: coverDensity(brief.cover?.fields),
    groundVegetation: brief.cover?.groundVegetationFactor
      ?? (brief.cover?.groundVegetation ? GROUND_VEGETATION_FACTORS[brief.cover.groundVegetation] : undefined),
    meadowBase: brief.cover?.meadowBaseFactor,
  }, {
    clearings: briefClearings(brief).map(([x, z]) => [x, z, PILOT_TUNING.clearingRadius]),
    snowLine: coverSnowLine(cover, snow), geologyAt,
  }) : paintWeights(brief, terrain, geologyAt);
  const erosion = deferErosion ? undefined : terrain.erosion;
  const erosionPaint = erosion ? createErosionPaint(cover, geology.erosion!.talus) : null;
  const rockLayer = cover ? cover.layers.findIndex(({ id }) => id === cover.roles.rock)
    : PILOT_TUNING.layers.findIndex(({ id }) => id === "rock");
  const atVertex = (i: number, j: number): Uint8Array => {
    const dx = height(Math.min(lastI, i + 1), j) - height(Math.max(0, i - 1), j);
    const dz = height(i, Math.min(lastJ, j + 1)) - height(i, Math.max(0, j - 1));
    const slope = Math.atan(Math.hypot(dx, dz) / (2 * spacing)) * 180 / Math.PI;
    const x = x0 + i * spacing, z = z0 + j * spacing;
    const weights = paint(x, z, slope, height(i, j));
    const coastRock = terrain.coastRockMask?.(x, z) ?? 0;
    if (coastRock > 0 && rockLayer >= 0) {
      for (let layer = 0; layer < weights.length; layer += 1) weights[layer] = weights[layer]! * (1 - coastRock);
      weights[rockLayer]! += coastRock;
    }
    const bytes = quantizeTerrainWeights(weights);
    if (erosionPaint) erosionPaint(bytes, erosion!(x, z), slope);
    return bytes;
  };
  const weightsAt = (x: number, z: number): number[] => {
    const gx = Math.max(0, Math.min(lastI, (x - x0) / spacing)), gz = Math.max(0, Math.min(lastJ, (z - z0) / spacing));
    const i = Math.floor(gx), j = Math.floor(gz);
    const fx = gx - i, fz = gz - j;
    const right = Math.min(lastI, i + 1), down = Math.min(lastJ, j + 1);
    const a = atVertex(i, j), b = atVertex(right, j), c = atVertex(i, down), d = atVertex(right, down);
    return Array.from(a, (w, layer) => {
      const top = (w / 255) * (1 - fx) + (b[layer]! / 255) * fx;
      const bottom = (c[layer]! / 255) * (1 - fx) + (d[layer]! / 255) * fx;
      return top * (1 - fz) + bottom * fz;
    });
  };
  return { atVertex, weightsAt };
}

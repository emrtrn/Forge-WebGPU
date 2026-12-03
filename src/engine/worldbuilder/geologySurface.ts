import { quantizeTerrainWeights } from "../terrain/terrainEdit.ts";
import { createGeologySampler, type GeologyCandidate, type TerrainGeology } from "../terrain/terrainGeology.ts";
import type { BriefTerrain } from "./briefTerrain.ts";
import { briefClearings, paintWeights, PILOT_TUNING } from "./build/temporarySteps.ts";
import { coverDensity, coverPaint, coverSnowLine, type GroundCover } from "./groundCover.ts";
import type { GeologyProfile } from "./geologyProfile.ts";
import { briefToWorld, briefWorldBounds, GROUND_VEGETATION_FACTORS, type WorldBrief } from "./worldBrief.ts";

function hash(seed: number, i: number, j: number, channel: number): number {
  let n = seed ^ Math.imul(i, 0x9e3779b1) ^ Math.imul(j, 0x85ebca77) ^ Math.imul(channel, 0xc2b2ae3d);
  n = Math.imul(n ^ (n >>> 16), 0x7feb352d);
  n = Math.imul(n ^ (n >>> 15), 0x846ca68b);
  return (n ^ (n >>> 16)) >>> 0;
}

export function planTerrainGeology(brief: WorldBrief, terrain: BriefTerrain, profile?: GeologyProfile): TerrainGeology | undefined {
  const selection = brief.geology;
  if (!selection) return undefined;
  if (profile?.version !== selection.profileVersion) throw new Error(`geology profile ${selection.profile}@${selection.profileVersion} is required`);
  const params = profile.characters[selection.character];
  const seed = hash(brief.seed, 0, 0, 0x544745 + selection.generatorVersion);
  const { min, max } = briefWorldBounds(brief);
  const cellSize = Math.max(profile.cellSize, Math.ceil(Math.max(max[0] - min[0], max[1] - min[1]) / 60));
  const candidates: GeologyCandidate[] = [];
  const reserved = [
    ...brief.settlements.map((entry) => ({ center: briefToWorld(brief, entry.center), radius: entry.radius ?? 150 })),
    ...brief.landmarks.flatMap((entry) => entry.pad ? [{ center: briefToWorld(brief, entry.at), radius: Math.hypot(...entry.pad.size) / 2 + entry.pad.falloff }] : []),
  ];
  for (let j = Math.floor(min[1] / cellSize); j < max[1] / cellSize; j += 1) {
    for (let i = Math.floor(min[0] / cellSize); i < max[0] / cellSize; i += 1) {
      const roll = (channel: number): number => hash(seed, i, j, channel) / 2 ** 32;
      if (roll(0) >= (selection.density ?? params.density)) continue;
      const x = (i + 0.28 + 0.44 * roll(1)) * cellSize;
      const z = (j + 0.28 + 0.44 * roll(2)) * cellSize;
      const radius = params.radius * (0.75 + 0.25 * roll(3));
      const across = radius * params.aspect;
      if (across < brief.terrain.spacing || x - radius < min[0] || z - radius < min[1]
        || x + radius > max[0] || z + radius > max[1]) continue;
      if (terrain.ocean && terrain.ocean.distance(x, z) < radius + 8) continue;
      const water = terrain.water(x, z), lake = terrain.lake(x, z);
      if ((water && water.distance < water.course.width / 2 + radius + 4) || (lake && lake.inside > -radius - 4)) continue;
      if (reserved.some(({ center, radius: margin }) => Math.hypot(x - center[0], z - center[1]) < margin + radius)) continue;
      const angle = selection.character === "terraced"
        ? (hash(seed, 0, 0, 5) / 2 ** 32 * 0.9 + roll(4) * 0.1) * Math.PI
        : roll(4) * 2 * Math.PI;
      candidates.push({ center: [x, z], radii: [radius, across], angle, rock: params.rock, soil: params.soil, exclusion: params.exclusion });
    }
  }
  return { selection, seed, cellSize, candidates };
}

/** Shared base paint lattice. The build bakes roads and pads over these exact bytes. */
export function createGeologyPaint(
  brief: WorldBrief, terrain: BriefTerrain, cover: GroundCover | null, geology: TerrainGeology,
  readHeight?: (i: number, j: number) => number,
) {
  const { min, max } = briefWorldBounds(brief);
  const { spacing, tileQuads } = brief.terrain;
  const span = spacing * tileQuads;
  const lastI = Math.ceil((max[0] - min[0]) / span - 1e-9) * tileQuads;
  const lastJ = Math.ceil((max[1] - min[1]) / span - 1e-9) * tileQuads;
  const x0 = -(lastI * spacing) / 2 + (min[0] + max[0]) / 2;
  const z0 = -(lastJ * spacing) / 2 + (min[1] + max[1]) / 2;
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
  const atVertex = (i: number, j: number): Uint8Array => {
    const dx = height(Math.min(lastI, i + 1), j) - height(Math.max(0, i - 1), j);
    const dz = height(i, Math.min(lastJ, j + 1)) - height(i, Math.max(0, j - 1));
    const slope = Math.atan(Math.hypot(dx, dz) / (2 * spacing)) * 180 / Math.PI;
    return quantizeTerrainWeights(paint(x0 + i * spacing, z0 + j * spacing, slope, height(i, j)));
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

// Ported from Forge WebGL engine/worldbuilder/randomWorldPreview.ts @ forge-webgl-final (04b5fb23); docs/PORT_LOG.md §2.
/**
 * Bird's-eye preview of a random world (RANDOM_WORLD_PLAN step 5): the same
 * brief the builder gets (`randomWorldBrief`) and the same ground and paint it
 * writes: macro ground and water beds, then benches, gullies, erosion and
 * geology paint, sampled on a small grid. The forest layer takes a map colour.
 * Mountains, settlements, rivers and lakes sit where the built level
 * will have them; roads follow the network's guide points (the builder routes
 * them over the ground), and streets, buildings and plants are left out.
 *
 * North is up: row 0 is the north edge. Vector positions are `[u, v]` in 0..1
 * across the map, `u` east and `v` south.
 *
 * Pure and deterministic; dependency-free.
 */
import { createBriefTerrain, naturalLandscape } from "./briefTerrain.ts";
import { coverPaint, groundCoverForTerrain, coverSnowLine, coverDensity, type CoverDensity, type GroundCover } from "./groundCover.ts";
import { randomWorldBrief, worldExtent, type RandomWorldOptions } from "./randomWorld.ts";
import type { GeologyProfile } from "./geologyProfile.ts";
import { createCoastSampler } from "./geologyCoast.ts";
import type { CoastSegmentKind } from "../terrain/terrainGeologyCoast.ts";
import { createGeologyPaint, planTerrainGeology } from "./geologySurface.ts";
import { shapeBriefTerrain } from "./geologyLandforms.ts";
import { naturalTerrainPass } from "./naturalTerrain.ts";
import type { TerrainGeology } from "../terrain/terrainGeology.ts";
import { briefToWorld, briefWorldBounds, normalizeWorldBrief, type WorldBrief } from "./worldBrief.ts";

/** Default pixels along each side. */
export const RANDOM_PREVIEW_RESOLUTION = 160;
/** Lake fill colour. */
export const PREVIEW_WATER_COLOR: readonly [number, number, number] = [62, 112, 158];
/**
 * Map colour of the forest layer, darker the denser: the preview draws no trees, and the layer's own paint (a
 * brown forest floor under them) reads as bare ground. The terrain keeps the cover's colour.
 */
const PREVIEW_FOREST_COLORS: Readonly<Record<CoverDensity, [number, number, number]>> = {
  low: [70, 108, 54], medium: [50, 85, 42], high: [34, 64, 32],
};
/** Finite-difference step for the slope, metres (as the builder's two-vertex span). */
const SLOPE_STEP = 4;

export type PreviewPoint = [number, number];

export interface RandomWorldPreview {
  /** Pixels along each side. */
  resolution: number;
  /** RGBA, `resolution`² pixels, row 0 north. */
  pixels: Uint8ClampedArray;
  /** Same paint and hillshade with the cover's own forest floor colour. */
  barePixels: Uint8ClampedArray;
  /** Ground heights at the raster's pixel centres. */
  heights: Float64Array;
  /** World side length, metres. */
  extent: number;
  settlements: Array<{ id: string; type: string; at: PreviewPoint; radius: number }>;
  landmarks: Array<{ id: string; at: PreviewPoint }>;
  roads: Array<{ id: string; roadClass: string; points: PreviewPoint[] }>;
  rivers: Array<{ id: string; points: PreviewPoint[]; width: number }>;
  lakes: Array<{ id: string; polygon: PreviewPoint[] }>;
  /** Lowest and highest sampled ground, metres. */
  heightRange: [number, number];
  /** What could not be done as asked, from the generator. */
  notes: string[];
  geology?: TerrainGeology;
  coast?: Array<{ kind: CoastSegmentKind; shore: PreviewPoint[]; strip: PreviewPoint[] }>;
}

function hexColor(value: string): [number, number, number] {
  const hex = /^#?([0-9a-f]{6})$/i.exec(value)?.[1];
  if (!hex) return [128, 128, 128];
  const n = Number.parseInt(hex, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/**
 * The preview of `options` painted with `cover`; the cover must be the one
 * `options.cover` names (the caller loads it, as the builder's caller does).
 */
export function randomWorldPreview(
  options: RandomWorldOptions,
  sourceCover: GroundCover,
  resolution = RANDOM_PREVIEW_RESOLUTION,
  profile?: GeologyProfile,
): RandomWorldPreview {
  const { brief: raw, notes } = randomWorldBrief(options, profile);
  const { brief: normalized, issues } = normalizeWorldBrief(structuredClone(raw));
  if (!normalized || issues.length) throw new Error(`random world brief is invalid: ${issues.join("; ")}`);
  const brief = normalized as WorldBrief;
  const landscape = naturalLandscape(brief);
  const base = createBriefTerrain(landscape);
  const geology = planTerrainGeology(landscape, base, profile);
  // Past 2 km a default preview pixel spans over 12 m and erosion would double its time.
  const shaped = shapeBriefTerrain(landscape, base, geology, worldExtent(options.size) > 2048);
  // Use the same relief as Create. Footprints and final paint require the seated models.
  const pass = naturalTerrainPass(brief, profile);
  const terrain = pass && geology ? pass.shape(landscape, shaped, geology) : shaped;
  const cover = groundCoverForTerrain(sourceCover, !!terrain.ocean);
  const geologyPaint = geology && createGeologyPaint(brief, terrain, cover, geology);
  const { min, max } = briefWorldBounds(brief);
  const [width, depth] = [max[0] - min[0], max[1] - min[1]];
  const n = resolution;
  const worldAt = (i: number, j: number): [number, number] => [min[0] + ((i + 0.5) / n) * width, min[1] + ((j + 0.5) / n) * depth];
  const toUv = ([x, z]: readonly [number, number]): PreviewPoint => [(x - min[0]) / width, (z - min[1]) / depth];

  const heights = new Float64Array(n * n);
  const slopes = new Float64Array(n * n);
  const gradients = new Float64Array(n * n * 2);
  let [low, high] = [Infinity, -Infinity];
  for (let j = 0; j < n; j += 1) {
    for (let i = 0; i < n; i += 1) {
      const [x, z] = worldAt(i, j);
      const h = terrain.height(x, z);
      const dx = (terrain.height(x + SLOPE_STEP, z) - h) / SLOPE_STEP;
      const dz = (terrain.height(x, z + SLOPE_STEP) - h) / SLOPE_STEP;
      const k = j * n + i;
      heights[k] = h;
      gradients[2 * k] = dx;
      gradients[2 * k + 1] = dz;
      slopes[k] = (Math.atan(Math.hypot(dx, dz)) * 180) / Math.PI;
      low = Math.min(low, h);
      high = Math.max(high, h);
    }
  }

  const densities = { forest: coverDensity(brief.cover?.forest), rocks: coverDensity(brief.cover?.rocks), fields: coverDensity(brief.cover?.fields) };
  // A random world's landmarks are natural places, so nothing keeps the ground open but the settlements.
  const paint = coverPaint(cover, brief, terrain, densities, { clearings: [], snowLine: coverSnowLine(cover, heights) });
  const colors = cover.layers.map((layer) => hexColor(layer.color));
  const forestIndex = cover.layers.findIndex(({ id }) => id === cover.roles.forest);
  const forestColor = PREVIEW_FOREST_COLORS[densities.forest];
  const pixels = new Uint8ClampedArray(n * n * 4);
  const barePixels = new Uint8ClampedArray(pixels.length);
  // Light from the north-west, a little above the horizon.
  const light = [-0.55, 0.62, -0.55];
  const lightLength = Math.hypot(light[0]!, light[1]!, light[2]!);
  for (let j = 0; j < n; j += 1) {
    for (let i = 0; i < n; i += 1) {
      const k = j * n + i;
      const [x, z] = worldAt(i, j);
      let rgb: [number, number, number];
      let bare: [number, number, number];
      const lake = terrain.lake(x, z);
      if ((terrain.ocean && terrain.ocean.distance(x, z) < 0) || (lake && lake.inside > 0)) {
        rgb = bare = [...PREVIEW_WATER_COLOR];
      } else {
        const weights = geologyPaint ? geologyPaint.weightsAt(x, z) : paint(x, z, slopes[k]!, heights[k]!);
        const total = weights.reduce((sum, w) => sum + w, 0) || 1;
        rgb = [0, 0, 0];
        bare = [0, 0, 0];
        weights.forEach((w, layer) => {
          const c = colors[layer]!;
          const map = layer === forestIndex ? forestColor : c;
          for (let channel = 0; channel < 3; channel += 1) {
            rgb[channel]! += (map[channel]! * w) / total;
            bare[channel]! += (c[channel]! * w) / total;
          }
        });
        // Hillshade: the ground's normal against the light, exaggerated so gentle hills read.
        const [dx, dz] = [gradients[2 * k]! * 2.5, gradients[2 * k + 1]! * 2.5];
        const normalLength = Math.hypot(dx, 1, dz);
        const lit = (-dx * light[0]! + light[1]! - dz * light[2]!) / (normalLength * lightLength);
        const shade = 0.55 + 0.6 * Math.max(0, lit);
        rgb = [rgb[0] * shade, rgb[1] * shade, rgb[2] * shade];
        bare = [bare[0] * shade, bare[1] * shade, bare[2] * shade];
      }
      pixels[4 * k] = rgb[0];
      pixels[4 * k + 1] = rgb[1];
      pixels[4 * k + 2] = rgb[2];
      pixels[4 * k + 3] = 255;
      barePixels[4 * k] = bare[0];
      barePixels[4 * k + 1] = bare[1];
      barePixels[4 * k + 2] = bare[2];
      barePixels[4 * k + 3] = 255;
    }
  }

  const nodes = new Map(brief.roads.nodes.map((node) => [node.id, toUv(briefToWorld(brief, node.at))]));
  const extent = worldExtent(options.size);
  const coast = geology?.coast;
  const sampler = coast && createCoastSampler(brief.seed, coast, geology?.offset);
  return {
    resolution: n,
    pixels,
    barePixels,
    heights,
    extent,
    settlements: brief.settlements.map((settlement) => ({
      id: settlement.id,
      type: settlement.type,
      at: toUv(briefToWorld(brief, settlement.center)),
      radius: (settlement.radius ?? 150) / width,
    })),
    landmarks: brief.landmarks.map(({ id, at }) => ({ id, at: toUv(briefToWorld(brief, at)) })),
    roads: brief.roads.edges.flatMap((edge) => {
      const [from, to] = [nodes.get(edge.from), nodes.get(edge.to)];
      const guide = (edge.corridor ?? []).map((p) => toUv(briefToWorld(brief, p)));
      return from && to ? [{ id: edge.id, roadClass: edge.roadClass, points: [from, ...guide, to] }] : [];
    }),
    rivers: terrain.courses.map((course) => ({ id: course.id, points: course.points.map(toUv), width: course.width / width })),
    lakes: terrain.lakes.map((lake) => ({ id: lake.id, polygon: lake.polygon.map(toUv) })),
    heightRange: [low, high],
    notes,
    ...(geology ? { geology } : {}),
    ...(sampler && coast ? { coast: coast.segments.map(({ kind, from, to }) => {
      const steps = Math.ceil((to - from) / 4);
      const along = Array.from({ length: steps + 1 }, (_, i) => from + (to - from) * (i / steps));
      return { kind, shore: along.map((s) => toUv(sampler.shore(s))), strip: along.map((s) => toUv(sampler.shore(s, 6))) };
    }) } : {}),
  };
}

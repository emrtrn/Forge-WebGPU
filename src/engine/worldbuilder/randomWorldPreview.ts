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
import { createBriefTerrain, naturalLandscape, type BriefTerrain } from "./briefTerrain.ts";
import { coverPaint, groundCoverForTerrain, coverSnowLine, coverDensity, type CoverDensity, type GroundCover } from "./groundCover.ts";
import { randomWorldBrief, worldExtent, type RandomWorldOptions } from "./randomWorld.ts";
import type { SampledBench } from "./geologyBench.ts";
import type { GeologyProfile } from "./geologyProfile.ts";
import { createGeologyPaint, planTerrainGeology } from "./geologySurface.ts";
import { shapeBriefTerrain } from "./geologyLandforms.ts";
import { geologyLattice } from "./geologyLattice.ts";
import { naturalTerrainPass } from "./naturalTerrain.ts";
import type { TerrainGeology } from "../terrain/terrainGeology.ts";
import { briefToWorld, briefWorldBounds, normalizeWorldBrief, type WorldBrief } from "./worldBrief.ts";

/** Default pixels along each side. */
export const RANDOM_PREVIEW_RESOLUTION = 160;
const DRAFT_RESOLUTION = 80;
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
}

/** One worker keeps only its last relief, sampled for this resolution's
 * raster and paint stencil. The buffers themselves transfer to the editor. */
export interface PreviewTerrainCache {
  last?: { key: string; terrain: BriefTerrain; geology: TerrainGeology };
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
  onDraft?: (picture: RandomWorldPreview) => void,
  cache?: PreviewTerrainCache,
): RandomWorldPreview {
  const { brief: raw, notes } = randomWorldBrief(options);
  const { brief: normalized, issues } = normalizeWorldBrief(structuredClone(raw));
  if (!normalized || issues.length) throw new Error(`random world brief is invalid: ${issues.join("; ")}`);
  const brief = normalized as WorldBrief;
  const landscape = naturalLandscape(brief);
  const extent = worldExtent(options.size);
  // Compare the generated landscape, including actual lake shelves, river beds,
  // rim gates and geology density. Paint and rock models do not shape it.
  const key = cache && brief.geology
    ? JSON.stringify([{ ...landscape, cover: undefined, rockFamily: undefined }, profile, resolution])
    : undefined;
  if (cache?.last && cache.last.key === key) {
    const { terrain, geology } = cache.last;
    return paintPreview(brief, notes, extent, terrain, sourceCover, resolution, geology);
  }
  if (cache) delete cache.last;
  const base = createBriefTerrain(landscape);
  // Share the layout and water beds. The small raster can be transferred while
  // the worker computes the full drainage grid and geological surface.
  if (onDraft && brief.geology) {
    onDraft(paintPreview(brief, notes, extent, base, sourceCover, Math.min(resolution, DRAFT_RESOLUTION)));
  }
  const prepared: SampledBench[] = [];
  const geology = planTerrainGeology(landscape, base, profile, prepared);
  // Past 2 km a default preview pixel spans over 12 m and erosion would double its time.
  const shaped = shapeBriefTerrain(landscape, base, geology, extent > 2048, prepared);
  // Use the same relief as Create. Footprints and final paint require the seated models.
  const pass = naturalTerrainPass(brief, profile);
  const terrain = pass && geology ? pass.shape(landscape, shaped, geology, previewSamples(brief, resolution)) : shaped;
  if (cache && key && geology) cache.last = { key, terrain, geology };
  return paintPreview(brief, notes, extent, terrain, sourceCover, resolution, geology);
}

// Cover changes may enable snow. Include the snow-line lattice on the first
// request too. The four paint vertices and their axial slope neighbours fit
// in a 4 x 4 box around the lower vertex of each pixel.
function previewSamples(brief: WorldBrief, n: number) {
  const { x0, z0, lastI, lastJ, spacing } = geologyLattice(brief);
  const worldAt = previewCoordinates(brief, n);
  return (mark: (x: number, z: number) => void) => {
    for (let j = 0; j <= 32; j++) for (let i = 0; i <= 32; i++)
      mark(x0 + spacing * Math.round(lastI * i / 32), z0 + spacing * Math.round(lastJ * j / 32));
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const [x, z] = worldAt(i, j);
      mark(x, z);
      mark(x + SLOPE_STEP, z);
      mark(x, z + SLOPE_STEP);
      const a = Math.floor((x - x0) / spacing), b = Math.floor((z - z0) / spacing);
      for (let row = b - 1; row <= b + 2; row++) for (let col = a - 1; col <= a + 2; col++) {
        if ((row === b || row === b + 1) || (col === a || col === a + 1))
          mark(x0 + spacing * col, z0 + spacing * row);
      }
    }
  };
}

function previewCoordinates(brief: WorldBrief, n: number) {
  const { min, max } = briefWorldBounds(brief);
  return (i: number, j: number): [number, number] =>
    [min[0] + ((i + 0.5) / n) * (max[0] - min[0]), min[1] + ((j + 0.5) / n) * (max[1] - min[1])];
}

// The four paint vertices of a pixel share height samples. Keep only five
// lattice rows, even for a 16 km map. Match the build's float32 rounding.
function previewHeightReader(brief: WorldBrief, terrain: BriefTerrain) {
  const { x0, z0, lastI, spacing } = geologyLattice(brief);
  const width = lastI + 1;
  const values = new Float32Array(5 * width);
  const rows = new Int32Array(values.length).fill(-1);
  return (i: number, j: number): number => {
    const slot = (j % 5) * width + i;
    if (rows[slot] !== j) {
      values[slot] = terrain.height(x0 + spacing * i, z0 + spacing * j);
      rows[slot] = j;
    }
    return values[slot]!;
  };
}

function paintPreview(
  brief: WorldBrief, notes: string[], extent: number, terrain: BriefTerrain,
  sourceCover: GroundCover, resolution: number, geology?: TerrainGeology,
): RandomWorldPreview {
  const cover = groundCoverForTerrain(sourceCover, !!terrain.ocean);
  const geologyPaint = geology && createGeologyPaint(brief, terrain, cover, geology, {
    readHeight: previewHeightReader(brief, terrain),
  });
  const { min, max } = briefWorldBounds(brief);
  const [width, depth] = [max[0] - min[0], max[1] - min[1]];
  const n = resolution;
  const worldAt = previewCoordinates(brief, n);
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
  };
}

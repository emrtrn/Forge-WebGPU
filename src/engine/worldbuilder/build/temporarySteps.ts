// Ported from Forge WebGL tools/world/worldBriefTemporarySteps.ts @ forge-webgl-final (04b5fb23); docs/PORT_LOG.md §2.
/**
 * Temporary steps of `world:brief` (docs/world-builder/WORLD_BRIEF.md): the
 * pilot's paint, plant rules, rock scatter and yard fence. Pilot step 3 turns
 * each into a World Builder step; the terrain and the water beds already moved
 * to `engine/worldbuilder/briefTerrain.ts` (step 3a). They read any brief, but
 * their numbers (`PILOT_TUNING`: paint layers, plant rules, rock counts, the
 * fence) are the pilot's until they move to the region profile (steps 3c–3e).
 * Pure and deterministic.
 */
import type { WorldTerrainLayerDef, WorldTerrainSpline } from "../../terrain/terrainTypes.ts";
import type { BriefTerrain, WaterCourse } from "../briefTerrain.ts";
import { riverBedAt, riverDistances, WATER_BED_MARGIN } from "../riverBed.ts";
import { riverShapeAt } from "../riverShape.ts";
import { RIVER_BANK_REACH } from "../../water/riverRibbon.ts";
import { fbm } from "../noise.ts";
import type { WorldPoint } from "../normalize.ts";
import { briefToWorld, type WorldBrief } from "../worldBrief.ts";
import { oceanBeachWeight, oceanLandDistance } from "../island.ts";

export const PILOT_TUNING = {
  /** Terrain spline falloff of a water line, metres. */
  waterFalloff: 2,
  /** Lake shore paint: full this far past the shore, fading over the second, metres. */
  lakeShore: [3, 4] as const,
  meadowFade: [6, 30] as const,
  rockFade: 30,
  /** Relief worlds (`terrain.relief`): rock from this slope to full at the second, degrees. */
  rockSlope: [34, 46] as const,
  /** Relief worlds: forest from this distance beyond a settlement's reach to full at the second, metres. */
  forestFromSettlement: [50, 170] as const,
  /** Open ground around a landmark with level ground. */
  clearingRadius: 38,
  rocksOnHighGround: 90,
  rocksOnSlopes: 24,
  rocksByWater: 18,
  /** Smaller rocks are walked over: no collider. */
  rockCollisionScale: 1.4,
  rockScale: { high: [1.5, 4], slope: [1, 2.5], river: [1, 2] } as const,
  /** World XZ boxes kept free of slope rocks: the climb to the cabin. */
  rockFreeBoxes: [{ min: [-240, -240] as WorldPoint, max: [-30, -90] as WorldPoint }],
  /** A yard fence on the north and west of every `building.cabin` landmark. */
  fence: { role: "building.cabin", module: 3 },
  beach: { id: "seabed", name: "Beach Sand", color: "#e6e1d2", material: "ast_3f2071fb8ece3a2900bf21772782927d", physicalMaterial: "sand" } satisfies WorldTerrainLayerDef,
  layers: [
    { id: "meadow", name: "Meadow", color: "#6f9a4a", material: "ast_23112d5005133ab41ee14b6af7c2cf41" /* starter: lt-meadow */, physicalMaterial: "default", weather: { wetPhysicalMaterial: "soft-soil" } },
    { id: "forest", name: "Forest Floor", color: "#3f4f2c", material: "ast_2b965fe6c9e2c168ee0a2cf0ee81633b" /* starter: starter-mat-grass */, physicalMaterial: "default", weather: { wetPhysicalMaterial: "soft-soil" } },
    { id: "rock", name: "Rock", color: "#8b8a84", material: "ast_a0f2761841bb4a2c535ab90e138a4d06" /* starter: lt-rock */, physicalMaterial: "stone" },
    { id: "dirt", name: "Dirt", color: "#8a6441", material: "ast_a44f386e641435b2260732fd15a1f5df" /* starter: lt-earth */, physicalMaterial: "default", weather: { wetPhysicalMaterial: "mud" } },
    { id: "riverbed", name: "River Bed", color: "#6f6a5c", material: "ast_6a568eb7744bd026ed95c740af8767c5" /* starter: M_Sand_Dry */, physicalMaterial: "sand", weather: { wetPhysicalMaterial: "mud" } },
    // The one road layer (PRI-K1): every road class paints it; the road's surface is its mesh.
    { id: "road", name: "Road", color: "#8f877a", material: "ast_a44f386e641435b2260732fd15a1f5df" /* starter: lt-earth */, physicalMaterial: "default" },
  ] satisfies WorldTerrainLayerDef[],
  /** The pilot palette's road layer: every road paints it (PRI-K1). */
  roadLayer: "road",
  /** Settlement ground painted under every building pad, so no plant grows there; metres of easing beyond the pad. */
  padPaint: { layerId: "dirt", fade: 1.5 },
  /** Plants grow from the paint, so the road, the river and the clearing stay free of them. */
  plantRules: [
    { id: "forest-conifer-a", layerId: "forest", foliageTypeId: "wp-conifer-a-type", density: 0.0025, minWeight: 0.6, seed: 101 },
    { id: "forest-conifer-b", layerId: "forest", foliageTypeId: "wp-conifer-b-type", density: 0.002, minWeight: 0.45, seed: 102 },
    { id: "forest-conifer-c", layerId: "forest", foliageTypeId: "wp-conifer-c-type", density: 0.0015, minWeight: 0.35, seed: 106 },
    { id: "forest-bush", layerId: "forest", foliageTypeId: "wp-bush-a-type", density: 0.0015, minWeight: 0.5, seed: 103 },
    { id: "forest-bush-b", layerId: "forest", foliageTypeId: "wp-bush-b-type", density: 0.001, minWeight: 0.5, seed: 107 },
    { id: "meadow-bush", layerId: "meadow", foliageTypeId: "wp-bush-a-type", density: 0.0006, minWeight: 0.6, seed: 104 },
    { id: "meadow-grass", layerId: "meadow", foliageTypeId: "wp-grass-a-type", density: 0.02, minWeight: 0.5, seed: 105 },
  ],
};

function smoothstep(value: number): number {
  const t = Math.min(1, Math.max(0, value));
  return t * t * (3 - 2 * t);
}

/**
 * River bed paint, 0..1: under a river and its bank, and under a lake out to
 * `lakeShore[0]` past its shore, fading over `lakeShore[1]`.
 */
function wetGround(terrain: BriefTerrain, x: number, z: number): number {
  const hit = terrain.water(x, z);
  const river = hit && !hit.course.shape ? 1 - smoothstep((hit.distance - hit.halfBed) / 3) : 0;
  const lake = terrain.lake(x, z);
  const [reach, fade] = PILOT_TUNING.lakeShore;
  const shore = lake ? 1 - smoothstep((-lake.inside - reach) / fade) : 0;
  return Math.max(river, shore);
}

/** Landmarks with level ground, world XZ. */
export function briefClearings(brief: WorldBrief): WorldPoint[] {
  return brief.landmarks.filter((landmark) => landmark.pad).map((landmark) => briefToWorld(brief, landmark.at));
}

/**
 * Paint weights in `PILOT_TUNING.layers` order, at world XZ with the ground's
 * slope there (degrees). Valley worlds paint from the valley shape; a world
 * with relief paints rock on steep ground and forest away from settlements.
 */
export function paintWeights(
  brief: WorldBrief, terrain: BriefTerrain,
  geologyAt?: (x: number, z: number) => { readonly rock: number; readonly soil: number },
): (x: number, z: number, slopeDeg: number) => number[] {
  const tuning = PILOT_TUNING;
  const clearings = briefClearings(brief);
  const surfaceWeights = (x: number, z: number, forest: number, rock: number) => {
    const geology = geologyAt?.(x, z);
    if (geology) rock += (1 - rock) * geology.rock;
    const coast = terrain.ocean ? oceanBeachWeight(terrain.ocean, x, z) : 0;
    const bed = Math.max(wetGround(terrain, x, z), coast);
    const open = (1 - rock) * (1 - bed);
    const weights = [open * (1 - forest), open * forest, rock * (1 - bed), 0, bed - coast, 0];
    if (geology) {
      weights[3] = weights[0]! * geology.soil;
      weights[0]! -= weights[3]!;
    }
    if (terrain.ocean) weights.push(coast);
    return weights;
  };
  if (brief.terrain.relief) {
    const reach = [
      ...brief.settlements.map((settlement) => [...briefToWorld(brief, settlement.center), settlement.radius ?? 150] as const),
      ...clearings.map(([x, z]) => [x, z, tuning.clearingRadius] as const),
    ];
    const [rock0, rock1] = tuning.rockSlope;
    const [forest0, forest1] = tuning.forestFromSettlement;
    return (x, z, slopeDeg) => {
      const rock = smoothstep((slopeDeg - rock0) / (rock1 - rock0));
      const wild = reach.reduce((nearest, [cx, cz, radius]) => Math.min(nearest, Math.hypot(x - cx, z - cz) - radius), Infinity);
      const forest = smoothstep((wild + 40 * fbm(x / 90, z / 90, 3, brief.seed + 29) - forest0) / (forest1 - forest0));
      return surfaceWeights(x, z, forest, rock);
    };
  }
  return (x, z) => {
    const wobble = 10 * fbm(x / 35, z / 35, 3, brief.seed + 13);
    const position = terrain.valleyAt(x, z);
    const out = (position?.slopeDistance ?? 0) + wobble;
    const rock = position ? smoothstep((position.rockEdge + wobble) / tuning.rockFade) : 0;
    const clearing = clearings.reduce((most, [cx, cz]) =>
      Math.max(most, 1 - smoothstep((Math.hypot(x - cx, z - cz) + wobble - tuning.clearingRadius) / 12)), 0);
    const forest = smoothstep((out - tuning.meadowFade[0]) / (tuning.meadowFade[1] - tuning.meadowFade[0])) * (1 - clearing);
    return surfaceWeights(x, z, forest, rock);
  };
}

/** Cover each interval's widest bank, allowing a metre for the terrain grid. */
function ribbonWidths(course: WaterCourse): number[] {
  const { anchors, sections, shape, width } = course;
  const widths = anchors.map(() => width);
  if (!sections) return widths;
  const arc = riverDistances(course.points);
  const inlet = course.water.outlet === "ocean";
  let station = 0;
  for (let i = 0; i < anchors.length - (inlet ? 2 : 1); i++) {
    const start = arc[anchors[i]!]!, end = arc[anchors[i + 1]!]!;
    const fixedEnd = inlet && i === anchors.length - 3;
    const cover = (d: number) => {
      const s = riverBedAt(sections, d);
      // Dry gravel stands inside a shaped channel: only the whole width finds the water behind it.
      const drawn = shape && s.hold < 1 ? riverShapeAt(shape, d) : null;
      const extra = drawn ? Math.max(-drawn.leftLip, drawn.rightLip) + .5 - width
        : Math.max(s.left + s.leftBank, s.right + s.rightBank) + 1 - RIVER_BANK_REACH - width;
      if (extra <= 0) return;
      if (fixedEnd) {
        // Linear interpolation to the fixed inlet width.
        if (d < end) widths[i] = Math.max(widths[i]!, width + extra * (end - start) / (end - d));
      } else {
        widths[i] = Math.max(widths[i]!, width + extra);
        widths[i + 1] = Math.max(widths[i + 1]!, width + extra);
      }
    };
    cover(start);
    while (sections.distance[station]! < end) cover(sections.distance[station++]!);
    cover(end);
  }
  return widths;
}

/** A water line as a terrain spline at the water surface; its river actor reads it. */
export function waterSpline(course: WaterCourse): WorldTerrainSpline {
  const widths = ribbonWidths(course);
  const points = course.anchors.map((anchor, index) => ({
    id: `p${index}`,
    position: [course.points[anchor]![0], Number(course.surface[anchor]!.toFixed(3)), course.points[anchor]![1]] as [number, number, number],
    width: widths[index]!,
    falloff: PILOT_TUNING.waterFalloff,
  }));
  return {
    id: course.id,
    name: course.id.charAt(0).toUpperCase() + course.id.slice(1),
    smooth: course.water.outlet !== "ocean",
    coordinateSpace: "world",
    points,
    segments: points.slice(1).map((point, index) => ({ id: `s${index}`, startPointId: points[index]!.id, endPointId: point.id })),
  };
}

/** A small deterministic generator, so a run rebuilds the same scatter. */
export function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = Math.imul(state ^ (state >>> 15), state | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

export interface ScatterPlacement {
  /** Model row variant to pick from, or null for the role's only model. */
  role: string;
  variant: string | null;
  id: string;
  name: string;
  at: WorldPoint;
  rotationYDeg: number;
  scale: number;
  collision: boolean;
  /** Which of the variant's models, 0..1. */
  pick: number;
}

/** The yard fence: modules along the north and west of each cabin. */
export function yardFences(brief: WorldBrief): ScatterPlacement[] {
  const fences: ScatterPlacement[] = [];
  const { role, module } = PILOT_TUNING.fence;
  for (const landmark of brief.landmarks.filter((entry) => entry.role === role)) {
    const [cx, cz] = briefToWorld(brief, landmark.at);
    const prefix = brief.landmarks.filter((entry) => entry.role === role).length > 1 ? `${landmark.id}-` : "";
    for (let index = 0; index < 8; index += 1) {
      fences.push({
        role: "prop.fence", variant: null, id: `${prefix}fence-north-${index}`, name: `Fence North ${index}`,
        at: [cx - 10.5 + index * module, cz - 13], rotationYDeg: 0, scale: 1, collision: false, pick: 0,
      });
    }
    for (let index = 0; index < 7; index += 1) {
      fences.push({
        role: "prop.fence", variant: null, id: `${prefix}fence-west-${index}`, name: `Fence West ${index}`,
        at: [cx - 12, cz - 11.5 + index * module], rotationYDeg: 90, scale: 1, collision: false, pick: 0,
      });
    }
  }
  return fences;
}

/** Rocks on the high ground, the slopes and the water banks. `pick` chooses among the variant's models. */
export function scatterRocks(
  brief: WorldBrief,
  terrain: BriefTerrain,
  bounds: { min: WorldPoint; max: WorldPoint },
  /** Rock counts; the pilot's without them (a ground cover gives its own). */
  counts: { high: number; slopes: number; water: number } = {
    high: PILOT_TUNING.rocksOnHighGround, slopes: PILOT_TUNING.rocksOnSlopes, water: PILOT_TUNING.rocksByWater,
  },
): ScatterPlacement[] {
  const tuning = PILOT_TUNING;
  const random = seededRandom(brief.seed);
  const clearings = briefClearings(brief);
  const rocks: ScatterPlacement[] = [];
  const rock = (id: string, at: WorldPoint, variant: keyof typeof tuning.rockScale): void => {
    const pick = random();
    const [low, high] = tuning.rockScale[variant];
    const scale = Number((low + random() * (high - low)).toFixed(2));
    rocks.push({
      role: "prop.rock", variant, id, name: id, at, scale, collision: scale >= tuning.rockCollisionScale,
      rotationYDeg: Math.round(random() * 360), pick,
    });
  };
  const center: WorldPoint = [(bounds.min[0] + bounds.max[0]) / 2, (bounds.min[1] + bounds.max[1]) / 2];
  const half: WorldPoint = [(bounds.max[0] - bounds.min[0]) / 2, (bounds.max[1] - bounds.min[1]) / 2];
  /** Within `margin` metres of the area's edge at most. */
  const span = (axis: 0 | 1, margin: number): number => center[axis] + (random() * 2 - 1) * (half[axis] - margin);
  const inside = ([x, z]: WorldPoint, margin: number): boolean =>
    x >= bounds.min[0] + margin && x <= bounds.max[0] - margin && z >= bounds.min[1] + margin && z <= bounds.max[1] - margin;
  const offRoad = (at: WorldPoint): boolean =>
    (!terrain.ocean || oceanLandDistance(terrain.ocean, ...at) > 10)
    && clearings.every(([cx, cz]) => Math.hypot(at[0] - cx, at[1] - cz) >= tuning.clearingRadius + 6)
    && !tuning.rockFreeBoxes.some(({ min, max }) => at[0] > min[0] && at[0] < max[0] && at[1] > min[1] && at[1] < max[1]);
  for (let index = 0, tries = 0; index < counts.high && tries < 5000; tries += 1) {
    const at: WorldPoint = [span(0, 5), span(1, 5)];
    const position = terrain.valleyAt(at[0], at[1]);
    if (position && position.rockEdge > 6) rock(`rock-high-${index++}`, at, "high");
  }
  for (let index = 0, tries = 0; index < counts.slopes && tries < 5000; tries += 1) {
    const at: WorldPoint = [span(0, 5), span(1, 5)];
    const position = terrain.valleyAt(at[0], at[1]);
    if (position && position.slopeDistance > 40 && position.rockEdge < 0 && offRoad(at)) rock(`rock-slope-${index++}`, at, "slope");
  }
  // Rivers only: a lake is not a course, its shore rocks are its ecosystem's (PLE-03), so it never gets both.
  const { courses } = terrain;
  const arcs = courses.map(c => c.sections && riverDistances(c.points));
  for (let index = 0, tries = 0; courses.length && index < counts.water && tries < 5000; tries += 1) {
    const river = Math.floor(random() * courses.length);
    const course = courses[river]!;
    const at = Math.min(course.points.length - 2, Math.floor(random() * (course.points.length - 1)));
    const [a, b] = [course.points[at]!, course.points[at + 1]!];
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const sign = random() < 0.5 ? -1 : 1;
    const section = course.sections && riverBedAt(course.sections, arcs[river]![at]!);
    const halfWidth = section ? (sign < 0 ? section.left : section.right) - WATER_BED_MARGIN : course.width / 2;
    const offset = sign * (halfWidth + 0.5 + random() * 4);
    const spot: WorldPoint = [a[0] - (b[1] - a[1]) / length * offset, a[1] + (b[0] - a[0]) / length * offset];
    if (inside(spot, 10)) rock(`rock-river-${index++}`, spot, "river");
  }
  return rocks;
}

/**
 * Rock outcrops on any steep ground (from `minSlopeDeg`), away from the
 * settlements and the water: a ground cover's `rocks.outcrops`. Valleys aside,
 * the pilot's scatter only knows the valley shape.
 */
export function scatterOutcrops(
  brief: WorldBrief,
  terrain: BriefTerrain,
  bounds: { min: WorldPoint; max: WorldPoint },
  count: number,
  minSlopeDeg: number,
): ScatterPlacement[] {
  const random = seededRandom((brief.seed ^ 0x6a09e667) >>> 0);
  const settlements = brief.settlements.map((settlement) => [...briefToWorld(brief, settlement.center), (settlement.radius ?? 150) + 20] as const);
  const rocks: ScatterPlacement[] = [];
  const slopeAt = (x: number, z: number): number =>
    Math.atan(Math.hypot(terrain.height(x + 2, z) - terrain.height(x - 2, z), terrain.height(x, z + 2) - terrain.height(x, z - 2)) / 4) * 180 / Math.PI;
  for (let index = 0, tries = 0; index < count && tries < count * 60; tries += 1) {
    const at: WorldPoint = [
      bounds.min[0] + 10 + random() * (bounds.max[0] - bounds.min[0] - 20),
      bounds.min[1] + 10 + random() * (bounds.max[1] - bounds.min[1] - 20),
    ];
    const slope = slopeAt(at[0], at[1]);
    if (slope < minSlopeDeg) continue;
    if (settlements.some(([x, z, reach]) => Math.hypot(at[0] - x, at[1] - z) < reach)) continue;
    const water = terrain.water(at[0], at[1]);
    if ((water && water.distance < water.halfWidth + 12) || terrain.lake(at[0], at[1]) || (terrain.ocean && oceanLandDistance(terrain.ocean, ...at) < 32)) continue;
    const variant = slope >= minSlopeDeg + 10 ? "high" : "slope";
    const pick = random();
    const [low, high] = PILOT_TUNING.rockScale[variant];
    const scale = Number((low + random() * (high - low)).toFixed(2));
    const id = `rock-outcrop-${index++}`;
    rocks.push({
      role: "prop.rock", variant, id, name: id, at, scale, collision: scale >= PILOT_TUNING.rockCollisionScale,
      rotationYDeg: Math.round(random() * 360), pick,
    });
  }
  return rocks;
}

/**
 * Where a rock's origin sits so its downhill rim meets the ground on a slope
 * (TGE.2), metres. Level ground keeps `height`; a rock sinks at most 0.6 of its scale.
 */
export function seatedRockHeight(sampleHeight: (x: number, z: number) => number | null, [x, z]: WorldPoint, height: number, scale: number): number {
  let lowest = height;
  for (let step = 0; step < 8; step += 1) {
    const angle = step * Math.PI / 4;
    const rim = sampleHeight(x + Math.cos(angle) * scale * 0.9, z + Math.sin(angle) * scale * 0.9);
    if (rim !== null) lowest = Math.min(lowest, rim);
  }
  return Math.max(height - scale * 0.6, Math.min(height, lowest + scale * 0.15));
}

/** The rock models' half width at scale 1, with room for their longest corner. */
const ROCK_REACH = 1.4;

/** Whether a rock's middle or its rim is on blocked ground (a road or a pad with its bank). */
export function rockBlocked({ at: [x, z], scale }: Pick<ScatterPlacement, "at" | "scale">, blocked: (at: WorldPoint) => boolean): boolean {
  if (blocked([x, z])) return true;
  for (let step = 0; step < 8; step += 1) {
    const angle = step * Math.PI / 4;
    if (blocked([x + Math.cos(angle) * scale * ROCK_REACH, z + Math.sin(angle) * scale * ROCK_REACH])) return true;
  }
  return false;
}

/** Plant rules on the terrain's paint layers. */
export function plantRules(terrainId: string): Array<Record<string, unknown>> {
  return PILOT_TUNING.plantRules.map((rule) => ({
    id: rule.id, landscapeId: terrainId, layerId: rule.layerId, foliageTypeId: rule.foliageTypeId,
    density: rule.density, minWeight: rule.minWeight, seed: rule.seed,
  }));
}

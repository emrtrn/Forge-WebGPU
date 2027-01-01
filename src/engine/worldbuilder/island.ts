// Ported from Forge WebGL engine/worldbuilder/island.ts @ forge-webgl-final (04b5fb23); docs/PORT_LOG.md §2.
/** Shared, deterministic shoreline for terrain, preview and generator exclusions.
 * Positive distance is land; the terrain's relief fades out before this shore. */
import type { BriefOcean, WorldBrief } from "./worldBrief.ts";
import { metricToWorld } from "./metricFrame.ts";
import { outlineDistance, radialIslandRing, smoothShoreRing } from "./islandShape.ts";
import { firstShoreRadius } from "./islandOutline.ts";
import { fbm } from "./noise.ts";
import { shorePhase } from "../terrain/coastSampler.ts";
import { OCEAN_LIMITS } from "../water/oceanBudget.ts";

/** Whether an island's terrain fits the Ocean's preparation grid. */
export function worldOceanGridFits(nx: number, nz: number): boolean {
  return Math.max(nx, nz) <= OCEAN_LIMITS.axisCells && nx * nz <= OCEAN_LIMITS.cells;
}

export interface OceanContext {
  surfaceLevel: number;
  /** Distance to 50% dry beach paint (`ISLAND_SAND`). Absent keeps legacy paint/terrain. */
  beachWidth?: number;
  /** Keep generated roads, buildings and scatter past the entire beach transition. */
  landClearance?: number;
  headlandWeight?(x: number, z: number): number;
  distance(x: number, z: number): number;
}

/** Shared coast paint, including the legacy 18..32 m transition (midpoint 25). */
export function oceanBeachWeight(ocean: OceanContext, x: number, z: number): number {
  const scale = (ocean.beachWidth ?? 25) / 25;
  const t = Math.max(0, Math.min(1, (ocean.distance(x, z) - 18 * scale) / (14 * scale)));
  return (1 - t * t * (3 - 2 * t)) * (1 - (ocean.headlandWeight?.(x, z) ?? 0));
}

/** Safety distance is deliberately separate from the waterline used by river mouths. */
export function oceanLandDistance(ocean: OceanContext, x: number, z: number): number {
  return ocean.distance(x, z) - (ocean.landClearance ?? 0);
}

type IslandBrief = Pick<WorldBrief, "seed" | "frame" | "ocean"> & { terrain: Pick<WorldBrief["terrain"], "island"> };

/** The world-space shore ring of a saved outline or radii, corners rounded (`smoothShoreRing`);
 * the one shape distance, shore point and beach all read. Absent for the legacy seeded shoreline. */
function islandShoreRing(brief: IslandBrief, cx: number, cz: number): [number, number][] | undefined {
  const island = brief.terrain.island;
  if (island?.outline) return smoothShoreRing(island.outline.map(p => metricToWorld(p, brief.frame)));
  if (island?.radii) return radialIslandRing(cx, cz, island.radii);
  return undefined;
}

/** The rounded saved shore's ray intersection, or the legacy seeded shoreline. */
export function islandShorePoint(brief: IslandBrief, worldAngle: number): [number, number] {
  const island = brief.terrain.island!, [cx, cz] = metricToWorld(island.center, brief.frame), phase = shorePhase(brief.seed);
  const ring = islandShoreRing(brief, cx, cz);
  const r = ring ? firstShoreRadius(ring, [cx, cz], worldAngle)
    : island.radius * (1 + .07 * Math.sin(3 * worldAngle + phase) + .04 * Math.sin(5 * worldAngle - phase * 2));
  return [cx + Math.cos(worldAngle) * r, cz + Math.sin(worldAngle) * r];
}

/** A2 defaults are explicit in new briefs; existing terrain/briefs do not migrate. The shelf
 * is 2 m deep at 35 m, then falls to the offshore depth over 465 m more (steepest ~7 degrees;
 * the first version took 115 m, ~27 degrees, which read as a sudden drop). */
export const DEFAULT_OCEAN_SHORE_PROFILE = { shallowDistance: 35, shallowDepth: 2, deepDistance: 500 } as const;

/** C1 joins at the waterline, shelf and deep floor; independent of the dry ramp. */
export function oceanBedDepth(ocean: BriefOcean, shoreWidth: number, offshoreDistance: number): number {
  const s = Math.max(0, offshoreDistance), profile = ocean.shoreProfile;
  if (!profile) return ocean.offshoreDepth * (1 - Math.exp(-s / shoreWidth));
  const smooth = (v: number) => { const t = Math.max(0, Math.min(1, v)); return t * t * (3 - 2 * t); };
  if (s <= profile.shallowDistance) return profile.shallowDepth * smooth(s / profile.shallowDistance);
  return profile.shallowDepth + (ocean.offshoreDepth - profile.shallowDepth)
    * smooth((s - profile.shallowDistance) / (profile.deepDistance - profile.shallowDistance));
}

// Even-odd containment at a rounded corner needs only the edges crossing
// the query's horizontal strip. Keep insidePolygon's edge direction and
// half-open test, including points exactly on a vertex.
function shoreContains(ring: [number, number][]) {
  const strips = new Map<number, number[]>();
  const row = (z: number) => Math.floor(z / 32);
  for (let i = 0; i < ring.length; i++) {
    const a = row(ring[i]![1]), b = row(ring[(i + ring.length - 1) % ring.length]![1]);
    for (let j = Math.min(a, b); j <= Math.max(a, b); j++) {
      const indices = strips.get(j) ?? [];
      indices.push(i);
      strips.set(j, indices);
    }
  }
  return (x: number, z: number) => {
    let inside = false;
    const indices = strips.get(row(z));
    if (indices) for (const i of indices) {
      const [x0, z0] = ring[i]!, [x1, z1] = ring[i === 0 ? ring.length - 1 : i - 1]!;
      if ((z0 <= z) !== (z1 <= z) && x < x0 + ((z - z0) / (z1 - z0)) * (x1 - x0)) inside = !inside;
    }
    return inside;
  };
}

export function islandOcean(brief: IslandBrief): OceanContext | undefined {
  const { island } = brief.terrain, ocean = brief.ocean;
  if (!island || !ocean) return undefined;
  const [cx, cz] = metricToWorld(island.center, brief.frame);
  // Mix adjacent small seeds too: 11 and 12 should visibly change the coast.
  const phase = shorePhase(brief.seed);
  const ring = islandShoreRing(brief, cx, cz);
  const polygonDistance = ring ? outlineDistance(ring, cx, cz, Math.max(...ring.map(([x, z]) => Math.hypot(x - cx, z - cz))) / 16,
    shoreContains(ring)) : undefined;
  // Height, clearance and beach shaping often ask for the same point
  // consecutively. Keep the exact signed distance, including signed zero.
  let lastX = NaN, lastZ = NaN, lastDistance = NaN;
  const headland = island.headland;
  const head = headland && metricToWorld(headland.center, brief.frame);
  return {
    surfaceLevel: ocean.surfaceElevation - brief.frame.elevation,
    ...(headland && head ? { headlandWeight(x: number, z: number) {
      const t = Math.max(0, 1 - Math.hypot(x - head[0], z - head[1]) / headland.radius);
      return t * t * (3 - 2 * t);
    } } : {}),
    distance(x, z) {
      if (polygonDistance) {
        if (x === lastX && z === lastZ) return lastDistance;
        lastX = x;
        lastZ = z;
        lastDistance = polygonDistance(x, z);
        return lastDistance;
      }
      const angle = Math.atan2(z - cz, x - cx);
      const radius = island.radius * (1 + .07 * Math.sin(3 * angle + phase) + .04 * Math.sin(5 * angle - phase * 2));
      return radius - Math.hypot(x - cx, z - cz);
    },
  };
}

export function islandHeight(brief: WorldBrief, ocean: OceanContext, x: number, z: number, relief: number, d = ocean.distance(x, z)): number {
  const island = brief.terrain.island!;
  const smooth = (v: number) => { const t = Math.max(0, Math.min(1, v)); return t * t * (3 - 2 * t); };
  if (d < 0) return ocean.surfaceLevel - oceanBedDepth(brief.ocean!, island.shoreWidth, -d);
  // Only the dry ramp stretches; the submerged profile and old explicit shoreWidth stay unchanged.
  const exposure = ocean.headlandWeight?.(x, z) ?? 0;
  const dryRamp = island.shoreWidth;
  const base = island.landHeight * smooth(d / dryRamp);
  const inland = Math.max(-island.landHeight * .5, relief);
  // Family mountains already taper towards the water. Avoid concentrating
  // their rise in a second steep ramp immediately behind the beach.
  const form = island.reliefForm;
  const rise = form === "shelteredBay" ? d / (dryRamp * 1.65)
    : form ? (d - dryRamp * .5) / (dryRamp * 1.5) : (d - dryRamp) / dryRamp;
  const ordinary = ocean.surfaceLevel + base + inland * smooth(rise);
  if (!exposure) return ordinary;
  // Fractures vary both the angle of the face and its crest. A single continuous
  // rise avoids a level shelf between the coastal ramp and the inland relief.
  const grain = fbm(x / 76, z / 112, 4, brief.seed + 71);
  const ledge = fbm(x / 27, z / 44, 3, brief.seed + 17);
  const faceWidth = dryRamp * (.42 + .45 * grain);
  const crest = island.landHeight + island.headland!.height * (1 + .78 * grain + .24 * ledge);
  const rocky = crest * (1 - Math.exp(-d / faceWidth)) + inland * smooth(d / (dryRamp * 1.5));
  return ordinary + (ocean.surfaceLevel + rocky - ordinary) * exposure;
}

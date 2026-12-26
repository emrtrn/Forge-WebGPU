// Ported from Forge WebGL engine/worldbuilder/sceneCheck.ts @ forge-webgl-final (04b5fb23); docs/PORT_LOG.md §2.
/**
 * Scene checks across stages (World Builder plan v0.4 track step 2e): what no
 * single stage sees because roads, streets and building pads come from
 * different stages. Found on the Derekavak greybox, where parcels drawn across
 * roads put buildings on the carriageway and roads reached yards metres below
 * them.
 *
 * - a road crosses a pad: its surface overlaps the pad beyond its last few
 *   metres (a road may end at a pad's edge: that is its entrance);
 * - an entrance meets its pad off level: a road ending at a pad's edge more
 *   than `ENTRANCE_STEP` above or below the pad.
 *
 * - a pad cannot be entered from its street: its steps do not reach the ground
 *   there, are too steep, or the bare ground is; and steps or a retaining wall
 *   standing on a road.
 *
 * Pure and deterministic; dependency-free.
 */
import { STAIR_MAX_ANGLE_DEG, type EntranceRequest } from "./entrance.ts";
import { sourceDistance, type DistanceSource } from "./field.ts";
import { planningCore } from "./macroRelief.ts";
import type { GeologyProfile } from "./geologyProfile.ts";
import { scoreSettlementSite, siteLandscape } from "./settlementSite.ts";
import { inCore } from "./core.ts";
import { residentialRole } from "./landUse.ts";
import { deriveSettlementProgram } from "./program.ts";
import { polygonCentroid, polygonsOverlap } from "./parcels.ts";
import type { GeneratedSite, WorldRecipe } from "./recipe.ts";
import type { RegionProfile } from "./regionProfile.ts";
import type { StreetPatterns } from "./stage.ts";
import { polygonHitsCorridor, type CorridorLine } from "./streetCorridor.ts";
import { STEP_FREE, STEP_RISE, wallFootprint, type PadStair, type PadWall } from "./terraces.ts";
import type { WorldBrief } from "./worldBrief.ts";
import type { WorldPoint } from "./normalize.ts";

/** A road surface overlapping a pad by more than this counts as crossing it, metres. */
export const CROSSING_OVERLAP = 0.5;
/** A road end within this of a pad's edge (beyond its half width) is that pad's entrance, metres. */
export const ENTRANCE_REACH = 2;
/** An entrance more than this off its pad's level is reported, metres. */
export const ENTRANCE_STEP = 0.3;
/** A road end this close to another road's centre line joins it, metres. */
const JOINT = 0.5;

export interface CheckRoad {
  id: string;
  /** World points [x, y, z], in order. */
  points: ReadonlyArray<readonly [number, number, number]>;
  width: number;
  /** Half width per point, where it changes along the road; absent: `width / 2` all along. */
  halfWidths?: readonly number[];
}

export interface CheckPad {
  id: string;
  polygon: readonly WorldPoint[];
  height: number;
}

export interface SceneIssue {
  kind: "roadCrossesPad" | "entranceStep" | "entranceAccess" | "stairsOnRoad" | "wallOnRoad";
  road: string;
  pad: string;
  message: string;
}

export interface SceneOverlap {
  kind: "padOverlap" | "buildingOverlap";
  first: string;
  second: string;
}

export function checkOverlaps(kind: SceneOverlap["kind"],
  objects: readonly { id: string; polygon: readonly WorldPoint[]; group?: string }[]): SceneOverlap[] {
  const overlaps: SceneOverlap[] = [];
  for (const [i, a] of objects.entries()) {
    for (let j = i + 1; j < objects.length; j++) {
      const b = objects[j]!;
      if ((a.group === undefined || a.group !== b.group) && polygonsOverlap(a.polygon, b.polygon)) {
        overlaps.push({ kind, first: a.id, second: b.id });
      }
    }
  }
  return overlaps;
}

function inside([x, z]: WorldPoint, polygon: readonly WorldPoint[]): boolean {
  let result = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i, i += 1) {
    const [xi, zi] = polygon[i]!, [xj, zj] = polygon[j]!;
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) result = !result;
  }
  return result;
}

function edgeDistance([x, z]: WorldPoint, polygon: readonly WorldPoint[]): number {
  let best = Infinity;
  polygon.forEach(([ax, az], index) => {
    const [bx, bz] = polygon[(index + 1) % polygon.length]!;
    const dx = bx - ax, dz = bz - az, len = dx * dx + dz * dz;
    const t = len === 0 ? 0 : Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / len));
    best = Math.min(best, Math.hypot(x - (ax + dx * t), z - (az + dz * t)));
  });
  return best;
}

/** Signed distance from a pad: negative inside. */
function padDistance(p: WorldPoint, polygon: readonly WorldPoint[]): number {
  const d = edgeDistance(p, polygon);
  return inside(p, polygon) ? -d : d;
}

const round = (value: number): number => Math.round(value * 100) / 100;

function bounds(points: readonly WorldPoint[]): [number, number, number, number] {
  let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
  for (const [x, z] of points) {
    minX = Math.min(minX, x);
    minZ = Math.min(minZ, z);
    maxX = Math.max(maxX, x);
    maxZ = Math.max(maxZ, z);
  }
  return [minX, minZ, maxX, maxZ];
}

export function checkScene(roads: readonly CheckRoad[], pads: readonly CheckPad[]): SceneIssue[] {
  const issues: SceneIssue[] = [];
  const padBounds = pads.map(pad => bounds(pad.polygon));
  const centres = roads.filter(({ points }) => points.length > 0).map(({ id, points }) => ({
    id, line: { kind: "polyline", points: points.map(([x, , z]): WorldPoint => [x, z]) } satisfies DistanceSource,
  }));
  for (const road of roads) {
    if (road.points.length === 0) continue;
    const half = road.width / 2;
    // The road centreline every metre, with its distance from each end.
    const samples: Array<{ p: WorldPoint; fromStart: number; half: number }> = [];
    let travelled = 0;
    for (let index = 0; index < road.points.length; index += 1) {
      const [x, , z] = road.points[index]!;
      const halves = [Math.max(0, index - 1), index].map((i) => road.halfWidths?.[i] ?? half);
      if (index === 0) { samples.push({ p: [x, z], fromStart: 0, half: halves[1]! }); continue; }
      const [px, , pz] = road.points[index - 1]!;
      const span = Math.hypot(x - px, z - pz);
      const steps = Math.max(1, Math.ceil(span));
      for (let k = 1; k <= steps; k += 1) samples.push({ p: [px + ((x - px) * k) / steps, pz + ((z - pz) * k) / steps], fromStart: travelled + (span * k) / steps, half: halves[0]! + ((halves[1]! - halves[0]!) * k) / steps });
      travelled += span;
    }
    const ends = [road.points[0]!, road.points[road.points.length - 1]!];
    // Where the way goes on as another road, the end is a joint beside the pad and not its entrance.
    const joined = ends.map(([x, , z]) => centres.some(({ id, line }) => id !== road.id && sourceDistance(x, z, line) < JOINT));
    // Each end with the direction the road arrives in.
    const heading = (end: number): WorldPoint => {
      const a = road.points[end === 0 ? Math.min(1, road.points.length - 1) : Math.max(0, road.points.length - 2)]!;
      const b = road.points[end === 0 ? 0 : road.points.length - 1]!;
      const len = Math.hypot(b[0] - a[0], b[2] - a[2]) || 1;
      return [(b[0] - a[0]) / len, (b[2] - a[2]) / len];
    };
    for (const [index, pad] of pads.entries()) {
      const [minX, minZ, maxX, maxZ] = padBounds[index]!;
      const margin = half + ENTRANCE_REACH;
      // An end at this pad's edge, heading towards it, is its entrance; the road's last metres there may touch the pad.
      const centre = pad.polygon.reduce<WorldPoint>((sum, p) => [sum[0] + p[0] / pad.polygon.length, sum[1] + p[1] / pad.polygon.length], [0, 0]);
      const entrances = ends.filter(([x, , z], index) => {
        if (joined[index]) return false;
        if (padDistance([x, z], pad.polygon) > half + ENTRANCE_REACH) return false;
        const [hx, hz] = heading(index === 0 ? 0 : 1);
        const tx = centre[0] - x, tz = centre[1] - z, len = Math.hypot(tx, tz) || 1;
        return (hx * tx + hz * tz) / len > 0;
      });
      const exempt = (fromStart: number): boolean => entrances.some((end) => {
        const fromEnd = end === ends[0] ? fromStart : travelled - fromStart;
        return fromEnd <= half + ENTRANCE_REACH + CROSSING_OVERLAP;
      });
      let deepest = Infinity;
      for (const sample of samples) {
        const [x, z] = sample.p;
        if (x < minX - margin || x > maxX + margin || z < minZ - margin || z > maxZ + margin || exempt(sample.fromStart)) continue;
        deepest = Math.min(deepest, padDistance(sample.p, pad.polygon) - sample.half);
      }
      if (deepest < -CROSSING_OVERLAP) {
        issues.push({ kind: "roadCrossesPad", road: road.id, pad: pad.id, message: `road ${road.id} runs ${round(-deepest)} m into pad ${pad.id}` });
      }
      for (const [, y] of entrances) {
        const step = y - pad.height;
        if (Math.abs(step) > ENTRANCE_STEP) {
          issues.push({ kind: "entranceStep", road: road.id, pad: pad.id, message: `road ${road.id} reaches pad ${pad.id} ${round(Math.abs(step))} m ${step > 0 ? "above" : "below"} its level` });
        }
      }
    }
  }
  return issues;
}

export interface CheckEntrance extends EntranceRequest {
  pad: string;
  /** Every flight of the pad. */
  stairs: readonly PadStair[];
}

/** Each entrance walked from its road edge to its pad, and every pad's flights against the roads. */
export function checkEntrances(entrances: readonly CheckEntrance[], pads: ReadonlyArray<{ id: string; stairs?: readonly PadStair[]; walls?: readonly PadWall[] }>,
  roads: ReadonlyArray<CorridorLine & { id: string }>): SceneIssue[] {
  const issues: SceneIssue[] = [];
  const steepest = Math.tan((STAIR_MAX_ANGLE_DEG * Math.PI) / 180) + 0.02;
  for (const { pad, at, outward, level, room, blend, ground, stairs } of entrances) {
    const out = ([x, z]: WorldPoint): number => (x - at[0]) * outward[0] + (z - at[1]) * outward[1];
    const aside = ([x, z]: WorldPoint): number => Math.abs((x - at[0]) * outward[1] - (z - at[1]) * outward[0]);
    const stair = stairs.find(({ foot, head }) => aside(foot) < 0.1 && aside(head) < 0.1 && Math.max(out(foot), out(head)) > 0.1);
    const report = (problem: string): void => void issues.push({ kind: "entranceAccess", road: "", pad, message: `pad ${pad}: ${problem}` });
    if (!stair) {
      const drop = Math.abs((ground(at[0] + outward[0] * room, at[1] + outward[1] * room) ?? level) - level);
      if (drop > STEP_FREE && drop > Math.min(room, blend) * steepest) report(`its street is ${round(drop)} m off its level, without steps`);
      continue;
    }
    const up = out(stair.foot) < out(stair.head);
    const [end, landing] = up ? [stair.head, stair.high] : [stair.foot, stair.low];
    const off = Math.abs((ground(end[0], end[1]) ?? landing) - landing);
    if (off > ENTRANCE_STEP) report(`its steps end ${round(off)} m off the ground at the street`);
    else if (stair.high - stair.low > steepest * Math.hypot(stair.head[0] - stair.foot[0], stair.head[1] - stair.foot[1])) report("its steps are too steep");
  }
  for (const { id, stairs, walls } of pads) {
    for (const wall of walls ?? []) {
      const road = roads.find((line) => polygonHitsCorridor(wallFootprint(wall), [line], -0.1));
      if (road) issues.push({ kind: "wallOnRoad", road: road.id, pad: id, message: `a wall of pad ${id} stands on road ${road.id}` });
    }
    for (const { foot, head, width } of stairs ?? []) {
      const length = Math.hypot(head[0] - foot[0], head[1] - foot[1]) || 1;
      const side: WorldPoint = [-(head[1] - foot[1]) / length * width / 2, (head[0] - foot[0]) / length * width / 2];
      const flight: WorldPoint[] = [[foot[0] + side[0], foot[1] + side[1]], [head[0] + side[0], head[1] + side[1]],
        [head[0] - side[0], head[1] - side[1]], [foot[0] - side[0], foot[1] - side[1]]];
      const road = roads.find((line) => polygonHitsCorridor(flight, [line], -0.1));
      if (road) issues.push({ kind: "stairsOnRoad", road: road.id, pad: id, message: `steps of pad ${id} stand on road ${road.id}` });
    }
  }
  return issues;
}

type Height = (x: number, z: number) => number | null;

/** Equal-area samples, clipped at the map edge. The ring follows the grown outline,
 * not the brief search radius. Missing ground is never counted as sea level. */
export function settlementGround(site: GeneratedSite, height: Height, natural: Height) {
  const shape: DistanceSource = site.core ? { kind: "polygon", polygon: site.core }
    : { kind: "point", position: site.center, radius: site.coreRadius };
  const step = Math.max(6, site.coreRadius / 64);
  const reach = Math.ceil((site.coreRadius + 300) / step);
  let core = 0, elevation = 0, deviation = 0, slope = 0, maxSlope = 0, ringDeviation = 0;
  const ring: number[] = [];
  let maxCut = 0, maxFill = 0, changed = 0, samples = 0;
  for (let i = -reach; i <= reach; i++) for (let j = -reach; j <= reach; j++) {
    const x = site.center[0] + i * step, z = site.center[1] + j * step;
    const d = sourceDistance(x, z, shape);
    if (d > 300) continue;
    const y = height(x, z);
    const before = natural(x, z);
    if (y === null || before === null) continue;
    const loss = Math.abs(y - before);
    samples++;
    if (loss > .01) changed++;
    maxCut = Math.max(maxCut, before - y);
    maxFill = Math.max(maxFill, y - before);
    if (d > 0 && d < 50) continue;
    if (d > 0) {
      ring.push(y);
      ringDeviation += loss;
      continue;
    }
    core++;
    elevation += y;
    deviation += loss;
    const dx = (height(x + 2, z) ?? y) - (height(x - 2, z) ?? y);
    const dz = (height(x, z + 2) ?? y) - (height(x, z - 2) ?? y);
    const deg = Math.atan(Math.hypot(dx, dz) / 4) * 180 / Math.PI;
    slope += deg;
    maxSlope = Math.max(maxSlope, deg);
  }
  if (!core) return null;
  const level = elevation / core;
  let higher = 0, difference = 0, positive = 0;
  for (const y of ring) {
    if (y > level) higher++;
    difference += y - level;
    positive += Math.max(0, y - level);
  }
  return {
    coreSamples: core, ringSamples: ring.length, levelM: round(level),
    pit: ring.length ? {
      higherShare: Number((higher / ring.length).toFixed(4)),
      meanDeltaM: round(difference / ring.length), meanRiseM: round(positive / ring.length),
    } : null,
    earthwork: { samples, changedOver1cm: changed, maxCutM: round(maxCut), maxFillM: round(maxFill) },
    reliefLossM: { core: round(deviation / core), ring: ring.length ? round(ringDeviation / ring.length) : null },
    slopeDeg: { mean: round(slope / core), max: round(maxSlope) },
  };
}

/** Compare the same tiled surface before and after local road and pad edits.
 * The natural sample includes the same geology, water beds and interpolation. */
export function checkSettlements(brief: WorldBrief, recipe: WorldRecipe, profile: RegionProfile | null,
  height: Height, natural: Height, patterns: readonly StreetPatterns[],
  geometry: readonly (SceneIssue | SceneOverlap)[] = [], geologyProfile?: GeologyProfile) {
  if (!recipe.plan.settlements.length) return [];
  const landscape = siteLandscape(brief, geologyProfile);
  const { sites, pads, parcels } = recipe.generated;
  return recipe.plan.settlements.map(settlement => {
    const { id, type } = settlement;
    const site = sites.find(s => s.settlement === id);
    const own = pads.filter(p => p.settlement === id);
    const terraced = new Set(own.flatMap(p => p.building ? [p.building] : []));
    const program = deriveSettlementProgram(settlement, profile);
    const wanted = new Map<string, number>();
    if (program.dwellings) wanted.set(residentialRole(profile, type), program.dwellings);
    // A sited program also includes the game's extensions and recipe overrides.
    for (const { role, count } of site?.program ?? program.lines) wanted.set(role, (wanted.get(role) ?? 0) + count);
    const built = new Map<string, number>();
    for (const p of parcels) {
      if (p.settlement === id && p.role && p.placement) built.set(p.role, (built.get(p.role) ?? 0) + 1);
    }
    const unmet = [...wanted].flatMap(([role, count]) => {
      const missing = count - (built.get(role) ?? 0);
      return missing > 0 ? [{ role, count, missing }] : [];
    });
    const streets = patterns.find(p => p.settlement === id);
    const owned = new Set(own.map(p => p.id));
    const issues = geometry.filter(issue => "pad" in issue ? owned.has(issue.pad)
      : owned.has(issue.first) || owned.has(issue.second));
    const households = (roles: Map<string, number>) => [...roles].reduce((sum, [role, count]) => {
      const spec = profile?.roles[role];
      return sum + (spec?.landUse === "residential" ? count * (spec.households ?? 1) : 0);
    }, 0);
    const buildings = (roles: Map<string, number>, homesOnly = false) => [...roles].reduce((sum, [role, count]) => {
      const spec = profile?.roles[role];
      return sum + (homesOnly ? (spec?.landUse === "residential" ? count : 0) : spec?.storeys[1] === 0 ? 0 : count);
    }, 0);
    const people = profile?.household.personsPerDwelling ?? 0;
    const builtHomes = households(built);
    const district = site?.district;
    const secondary = district ? parcels.filter(p => p.settlement === id && inCore(district, polygonCentroid(p.polygon))) : [];
    return {
      siteScore: scoreSettlementSite(landscape, settlement.center, {
        radius: settlement.radius ?? 150, core: planningCore(settlement), shoreMargin: 0,
        neighbours: recipe.plan.settlements.filter(other => other !== settlement)
          .map(other => ({ center: other.center, radius: other.radius ?? 150 })),
        ...(profile?.roads.local ? { roadSlopeDeg: profile.roads.local.maxSlopeDeg } : {}),
      }),
      id, type, center: site?.center ?? null, coreRadius: site?.coreRadius ?? null,
      district: district ? {
        center: district.center, radius: district.radius, parcels: secondary.length,
        buildings: secondary.filter(p => p.placement && p.role && profile?.roles[p.role]?.storeys[1] !== 0).length,
      } : null,
      ground: site ? settlementGround(site, height, natural) : null,
      pattern: streets ? { linear: streets.linear, organic: streets.organic, contourFollow: streets.contourFollow, grid: streets.grid ?? 0, radial: streets.radial ?? 0 } : null,
      layout: streets?.layout ?? null,
      capacity: streets?.capacity ?? null,
      dwellings: { requested: buildings(wanted, true), built: buildings(built, true) },
      buildings: { requested: buildings(wanted), built: buildings(built) },
      households: { requested: people ? Math.ceil(program.population / people) : 0, planned: households(wanted), built: builtHomes },
      population: { requested: program.population, capacity: Math.floor(builtHomes * people) },
      parcels: parcels.filter(parcel => parcel.settlement === id).length,
      collisions: {
        roadPad: issues.filter(issue => issue.kind === "roadCrossesPad").length,
        entranceStep: issues.filter(issue => issue.kind === "entranceStep").length,
        entrances: issues.filter(issue => issue.kind === "entranceAccess" || issue.kind === "stairsOnRoad").length,
        padPairs: issues.filter(issue => issue.kind === "padOverlap").length,
        buildingPairs: issues.filter(issue => issue.kind === "buildingOverlap").length,
      },
      terraces: own.filter(p => terraced.has(p.building ?? p.id)).length,
      walls: own.reduce((n, p) => n + (p.walls?.length ?? 0), 0),
      steps: own.flatMap(p => p.stairs ?? []).reduce((n, s) => n + Math.max(1, Math.ceil((s.high - s.low) / STEP_RISE - 1e-9)), 0),
      requested: [...wanted.values()].reduce((sum, count) => sum + count, 0), unmet,
    };
  });
}

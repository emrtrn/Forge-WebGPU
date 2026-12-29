import { terrainGridCoord, tileKey, type TerrainTileData, type WorldTerrainDef } from "../../terrain/terrainTypes.ts";
import { buildRiverWaterRibbon } from "../../water/riverRibbon.ts";
import type { WaterCourse } from "../briefTerrain.ts";
import { stablePick } from "../generatedModels.ts";
import { smoothstep, unit } from "../geologyLandformMath.ts";
import type { WorldPoint } from "../normalize.ts";
import { riverDistances } from "../riverBed.ts";
import type { RiverFall } from "../riverCourse.ts";
import { riverShapeAt } from "../riverShape.ts";
import { PILOT_TUNING, waterSpline } from "./temporarySteps.ts";

export type SampleHeight = (x: number, z: number) => number | null;

export interface RiverFallSite {
  id: string;
  course: WaterCourse;
  fall: RiverFall;
  lip: WorldPoint;
  foot: WorldPoint;
  height: number;
  left: number;
  right: number;
}

export function riverFallSites(courses: readonly WaterCourse[], sampleHeight: SampleHeight, spacing: number): RiverFallSite[] {
  const sites: RiverFallSite[] = [];
  for (const course of courses) {
    if (!course.falls.length) continue;
    const spline = waterSpline(course);
    const ribbon = buildRiverWaterRibbon(spline, {
      surfaceLevel: spline.points[0]!.position[1], widthScale: 1, sampleSpacing: Math.min(spacing, 1.25),
      heightAt: sampleHeight, falls: { width: 1 },
    });
    for (const [i, fall] of course.falls.entries()) {
      const [x, z] = course.points[fall.top]!;
      const sheet = ribbon.falls.find(({ lip }) => Math.hypot(lip[0] - x, lip[2] - z) <= 1);
      if (!sheet) continue;
      sites.push({ id: `${course.id}-fall-${i + 1}`, course, fall, height: sheet.height, left: sheet.left, right: sheet.right,
        lip: [sheet.lip[0], sheet.lip[2]], foot: [sheet.foot[0], sheet.foot[2]] });
    }
  }
  return sites;
}

/** The course `distance` metres down (`step` 1) or up from one of its points; null past its end. */
export function walkCourse(course: WaterCourse, start: number, step: -1 | 1, distance: number) {
  for (let i = start; course.points[i + step]; i += step) {
    const a = course.points[i]!, b = course.points[i + step]!;
    const dx = b[0] - a[0], dz = b[1] - a[1], length = Math.hypot(dx, dz);
    if (length === 0) continue;
    if (distance <= length) {
      const t = distance / length, y = course.surface[i]!;
      return { x: a[0] + dx * t, z: a[1] + dz * t, flowX: step * dx / length, flowZ: step * dz / length,
        surface: y + (course.surface[i + step]! - y) * t };
    }
    distance -= length;
  }
  return null;
}

function fallFrame({ lip, foot, course, fall }: RiverFallSite) {
  const dx = foot[0] - lip[0], dz = foot[1] - lip[1], run = Math.hypot(dx, dz);
  const tangent = run ? null : walkCourse(course, fall.top, -1, 0) ?? walkCourse(course, fall.bottom, 1, 0);
  const fx = run ? dx / run : tangent?.flowX ?? 0, fz = run ? dz / run : tangent?.flowZ ?? 1;
  return {
    run,
    at: (u: number, v: number): WorldPoint => [lip[0] + fx * u - fz * v, lip[1] + fz * u + fx * v],
    project: (x: number, z: number): WorldPoint => {
      const dx = x - lip[0], dz = z - lip[1];
      return [dx * fx + dz * fz, -dx * fz + dz * fx];
    },
  };
}

/** One on a fall's face and the walls beside it, out to the lips of a version 2 bed, and zero past a short fade. */
export function riverFallFace(sites: readonly RiverFallSite[]): (x: number, z: number) => number {
  const faces = sites.flatMap((site) => {
    const { course: { shape, points }, fall, lip } = site;
    if (!shape) return [];
    const bed = riverShapeAt(shape, riverDistances(points)[fall.top]!), side = Math.max(-bed.leftLip, bed.rightLip);
    return [{ ...fallFrame(site), lip, side }];
  });
  return (x, z) => {
    let share = 0;
    for (const { run, project, side, lip } of faces) {
      if (Math.hypot(x - lip[0], z - lip[1]) > run + side + 6) continue;
      const [u, v] = project(x, z);
      share = Math.max(share, (1 - smoothstep(Math.max(-0.5 - u, u - run - 1) / 1.5)) * (1 - smoothstep((Math.abs(v) - side - 1) / 2)));
    }
    return share;
  };
}

/** On a face planar paint runs down in stripes, and nothing loose would lie there: it is bare rock. */
export function paintRiverFaces(
  def: WorldTerrainDef, tiles: ReadonlyMap<string, TerrainTileData>, face: ReturnType<typeof riverFallFace>, rockLayerId: string, roadLayerId: string,
): void {
  const rock = def.layers.findIndex(({ id }) => id === rockLayerId);
  if (rock < 0) return;
  for (const tile of tiles.values()) {
    const at = (vertex: number, layer: number) => Math.floor(layer / 4) * tile.size * tile.size * 4 + vertex * 4 + layer % 4;
    for (let j = 0; j < tile.size; j++) for (let i = 0; i < tile.size; i++) {
      const w = face(def.origin[0] + (tile.x * def.tileQuads + i) * def.spacing, def.origin[2] + (tile.z * def.tileQuads + j) * def.spacing);
      if (!w) continue;
      const vertex = j * tile.size + i;
      for (const [layer, { id }] of def.layers.entries()) {
        if (layer === rock || id === roadLayerId) continue;
        const moved = Math.round(tile.weights[at(vertex, layer)]! * w);
        tile.weights[at(vertex, layer)] = tile.weights[at(vertex, layer)]! - moved;
        tile.weights[at(vertex, rock)] = tile.weights[at(vertex, rock)]! + moved;
      }
    }
  }
}

export function paintRiverFalls(
  def: WorldTerrainDef, tiles: ReadonlyMap<string, TerrainTileData>, sites: readonly RiverFallSite[], bedLayerId: string, rockLayerId: string,
): void {
  const bed = def.layers.findIndex(({ id }) => id === bedLayerId), rock = def.layers.findIndex(({ id }) => id === rockLayerId);
  if (bed < 0 || rock < 0 || bed === rock) return;
  const { origin, spacing, tileQuads: quads } = def;
  for (const site of sites) {
    const frame = fallFrame(site);
    const u0 = -0.5, u1 = frame.run + 2, v0 = -site.left - 2, v1 = site.right + 2, fade = 2;
    const corners = [u0 - fade, u1 + fade].flatMap(u => [v0 - fade, v1 + fade].map(v => terrainGridCoord(def, ...frame.at(u, v))));
    const minI = Math.ceil(Math.min(...corners.map(({ gx }) => gx))), maxI = Math.floor(Math.max(...corners.map(({ gx }) => gx)));
    const minJ = Math.ceil(Math.min(...corners.map(({ gz }) => gz))), maxJ = Math.floor(Math.max(...corners.map(({ gz }) => gz)));
    // Include both copies when the box starts on a shared edge.
    for (let tz = Math.max(0, Math.ceil(minJ / quads) - 1); tz <= Math.min(def.tilesZ - 1, Math.floor(maxJ / quads)); tz++) {
      for (let tx = Math.max(0, Math.ceil(minI / quads) - 1); tx <= Math.min(def.tilesX - 1, Math.floor(maxI / quads)); tx++) {
        const tile = tiles.get(tileKey(tx, tz));
        if (!tile) continue;
        const baseI = tx * quads, baseJ = tz * quads;
        const offset = (layer: number) => Math.floor(layer / 4) * tile.size * tile.size * 4 + layer % 4;
        const from = offset(bed), to = offset(rock);
        for (let j = Math.max(minJ, baseJ); j <= Math.min(maxJ, baseJ + quads); j++) {
          for (let i = Math.max(minI, baseI); i <= Math.min(maxI, baseI + quads); i++) {
            const [u, v] = frame.project(origin[0] + i * spacing, origin[2] + j * spacing);
            const w = (1 - smoothstep(Math.max(u0 - u, u - u1) / fade)) * (1 - smoothstep(Math.max(v0 - v, v - v1) / fade));
            const index = 4 * ((j - baseJ) * tile.size + i - baseI);
            const moved = Math.round(tile.weights[index + from]! * w);
            tile.weights[index + from] = tile.weights[index + from]! - moved;
            tile.weights[index + to] = tile.weights[index + to]! + moved;
          }
        }
      }
    }
  }
}

export interface RiverFallRock {
  id: string;
  name: string;
  at: WorldPoint;
  y: number;
  rotationYDeg: number;
  scale: number;
  collision: boolean;
  variant: "high" | "river";
  pick: number;
}

type RockFootprint = Pick<RiverFallRock, "at" | "scale">;
export const rockReach = (scale: number) => 1.15 * scale;
const rimAngles = Array.from({ length: 8 }, (_, i) => i * Math.PI / 4);
export const rockRim = ([x, z]: WorldPoint, radius: number): WorldPoint[] =>
  rimAngles.map(angle => [x + Math.cos(angle) * radius, z + Math.sin(angle) * radius]);

export function riverFallRockTouches({ at, scale }: RockFootprint, blocked: (at: WorldPoint) => boolean): boolean {
  return blocked(at) || rockRim(at, rockReach(scale)).some(blocked);
}

/** How far the water reaches to one side of a place on the course, metres. */
export function waterEdge(row: NonNullable<ReturnType<typeof walkCourse>>, side: number, width: number, sampleHeight: SampleHeight): number {
  for (let d = 0; d < width; d += 0.25) {
    const h = sampleHeight(row.x - row.flowZ * side * d, row.z + row.flowX * side * d);
    if (h === null || h >= row.surface) return d;
  }
  return width;
}

function nearCourse([x, z]: WorldPoint, r: number, { points, width }: WaterCourse): boolean {
  const limit = r + width / 4;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!, b = points[i]!;
    const dx = b[0] - a[0], dz = b[1] - a[1], lengthSq = dx * dx + dz * dz;
    const ox = x - a[0], oz = z - a[1];
    const t = lengthSq ? unit((ox * dx + oz * dz) / lengthSq) : 0;
    if ((ox - dx * t) ** 2 + (oz - dz * t) ** 2 < limit * limit) return true;
  }
  return false;
}

export function planRiverFallRocks(
  sites: readonly RiverFallSite[], { seed, sampleHeight, skip }: { seed: number; sampleHeight: SampleHeight; skip: (rock: RockFootprint) => boolean },
): RiverFallRock[] {
  const courses = new Set(sites.map(({ course }) => course));
  const sheets = sites.map(site => ({ site, frame: fallFrame(site) }));
  const accepted: { rock: RiverFallRock; site: RiverFallSite; side: string }[] = [];
  for (const site of sites) {
    const { course, fall, height } = site;
    const size = Math.max(1.2, Math.min(2.6, 0.65 + 0.11 * height));
    const tier = height < 7 ? 1 : height <= 12 ? 2 : 3;
    for (const side of ["left", "right"] as const) {
      const sign = side === "left" ? -1 : 1;
      for (const part of ["lip", "foot"] as const) {
        const lip = part === "lip", count = lip ? tier : tier + 1;
        let upstream = 0;
        for (let i = 0; i < count; i++) {
          const id = `rock-${site.id}-${part}-${side}-${i + 1}`;
          const roll = (channel: string) => stablePick(`${id}/${channel}/${seed}`);
          const factor = lip ? [1, 0.75, 0.55][i]! : 0.9 - 0.45 * i / (count - 1);
          const scale = Number((size * factor * (0.9 + 0.2 * roll("scale"))).toFixed(2)), r = rockReach(scale);
          if (lip && i === 0) upstream = 0.7 * r;
          const distance = lip ? upstream : 1 + 6.5 * i / (count - 1) + 0.8 * roll("along") - 0.4;
          if (lip) upstream += 1.1 * r;
          const row = walkCourse(course, lip ? fall.top : fall.bottom, lip ? -1 : 1, distance);
          if (!row) continue;
          const edge = Math.max(waterEdge(row, sign, course.width, sampleHeight), distance <= 4 ? site[side] : 0);
          const v = sign * (edge + r + (lip ? -0.3 + i * 0.5 * r : -0.5 + 0.6 * roll("out")));
          const at: WorldPoint = [row.x - row.flowZ * v, row.z + row.flowX * v];
          const h = sampleHeight(...at);
          if (h === null || skip({ at, scale }) || [...courses].some(course => nearCourse(at, r, course))) continue;
          if (sheets.some(({ site: other, frame }) => {
            if (site === other) return false;
            const [u, v] = frame.project(...at);
            return Math.hypot(Math.max(0, -u, u - frame.run), Math.max(0, -other.left - v, v - other.right)) < r;
          })) continue;
          if (accepted.some(({ rock, site: other, side: bank }) => (site !== other || side !== bank)
            && Math.hypot(at[0] - rock.at[0], at[1] - rock.at[1]) < 0.5 * (r + rockReach(rock.scale)))) continue;
          const lowest = Math.min(h, ...rockRim(at, 0.9 * scale).map(point => sampleHeight(...point) ?? h));
          const y = Math.min(h - 0.35 * scale, Math.max(h - 0.8 * scale, lowest - 0.1 * scale));
          accepted.push({ site, side, rock: { id, name: id, at, y, scale, rotationYDeg: Math.round(360 * roll("yaw")),
            collision: scale >= PILOT_TUNING.rockCollisionScale, variant: !lip && scale < 1.2 ? "river" : "high", pick: roll("model") } });
        }
      }
    }
  }
  return accepted.map(({ rock }) => rock);
}

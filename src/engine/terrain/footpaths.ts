import { DOOR_MERGE, DOOR_WIDTH, type DoorPath } from "./doorPaths.ts";
import { corridorInfluence, splineToPolyline, type ForgeLandscapeSplineSegment, type SplineEntrance } from "./landscape.ts";
import { DEFAULT_TRAFFIC, emptySnowUse, pathProfile, SnowUseProfiles, type SnowUseHit, type SnowUseProfile } from "./snowUse.ts";
import { paintedPiece, terrainSplineToWorld } from "./terrainSplines.ts";
import type { WorldTerrainDef } from "./terrainTypes.ts";

const cell = (v: number) => Math.floor(v / 8);
const eligible = (s: ForgeLandscapeSplineSegment) => s.paint?.enabled && !s.mesh?.enabled && !s.deck;

export type Footpaths = ReturnType<typeof createFootpaths>;

interface Piece {
  x: number; z: number; dx: number; dz: number; length: number; along: number;
  half: number; taper: number; falloff: number; change: number; profile: number;
}

/** The paint bake's polyline, indexed by centre line. Include the nearest point even outside the paint fade. */
export function createFootpaths(def: WorldTerrainDef, roads?: readonly SnowUseProfile[]) {
  const table = new SnowUseProfiles(roads);
  const rows = new Map<number, Map<number, Piece[]>>();
  const openings: SplineEntrance[] = [];
  // Reserve one stable slot before any tapering trails consume the table.
  const door = roads ? table.add({ ...pathProfile(DOOR_WIDTH), door: true }) : 0;
  const doors = new Map<DoorPath, Piece>();
  let radius = door ? DOOR_WIDTH / 2 : 0;
  function index(piece: Piece, remove = false) {
    const { x, z, dx, dz } = piece;
    for (let r = cell(Math.min(z, z + dz)); r <= cell(Math.max(z, z + dz)); r++) {
      let row = rows.get(r);
      if (!row) rows.set(r, row = new Map());
      for (let c = cell(Math.min(x, x + dx)); c <= cell(Math.max(x, x + dx)); c++) {
        const list = row.get(c);
        if (remove) {
          if (!list) continue;
          list.splice(list.indexOf(piece), 1);
          if (!list.length) row.delete(c);
        } else if (list) list.push(piece);
        else row.set(c, [piece]);
      }
      if (!row.size) rows.delete(r);
    }
  }
  for (const stored of def.splines ?? []) {
    if (stored.hidden || (!stored.entrances?.length && !stored.segments.some(eligible))) continue;
    const spline = stored.coordinateSpace === "world" ? stored : terrainSplineToWorld(def, stored);
    if (spline.entrances) openings.push(...spline.entrances);
    if (!spline.segments.some(eligible)) continue;
    const widths = new Map(spline.points.map(p => [p.id, p.width]));
    const ends = new Map<string, number>();
    let previous: ForgeLandscapeSplineSegment | undefined;
    let along = 0;
    for (const sub of splineToPolyline(spline)) {
      const { segment, start, end } = paintedPiece(sub);
      const [x, , z] = start.position, dx = end.position[0] - x, dz = end.position[2] - z;
      const length = Math.hypot(dx, dz), at = along;
      along += length;
      if (!length || !eligible(segment)) continue;
      const width = segment.paint?.width ?? Math.max(widths.get(segment.startPointId)!, widths.get(segment.endPointId)!);
      if (width > 3) continue;
      // Count authored segments once, even on a subdivided curve. Only degree one opens a bank.
      if (previous !== segment) {
        previous = segment;
        for (const id of [segment.startPointId, segment.endPointId]) {
          ends.set(id, ends.has(id) ? 0 : segment.paint?.width ?? widths.get(id)!);
        }
      }
      // A trail can taper by millimetres at every point. Bin its profile only, never its actual traffic boundary.
      const nominal = start.width === end.width ? start.width : Math.round((start.width + end.width) * 5) / 10;
      const piece = { x, z, dx, dz, length, along: at, half: start.width / 2, taper: (end.width - start.width) / 2,
        falloff: start.falloff, change: end.falloff - start.falloff, profile: table.add(pathProfile(nominal)) };
      radius = Math.max(radius, start.width / 2, end.width / 2);
      index(piece);
    }
    for (const point of spline.points) {
      const width = ends.get(point.id);
      if (width) openings.push({ position: point.position, width });
    }
  }

  return {
    get openings(): SplineEntrance[] {
      if (!doors.size) return openings;
      const ends = [...doors.keys()];
      const kept = openings.filter(({ position: [x, , z] }) =>
        !ends.some(p => (p.endX - x) ** 2 + (p.endZ - z) ** 2 <= DOOR_MERGE ** 2));
      for (const p of ends) kept.push({ position: [p.endX, 0, p.endZ], width: 2 });
      return kept;
    },
    addDoor(path: DoorPath) {
      if (!door || doors.has(path)) return;
      const { x, z, endX, endZ } = path, dx = endX - x, dz = endZ - z;
      // Stable through streaming, independent of which neighbouring houses are present.
      const along = (x * 3.17 + z * 5.31) % 97;
      const piece = { x, z, dx, dz, length: Math.hypot(dx, dz), along, half: DOOR_WIDTH / 2, taper: 0, falloff: .3, change: 0, profile: door };
      doors.set(path, piece);
      index(piece);
    },
    removeDoor(path: DoorPath) {
      const piece = doors.get(path);
      if (!piece) return;
      index(piece, true);
      doors.delete(path);
    },
    profiles: table.entries,
    get empty() { return !rows.size; },
    intersects(x0: number, z0: number, x1: number, z1: number) {
      for (let r = cell(z0 - radius); r <= cell(z1 + radius); r++) {
        const row = rows.get(r);
        if (row) for (let c = cell(x0 - radius); c <= cell(x1 + radius); c++) if (row.has(c)) return true;
      }
      return false;
    },
    /** Reach is measured beyond the painted half width. +X is right, looking along +Z. */
    useAt(x: number, z: number, reach: number, out: SnowUseHit = emptySnowUse()): SnowUseHit | null {
      const pad = radius + reach;
      let best = Infinity;
      for (let r = cell(z - pad); r <= cell(z + pad); r++) {
        const row = rows.get(r);
        if (!row) continue;
        for (let c = cell(x - pad); c <= cell(x + pad); c++) {
          const list = row.get(c);
          if (!list) continue;
          for (const p of list) {
            const u = x - p.x, v = z - p.z;
            const t = Math.min(1, Math.max(0, (u * p.dx + v * p.dz) / (p.length * p.length)));
            const squared = (u - t * p.dx) ** 2 + (v - t * p.dz) ** 2;
            const half = p.half + p.taper * t;
            if (squared >= best || squared > (half + reach) ** 2) continue;
            best = squared;
            const d = Math.sqrt(squared);
            out.profile = p.profile;
            out.framed = true;
            out.churn = 0;
            out.across = u * p.dz < v * p.dx ? -d : d;
            out.along = p.along + t * p.length;
            out.traffic = DEFAULT_TRAFFIC.path * corridorInfluence(d, half, Math.min(.3, p.falloff + t * p.change));
          }
        }
      }
      return best < Infinity ? out : null;
    },
  };
}

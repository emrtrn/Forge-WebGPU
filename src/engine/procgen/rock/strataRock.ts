import { MeshBuilder, splitNormalsByAngle } from "../mesh.ts";
import { noise3 } from "../noise.ts";
import { meshStats } from "../stats.ts";
import { cross, sub, type Vec3 } from "../vector.ts";
import { rockCollider } from "./rockCollider.ts";
import { colorize, type RockResult } from "./rockGenerator.ts";
import { normalizeStrata, strataShape, strataTiers, type StrataShape, type Tier } from "./strataParams.ts";
import { jointKnots, mm, strataPlan, subdivideStations } from "./strataPlan.ts";

type Station = ReturnType<typeof strataPlan>[number];
type Knots = ReturnType<typeof jointKnots>;
type Mode = 0 | 1 | 2 | "collision";
type Row = { y: number; setback: number; lip?: boolean };
const clamp = (value: number, min: number, max: number): number => Math.max(min, Math.min(max, value));

function wallRows(tier: Tier, mode: Mode, relief: number, midRim: boolean): Row[] {
  if (mode === 2 || mode === "collision") return [];
  const { top, bottom, beds } = tier;
  const limit = Math.max(bottom, -6);
  if (top <= limit) return [];
  const anchors: Row[] = [{ y: top, setback: 0 }];
  if (mode === 0) {
    const firstBed = Math.min(top - limit, top - beds[0]!.bottom);
    anchors.push({ y: top - Math.min(0.13, firstBed * 0.42), setback: beds[0]!.setback, lip: true });
    if (firstBed >= 0.46) anchors.push({ y: top - Math.min(0.27, firstBed * 0.6), setback: beds[0]!.setback });
  }
  if (midRim && mode === 1) anchors.push({ y: top - Math.min(0.13, (top - limit) * 0.42), setback: -relief });
  for (const [i, bed] of beds.entries()) {
    if (bed.bottom <= limit + 0.045) break;
    const seam = clamp((bed.setback + beds[i + 1]!.setback) / 2 - relief * 0.66, -relief, relief);
    if (mode === 0) anchors.push({ y: bed.bottom + Math.min(0.11, (bed.top - bed.bottom) / 3), setback: bed.setback });
    anchors.push({ y: bed.bottom, setback: seam });
    if (mode === 0) anchors.push({ y: bed.bottom - Math.min(0.12, (bed.bottom - Math.max(limit, beds[i + 1]!.bottom)) / 2), setback: beds[i + 1]!.setback });
  }
  anchors.push({ y: limit, setback: 0 });
  return anchors.slice(1).flatMap((row, i) => {
    const previous = anchors[i]!;
    const steps = mode === 0 ? Math.ceil((previous.y - row.y) / 0.5) : 1;
    return Array.from({ length: steps }, (_, j) => {
      const t = (j + 1) / steps;
      return { ...row, y: previous.y + (row.y - previous.y) * t, setback: previous.setback + (row.setback - previous.setback) * t };
    });
  }).filter(row => row.y > bottom + 1e-8);
}

function profile(station: Station, tiers: readonly Tier[], rows: readonly Row[][], half: number, seed: number, mode: Mode, capDrop: number, knots?: Knots): Vec3[] {
  const { x, back, backX, fronts, tilts, detail } = station;
  const worn = mode === 0;
  const points: Vec3[] = [[backX, 0, back]];
  const noise = (y: number, z: number) => (
    0.068 * clamp(noise3(x / 1.8, y / 1.8, z / 1.8, seed) * 1.65, -1, 1) +
    0.032 * clamp(noise3(x / 0.6, y / 0.6, z / 0.6, seed + 101) * 1.5, -1, 1)
  ) * detail;
  tiers.forEach(({ top, bottom, wear, beds }, i) => {
    const z = fronts[i]!;
    const start = i === 0 ? back : fronts[i - 1]!;
    const width = z - start;
    const rim = clamp(0.20 + wear * 0.53 + noise(top, z) * 11, 0, 1);
    const inset = worn ? Math.min(width * 0.72, 0.05 + 0.09 * rim) * detail : 0;
    const drop = worn ? Math.min(0.03 + 0.069 * rim, (top - bottom) * 0.2, capDrop) * detail : 0;
    const rimZ = z - inset;
    if (mode === 0) {
      const toe = points.at(-1)![2];
      const inner = rimZ - Math.min(0.3, (rimZ - toe) * 0.62);
      const dip = Math.min(0.08, drop * 0.78, Math.abs(noise(top, inner)) * 1.3);
      const knot = i === 0 ? knots?.[0] : undefined;
      points.push(knot ? [knot.x, top, knot.z] : [x, top - dip, inner]);
    }
    points.push([x, top - drop, rimZ]);
    for (const row of rows[i]!) {
      const lean = tilts[i]! * detail * (1 - 2 * (top - row.y) / (top - bottom));
      const setback = row.setback * detail;
      const push = mode === 0 ? setback + noise(row.y, z) + lean - (row.lip ? inset * 0.54 : 0) : setback * 0.5;
      const skew = mode === 0 ? clamp(noise3(x / 1.8, row.y / 1.8, z / 1.8, seed + 202) * 1.9, -1, 1) *
        0.13 * detail * clamp((half - Math.abs(x)) / 0.4, 0, 1) : 0;
      const offset = clamp(push, -Math.min(0.16, (z - back) * 0.42), 0.16);
      const scale = Math.min(1, 0.177 / Math.max(0.177, Math.hypot(skew, offset)));
      points.push([x + skew * scale, row.y, z + offset * scale]);
    }
    const next = fronts[i + 1];
    const toe = worn && next !== undefined ? clamp(beds.at(-1)!.setback * 0.4, -0.025, (next - z) * 0.1) * detail : 0;
    points.push([x, bottom, z + toe]);
  });
  points.push([backX, tiers.at(-1)!.bottom, back]);
  return mode === "collision" ? points.map(point => point.map(mm) as Vec3) : points;
}

function shelfProfile({ x, back, fronts }: Station, tiers: readonly Tier[], rows: readonly Row[][], seed: number): Vec3[] {
  const points: Vec3[] = [[x, 0, back]];
  for (const [i, { top, bottom }] of tiers.entries()) {
    const z = fronts[i]!;
    points.push([x, top, z]);
    for (const { y, setback } of rows[i]!) {
      const erosion = 0.085 * noise3(x / 0.82, y / 0.55, z / 0.82, seed) +
        0.045 * noise3(x / 0.31, y / 0.35, z / 0.31, seed + 101);
      const offset = clamp(erosion + setback * 0.4, -0.12, 0.10);
      points.push([x, y, z + offset]);
    }
    points.push([x, bottom, z]);
  }
  points.push([x, tiers.at(-1)!.bottom, back]);
  return points;
}

// Ear clipping retains the collinear vertices shared with the loft.
function capTriangles(section: readonly Vec3[], u: number, v: number): number[] {
  const turn = (a: number, b: number, c: number) => {
    const p = section[a]!, q = section[b]!, r = section[c]!;
    return (q[u]! - p[u]!) * (r[v]! - p[v]!) - (q[v]! - p[v]!) * (r[u]! - p[u]!);
  };
  const remaining = section.map((_, i) => i);
  const result: number[] = [];
  while (remaining.length > 2) {
    const ear = remaining.findIndex((b, i) => {
      const a = remaining[(i + remaining.length - 1) % remaining.length]!, c = remaining[(i + 1) % remaining.length]!;
      return turn(a, b, c) > 1e-10 && !remaining.some(k => k !== a && k !== b && k !== c &&
        turn(a, b, k) >= -1e-10 && turn(b, c, k) >= -1e-10 && turn(c, a, k) >= -1e-10);
    });
    if (ear < 0) throw new Error("Invalid strata end profile");
    result.push(remaining[(ear + remaining.length - 1) % remaining.length]!, remaining[ear]!, remaining[(ear + 1) % remaining.length]!);
    remaining.splice(ear, 1);
  }
  return result;
}

function loft(sections: readonly Vec3[][], mode: Mode, jaggedBack: boolean, joints: readonly (Knots | undefined)[], tierToe: number,
  backCuts: readonly number[] | undefined, shelf: boolean) {
  const points: Vec3[] = [], indices: number[] = [];
  const last = sections.length - 1, base = sections[0]!.length - 1;
  const columns = sections.map((section, i) => section.map((point, row) => {
    if (!jaggedBack && i !== 0 && i !== last && (row === base || row === 0)) return -1;
    // A pinched tread shares a vertex between the walls above and below it.
    if (shelf && row > 0 && point.every((value, axis) => value === section[row - 1]![axis])) return points.length - 1;
    return points.push(point) - 1;
  }));
  const first = columns[0]!, end = columns[last]!;
  const triangle = (a: number, b: number, c: number) => {
    const normal = cross(sub(points[b]!, points[a]!), sub(points[c]!, points[a]!));
    if (Math.hypot(...normal) > 1e-10) indices.push(a, b, c);
  };
  const cap = (ring: readonly number[], u: number, v: number, flipped: boolean) => {
    const faces = capTriangles(ring.map(i => points[i]!), u, v);
    for (let j = 0; j < faces.length; j += 3) {
      const a = ring[faces[j]!]!, b = ring[faces[j + 1]!]!, c = ring[faces[j + 2]!]!;
      if (flipped) triangle(a, c, b);
      else triangle(a, b, c);
    }
  };
  const ends = [first, end].map((column, side) => {
    const knots = joints[side];
    const flipped = side === 0;
    const cut = backCuts?.[side];
    if (cut !== undefined) {
      const x = points[column[1]!]![0], floor = points[column[base]!]![1];
      const top = points.push([x, 0, cut]) - 1, bottom = points.push([x, floor, cut]) - 1;
      cap([top, ...column.slice(1, base), bottom], 1, 2, flipped);
      cap([column[0]!, top, bottom, column[base]!], 1, 2, flipped);
      return { top: [top], bottom: [bottom] };
    }
    if (!knots) {
      cap(shelf ? column.filter((vertex, i) => vertex !== column[i - 1]) : column, 1, 2, flipped);
      return { top: [], bottom: [] };
    }
    const crest = mode === 0 ? 2 : 1;
    const add = (point: Vec3) => points.push(point) - 1;
    const upper = knots.map(({ x, z }, i) => i === 0 && mode === 0 ? column[1]! : add([x, 0, z]));
    const floor = points[column[base]!]![1];
    const hasLedges = tierToe < base - 1;
    const atFloor = (i: number) => {
      const [x, , z] = points[i]!;
      return add([x, floor, z]);
    };
    const frontFloor = hasLedges ? atFloor(column[crest]!) : column[tierToe]!;
    const lower = upper.map(atFloor);
    const top = [...upper, column[0]!];
    const bottom = [...lower, column[base]!];
    const wall = (a: number, b: number, c: number) => flipped ? triangle(a, b, c) : triangle(a, c, b);
    // The first panel shares the front wall's rows and the first ledge toe.
    const edge = column.slice(crest, tierToe + 1);
    if (hasLedges) edge.push(frontFloor);
    for (let i = 1; i < edge.length; i++) wall(edge[i - 1]!, upper[0]!, edge[i]!);
    wall(upper[0]!, lower[0]!, frontFloor);
    for (let i = 1; i < top.length; i++) {
      const a = top[i - 1]!, b = top[i]!, c = bottom[i - 1]!, d = bottom[i]!;
      wall(a, b, c);
      wall(b, d, c);
    }
    if (hasLedges) cap([...column.slice(tierToe, base), frontFloor], 1, 2, flipped);
    return { top: (mode === 0 ? upper.slice(1) : upper).reverse(),
      bottom: (hasLedges ? [frontFloor, ...lower] : lower).reverse() };
  });
  for (let i = 1; i <= last; i++) {
    const a = columns[i - 1]!, b = columns[i]!;
    for (let row = 1; row < base - 1; row++) {
      triangle(a[row]!, a[row + 1]!, b[row]!);
      triangle(a[row + 1]!, b[row + 1]!, b[row]!);
    }
    if (jaggedBack) {
      triangle(a[base]!, a[0]!, b[0]!);
      triangle(a[base]!, b[0]!, b[base]!);
    }
    if (backCuts) {
      if (i === 1) cap([a[0]!, ends[0]!.top[0]!, a[1]!, b[1]!, b[0]!], 2, 0, false);
      else if (i === last) cap([a[0]!, a[1]!, b[1]!, ends[1]!.top[0]!, b[0]!], 2, 0, false);
      else {
        triangle(a[0]!, a[1]!, b[0]!);
        triangle(a[1]!, b[1]!, b[0]!);
      }
    }
  }
  if (!jaggedBack) {
    triangle(first[base]!, first[0]!, end[0]!);
    triangle(first[base]!, end[0]!, end[base]!);
  }
  const [left, right] = [ends[0]!, ends[1]!];
  const rear = [...columns].reverse().filter(column => column[0]! >= 0);
  if (!backCuts) cap([...left.top, ...columns.map(column => column[1]!), ...right.top.reverse(), ...rear.map(column => column[0]!)], 2, 0, false);
  if (mode !== "collision" || shelf) {
    cap([...left.bottom, ...columns.map(column => column[base - 1]!), ...right.bottom.reverse(), ...rear.map(column => column[base]!)], 2, 0, true);
  }
  return { points, indices };
}

export function generateStrataRock(shape: StrataShape, input: Readonly<Record<string, unknown>>, vertexCap: number): RockResult {
  const params = normalizeStrata(shape, input);
  const tiers = strataTiers(shape, params);
  const stations = strataPlan(shape, params, tiers);
  const config = strataShape(shape);
  const ledge = shape === "ledge", shelf = shape === "shelf";
  const jaggedBack = shape === "shelf" || strataShape(shape).backWear > 0;
  const terrace = ledge || shelf;
  const ends = [stations[0]!, stations.at(-1)!];
  const backCuts = ledge ? ends.map(({ back, fronts }) => {
    const depth = fronts[0]! - back;
    return mm(back + clamp(depth - strataShape("ledge").bluntEnd - 0.15, depth * 0.06, depth * 0.35));
  }) : undefined;
  const joints = ends.map((station, i) =>
    !jaggedBack && params.strata.end !== (i === 0 ? "left" : "right") ? jointKnots(station, params.strata.seed) : undefined);
  const surface = (mode: Mode, columns: readonly Station[], rows: readonly Row[][]) => loft(
    columns.map((station, i) => shelf ? shelfProfile(station, tiers, rows, params.seed)
      : profile(station, tiers, rows, params.size[0] / 2, params.seed, mode, ledge ? 0.08 : Infinity,
        i === 0 ? joints[0] : i === columns.length - 1 ? joints[1] : undefined)), mode, jaggedBack, joints,
    rows[0]!.length + (mode === 0 && !shelf ? 3 : 2), backCuts, shelf);
  const lods = [];
  for (const lod of ([0, 1, 2] as const).slice(0, params.lods)) {
    const budget = config.triangles[lod];
    const rows = tiers.map(tier => wallRows(tier, lod, params.strata.relief, terrace && tiers.length > 1));
    const columns = lod === 0 ? subdivideStations(stations) : stations;
    const profileSize = 2 + rows.reduce((total, wall) => total + wall.length + (lod === 0 && !shelf ? 3 : 2), 0);
    const verticesBeforeSplit = columns.length * profileSize - (jaggedBack ? 0 : 2 * (columns.length - 2)) + (backCuts ? 4 : 0) +
      joints.reduce((sum, knots) => sum + (knots ? knots.length * 2 + Number(lod !== 0) - Number(tiers.length === 1) : 0), 0);
    const triangles = 2 * verticesBeforeSplit - 4;
    if (triangles > budget) return { ok: false, report: {
      code: "vertex-budget", message: `LOD${lod} requests ${triangles} triangles; cap is ${budget}`, lod,
    } };
    const { points, indices } = surface(lod, columns, rows);
    const body = new MeshBuilder();
    for (const p of points) body.addVertex(p);
    for (let i = 0; i < indices.length; i += 3) body.addTriangle(indices[i]!, indices[i + 1]!, indices[i + 2]!);
    const mesh = splitNormalsByAngle(body.build(), 38);
    const vertices = mesh.positions.length / 3;
    if (vertices > vertexCap) return { ok: false, report: {
      code: "vertex-budget", message: `LOD${lod} requests ${vertices} vertices; cap is ${vertexCap}`,
      lod, requestedVertices: vertices, vertexCap,
    } };
    colorize(mesh);
    lods.push(mesh);
  }
  const collider = rockCollider(lods[0]!.positions);
  if (!collider) return { ok: false, report: { code: "collider-failed", message: "Could not construct a volumetric collider" } };
  const { points, indices } = surface("collision", stations, tiers.map(() => []));
  if (terrace && indices.length / 3 > config.collision) return { ok: false, report: {
    code: "vertex-budget", message: `Collision requests ${indices.length / 3} triangles; cap is ${config.collision}`,
  } };
  const collision = [{ points: points.flat(), indices }];
  return { ok: true, lods, collider, collision, stats: lods.map(meshStats), blocks: 1 };
}

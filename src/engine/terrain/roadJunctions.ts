// Where generated roads meet (roads plan PRI.6). Splines stay separate data; this joins them when the roads are
// built for drawing and collision, so a moved spline moves its junction and nothing is stored.
//
// - Two ends of the same road module at one point are one road: its rings run through the node.
// - An end at another road's edge is a side road. The road it meets runs on unbroken; the side road starts at
//   its mouth, a patch in the main road's surface between two rounded corners. The main road's strips and edge
//   leave the mouth's width open and follow the corners to the side road's own.
// - Two ends of different road modules at one point: the wider road runs on a little past the node, clear of any
//   side road there, and narrows to the other's section in its own surface.
// - An end that meets nothing gets a rounded end.
// - At a lot's entrance (a spline's `entrances`) the kerb drops and the sidewalk slopes down to it.
//
// Everything lies on the terrain (roadGroundFit.ts), so a junction is a problem in the ground plane: heights are
// those of the cross-section above the ground.
import type { Vec3 } from "../../core/index.ts";
import type { RoadSection, RoadSectionPiece } from "../procgen/road/roadSection.ts";
import type { LandscapeSplineMeshChain, SplineEntrance } from "./landscape.ts";
import { CHANGE_LENGTH, joinRoadChains, MEET_REACH, reseamed, runWiderRoadsOn, stubbed, type RoadJunctionChain, type RoadJunctionModule } from "./roadChains.ts";
import { add, distance, dot, flat, frameAt, mix, nearest, pathSegmentLengths, rightOf, samplePathAtDistance, unit, type SampledPath, type Vec2 } from "./roadPath.ts";

export type { RoadJunctionChain, RoadJunctionModule } from "./roadChains.ts";

export type RoadSide = -1 | 1;

/** Distance along both roads from a corner to where its curve starts, metres. */
const CORNER_REACH = 4.5;
const CORNER_RADIUS = [1.2, 14] as const;
/** The corner reach is halved this often when the mouth does not fit. */
const CORNER_TRIES = 3;
/** Road kept between a mouth and the far end of its road, metres. */
const MIN_ROAD = 2;
const ROW_STEP = 0.75;
/** Longest stretch of the main road one mouth opens, metres. */
const MAX_MOUTH = 40;
/** How a side road may reach its mouth: as it lies, or turned in towards the main road, from further and further back. */
const APPROACHES = [{ drop: 0, turnIn: false }, ...[0, 3, 6, 9, 12, 16, 20].map((drop) => ({ drop, turnIn: true }))];
/** Length over which a kerb drops to an entrance, and its height there, metres. */
const DROP_LENGTH = 1;
const DROPPED_KERB = 0.02;
/** An entrance belongs to the road whose levelled edge is at most this far away, metres. */
const ENTRANCE_REACH = 6;
/** How far a junction's corners reach beyond its roads, metres: the ground a build needs. */
export const ROAD_JUNCTION_ROOM = 8;

/** Strips on one side left out between two distances. */
export interface RoadOpening { readonly from: number; readonly to: number; readonly side: RoadSide }

/** Generated surface in the terrain's local frame; `lift` is the height above the ground under each vertex. */
export interface RoadPatch {
  readonly assetId: string;
  /** Index into the module section's materials. */
  readonly material: number;
  readonly positions: number[];
  readonly lifts: number[];
  readonly uvs: number[];
  readonly groundBlend: number[];
  readonly indices: number[];
}

export interface RoadRun {
  readonly chain: LandscapeSplineMeshChain;
  readonly module: RoadJunctionModule;
  readonly name: string;
  /** What is left of the road after its mouths, as distances along the chain. */
  from: number;
  to: number;
  readonly openings: RoadOpening[];
  /** Patches drawn with this run's surface. */
  readonly patches: RoadPatch[];
}

export interface RoadNetwork {
  readonly runs: readonly RoadRun[];
  readonly mouths: readonly { readonly main: string; readonly side: string; readonly at: Vec3; readonly angle: number }[];
  readonly problems: readonly string[];
}

/**
 * Where a run's module copies start and end: its spline points and mouths. A mouth shares the rings between them.
 * A spline point right beside a mouth's end is left out: rings that close would cross in a bend.
 */
export function runCuts({ chain, from, to, openings }: RoadRun): number[] {
  const fixed = [from, to, ...openings.flatMap((opening) => [opening.from, opening.to])].filter((cut) => cut >= from && cut <= to);
  const points = chain.segments.map(({ distanceEnd }) => distanceEnd)
    .filter((cut) => cut > from && cut < to && fixed.every((other) => Math.abs(cut - other) > 0.6));
  return [...fixed, ...points].sort((a, b) => a - b).filter((cut, i, all) => i === 0 || cut - all[i - 1]! > 1e-4);
}

interface Line extends RoadRun {
  readonly path: SampledPath;
  readonly half: number;
  /** Levelled half width, for meeting other ends. */
  readonly reach: number;
  readonly ends: [number | null, number | null];
}

/** The module's copies between two distances: the mesh repeats it at about its own length. */
export function moduleCopies(span: number, length: number, limit: number): number {
  return length > 1e-6 ? Math.min(limit, Math.max(1, Math.round(span / length))) : 1;
}

// ---- surfaces ----

interface SideStrip {
  readonly kind: string;
  readonly assetId: string;
  readonly material: number;
  /** Outward distance from the carriageway edge, height and ground blend, at the curve's start and end. */
  readonly points: readonly { readonly d: Vec2; readonly y: Vec2; readonly blend: Vec2 }[];
}

/** The pieces beyond the carriageway on one side, outwards. */
function sidePieces({ section }: RoadJunctionModule, side: RoadSide): { piece: RoadSectionPiece; points: { d: number; y: number; blend: number }[] }[] {
  const half = section.carriagewayWidth / 2;
  const pieces = section.pieces.filter((piece) => piece.kind !== "carriageway" && piece.points.every(({ x }) => x * side >= half - 1e-6));
  const outward = side === 1 ? pieces : [...pieces].reverse();
  return outward.map((piece) => {
    const points = piece.points.map(({ x, y, groundBlend }) => ({ d: x * side - half, y, blend: groundBlend }));
    return { piece, points: side === 1 ? points : points.reverse() };
  });
}

/** Height of the carriageway where its strips begin. */
const surfaceEdge = ({ pieces }: RoadSection): number => pieces.filter(({ kind }) => kind === "carriageway").at(-1)!.points.at(-1)!.y;

/** Both roads' side strips as one profile: a strip only one road has narrows to nothing at the other. */
function cornerStrips(a: { asset: string; module: RoadJunctionModule; side: RoadSide }, b: { asset: string; module: RoadJunctionModule; side: RoadSide }): SideStrip[] {
  const from = sidePieces(a.module, a.side), to = sidePieces(b.module, b.side);
  const strips: SideStrip[] = [];
  let i = 0, j = 0;
  // A strip with none beside it yet narrows to the carriageway's edge, not to the top of a kerb that stands there.
  let edgeA = { d: 0, y: surfaceEdge(a.module.section) }, edgeB = { d: 0, y: surfaceEdge(b.module.section) };
  while (i < from.length || j < to.length) {
    const one = from[i], other = to[j];
    const same = one && other && one.piece.kind === other.piece.kind && one.points.length === other.points.length;
    // A strip the other road also has, farther out, waits for it: kerb meets kerb past a gutter only one road has.
    const waits = one !== undefined && other !== undefined && to.slice(j).some(({ piece }) => piece.kind === one.piece.kind)
      && !from.slice(i).some(({ piece }) => piece.kind === other.piece.kind);
    // The embedded edge is last on both sides, so an unmatched strip is always taken before it.
    const takeA = same || !other || (!waits && one !== undefined && one.piece.kind !== "edge");
    const takeB = same || !takeA;
    const source = takeA ? { asset: a.asset, entry: one! } : { asset: b.asset, entry: other! };
    strips.push({
      kind: source.entry.piece.kind, assetId: source.asset, material: source.entry.piece.material,
      points: source.entry.points.map((point, k) => {
        const start = takeA ? one!.points[k]! : { ...edgeA, blend: point.blend };
        const end = takeB ? other!.points[k]! : { ...edgeB, blend: point.blend };
        return { d: [start.d, end.d], y: [start.y, end.y], blend: [start.blend, end.blend] };
      }),
    });
    if (takeA) { edgeA = one!.points.at(-1)!; i++; }
    if (takeB) { edgeB = other!.points.at(-1)!; j++; }
  }
  return strips;
}

const patch = (assetId: string, material: number): RoadPatch =>
  ({ assetId, material, positions: [], lifts: [], uvs: [], groundBlend: [], indices: [] });

/** A grid of vertices as triangles that face up; those of a step face the way `facing` gives for their row. */
function grid(target: RoadPatch, rows: number, columns: number, vertex: (row: number, column: number) => { p: Vec2; y: number; lift: number; uv: Vec2; blend: number }, facing?: (row: number) => Vec2): void {
  const first = target.lifts.length;
  for (let row = 0; row <= rows; row++) for (let column = 0; column <= columns; column++) {
    const { p, y, lift, uv, blend } = vertex(row, column);
    target.positions.push(p[0], y, p[1]);
    target.lifts.push(lift);
    target.uvs.push(...uv);
    target.groundBlend.push(blend);
  }
  const at = (i: number): Vec3 => [target.positions[3 * i]!, target.positions[3 * i + 2]!, target.positions[3 * i + 1]! + target.lifts[i]!];
  let area = 0;
  const quads: number[][] = [];
  for (let row = 0; row < rows; row++) for (let column = 0; column < columns; column++) {
    const a = first + row * (columns + 1) + column, b = a + 1, c = a + columns + 1, d = c + 1;
    quads.push([a, c, b], [b, c, d]);
  }
  const turn = ([i, j, k]: number[]): number => {
    const [a, b, c] = [at(i!), at(j!), at(k!)];
    return (b[1] - a[1]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[1] - a[1]);
  };
  /** How far a step's triangle faces along a direction. */
  const step = ([i, j, k]: number[], [x, z]: Vec2): number => {
    const [a, b, c] = [at(i!), at(j!), at(k!)];
    return ((b[2] - a[2]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[2] - a[2])) * x + ((b[0] - a[0]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[0] - a[0])) * z;
  };
  quads.forEach((quad, i) => { area += facing ? step(quad, facing(Math.floor(i / (2 * columns)))) : turn(quad); });
  for (const [a, b, c] of quads) target.indices.push(...(area >= 0 ? [a!, b!, c!] : [a!, c!, b!]));
}

const carriagewayMaterial = ({ section }: RoadJunctionModule): number => section.pieces.find(({ kind }) => kind === "carriageway")!.material;

/** Height of a carriageway above the ground at a lateral distance. */
function carriagewayHeight({ section }: RoadJunctionModule, x: number): number {
  for (const { kind, points } of section.pieces) {
    if (kind !== "carriageway") continue;
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1]!, b = points[i]!;
      if (x >= a.x - 1e-9 && x <= b.x + 1e-9) return mix(a.y, b.y, (x - a.x) / (b.x - a.x || 1));
    }
  }
  return section.pieces.find(({ kind }) => kind === "carriageway")!.points[0]!.y;
}

/** `t`: how far the strips are from their first profile to their second one; absent: as far as along the curve. */
interface CurvePoint { readonly p: Vec2; readonly outward: Vec2; readonly y: number; readonly along: number; readonly t?: number }

/** Strips swept along a curve whose points carry the outward direction. */
function sweepStrips(strips: readonly SideStrip[], curve: readonly CurvePoint[], uv: (along: number, d: number) => Vec2, patches: RoadPatch[]): void {
  const length = curve.at(-1)!.along || 1;
  const lines: { strip: SideStrip; points: SideStrip["points"]; facing?: (row: number) => Vec2; low?: number }[] = strips.map((strip) => ({ strip, points: strip.points }));
  for (let i = 1; i < strips.length; i++) {
    const a = strips[i - 1]!.points.at(-1)!, b = strips[i]!.points[0]!;
    if (Math.abs(a.y[0] - b.y[0]) <= 1e-6 && Math.abs(a.y[1] - b.y[1]) <= 1e-6) continue;
    // A step belongs to its higher strip and faces the lower one.
    const falls = a.y[0] + a.y[1] > b.y[0] + b.y[1], sign = falls ? 1 : -1;
    lines.push({ strip: falls ? strips[i - 1]! : strips[i]!, points: [a, b], low: falls ? 1 : 0, facing: (row) => [curve[row]!.outward[0] * sign, curve[row]!.outward[1] * sign] });
  }
  for (const { strip, points, facing, low } of lines) {
    let target = patches.find((one) => one.assetId === strip.assetId && one.material === strip.material && one !== patches[0]);
    if (!target) patches.push((target = patch(strip.assetId, strip.material)));
    grid(target, curve.length - 1, points.length - 1, (row, column) => {
      const { p, outward, y, along, t = along / length } = curve[row]!;
      const point = points[column]!;
      const d = mix(...point.d, t);
      // A step's texture runs on from the edge of its top down the face, as the module's does.
      const drop = column === low ? Math.abs(mix(...points[0]!.y, t) - mix(...points[1]!.y, t)) * (low ? 1 : -1) : 0;
      return { p: add(p, outward, d), y, lift: mix(...point.y, t), uv: uv(along, d + drop), blend: mix(...point.blend, t) };
    }, facing);
  }
}

// ---- mouths ----

interface SideRoad {
  readonly line: Line;
  readonly end: 0 | 1;
  /** The side road's centre from the junction outwards, run on into the main road. */
  readonly path: SampledPath;
  /** Length of that run, before the road's own end. */
  readonly lead: number;
  readonly limit: number;
  /** Length of the road left out before its mouth. */
  readonly drop: number;
}

interface Corner {
  /** Distance along the main road, and from the junction along the side road, where the curve starts and ends. */
  readonly main: number;
  readonly side: number;
  readonly centre: Vec2;
  readonly radius: number;
}

function sideRoad(main: Line, line: Line, end: 0 | 1, limit: number, { drop, turnIn }: { drop: number; turnIn: boolean }): SideRoad {
  const start = end ? line.path.total - line.to + drop : line.from + drop;
  const whole = pathSegmentLengths(end ? [...line.chain.points].reverse() : line.chain.points);
  const ordered = [samplePathAtDistance(whole, start)!.position, ...whole.pieces.filter(({ endDistance }) => endDistance > start + 1e-6)
    .map(({ start: from, delta }): Vec3 => [from[0] + delta[0], from[1] + delta[1], from[2] + delta[2]])];
  const first = frameAt(pathSegmentLengths(ordered.slice(0, 8)), 0.25);
  const y = ordered[0]![1], step = 0.5, length = 16;
  const run: Vec3[] = [];
  let point = flat(ordered[0]!);
  let heading: Vec2 = [-first.tangent[0], -first.tangent[1]];
  let turning = turnIn;
  for (let walked = 0; walked < length; walked += step) {
    if (turning) {
      const { gap, at } = nearest(main.path, point);
      turning = gap > step;
      const centre = frameAt(main.path, at).point;
      const wanted = unit([centre[0] - point[0], centre[1] - point[1]]);
      const turn = Math.atan2(heading[0] * wanted[1] - heading[1] * wanted[0], dot(heading, wanted));
      const bend = turning ? Math.max(-1, Math.min(1, turn / (step / (line.half + 1.5)))) * step / (line.half + 1.5) : 0;
      heading = [heading[0] * Math.cos(bend) - heading[1] * Math.sin(bend), heading[0] * Math.sin(bend) + heading[1] * Math.cos(bend)];
    }
    point = add(point, heading, step);
    run.push([point[0], y, point[1]]);
  }
  return { line, end, path: pathSegmentLengths([...run.reverse(), ...ordered]), lead: length, limit: length + limit - drop, drop: start };
}

/** The curve between the main road's edge and one edge of the side road. */
function corner(main: Line, window: Vec2, side: RoadSide, branch: SideRoad, edge: RoadSide, radius: number): Corner | null {
  const offset = branch.line.half + radius, wanted = main.half + radius;
  const centreAt = (u: number): Vec2 => {
    const { point, tangent } = frameAt(branch.path, u);
    return add(point, rightOf(tangent), offset * edge);
  };
  const beyond = (u: number): number => nearest(main.path, centreAt(u), ...window).lateral * side - wanted;
  const step = 0.5;
  // From the main road's centre outwards: the first place the circle clears it.
  let from = branch.lead;
  while (from > 0 && nearest(main.path, frameAt(branch.path, from).point, ...window).lateral * side > 0) from -= step;
  if (beyond(Math.max(0, from)) >= 0) return null;
  for (let u = Math.max(0, from) + step; u <= branch.limit; u += step) {
    if (beyond(u) < 0) continue;
    let low = u - step, high = u;
    for (let i = 0; i < 24; i++) {
      const middle = (low + high) / 2;
      if (beyond(middle) < 0) low = middle;
      else high = middle;
    }
    const centre = centreAt(high);
    return { main: nearest(main.path, centre, ...window).at, side: high, centre, radius };
  }
  return null;
}

interface Mouth {
  readonly main: Line;
  readonly side: RoadSide;
  readonly branch: SideRoad;
  readonly angle: number;
  readonly corners: readonly [Corner, Corner];
  /** Interval of the main road, and the side road's own start. */
  readonly from: number;
  readonly to: number;
  readonly port: number;
}

function solveMouth(main: Line, branch: SideRoad, tries: number): Mouth | null {
  const end = frameAt(branch.path, branch.lead);
  const hit = nearest(main.path, end.point);
  const window: Vec2 = [hit.at - 45, hit.at + 45];
  const ahead = frameAt(branch.path, Math.min(branch.limit, branch.lead + 6));
  const side: RoadSide = nearest(main.path, ahead.point, ...window).lateral >= 0 ? 1 : -1;
  const along = frameAt(main.path, hit.at).tangent;
  const angle = Math.acos(Math.max(-1, Math.min(1, dot(along, unit([ahead.point[0] - end.point[0], ahead.point[1] - end.point[1]])))));
  const strips = Math.max(main.module.section.meshExtent[1] - main.half, branch.line.module.section.meshExtent[1] - branch.line.half);
  for (let attempt = 0; attempt < tries; attempt++) {
    const fit = (edge: RoadSide, turn: number): Corner | null => {
      for (let i = attempt; i < tries; i++) {
        const radius = Math.max(CORNER_RADIUS[0], strips + 0.3, Math.min(CORNER_RADIUS[1] / 2 ** i, CORNER_REACH / 2 ** i * Math.tan(turn / 2)));
        const found = corner(main, window, side, branch, edge, radius);
        if (found) return found;
      }
      return null;
    };
    // The edge of the side road that faces forward along the main road has the side road's angle to it.
    const right = rightOf(ahead.tangent);
    const forward: RoadSide = dot(right, along) >= 0 ? 1 : -1;
    const front = fit(forward, angle);
    const back = fit(-forward as RoadSide, Math.PI - angle);
    if (!front || !back || front.main <= back.main + 0.1) continue;
    // The mouth reaches the road itself: the run it is solved on before that is not built.
    const port = Math.max(front.side + 0.25, back.side + 0.25, branch.lead + 0.05);
    if (port > branch.limit || back.main < 0 || front.main > main.path.total - 1e-3 || (back.main < 1e-3 && !main.chain.closed)) continue;
    // Past its mouth the side road stays off the main one.
    const apart = main.half + branch.line.half + 0.2;
    let clear = true;
    for (let u = port; clear && u < Math.min(branch.limit, port + 20); u++) clear = nearest(main.path, frameAt(branch.path, u).point).gap > apart;
    if (clear) return { main, side, branch, angle, corners: [back, front], from: back.main, to: front.main, port };
  }
  return null;
}

/** Distances of the module's rings over an opening of a road: what fills it shares them. */
function ringsOver(line: Line, from: number, to: number, maxCopies: number): number[] {
  const cuts = [from, ...runCuts(line).filter((cut) => cut > from + 1e-4 && cut < to - 1e-4), to];
  return [from, ...cuts.slice(1).flatMap((end, i) => {
    const start = cuts[i]!, steps = moduleCopies(end - start, line.module.length, maxCopies) * line.module.divisions;
    return Array.from({ length: steps }, (_, k) => mix(start, end, (k + 1) / steps));
  })];
}

/** The edge of a road's carriageway on one side. */
function edgePoint({ path, half }: Line, side: RoadSide, at: number): CurvePoint & { at: number } {
  const { point, y, tangent } = frameAt(path, at);
  const right = rightOf(tangent), outward: Vec2 = [right[0] * side, right[1] * side];
  return { p: add(point, outward, half), outward, y, along: 0, at };
}

function buildMouth({ main, side, branch, corners, from, to, port }: Mouth, maxCopies: number): RoadPatch[] {
  const { line } = branch;
  const rings = ringsOver(main, from, to, maxCopies);
  const columns = rings.length - 1;
  const edgeAt = (at: number): CurvePoint & { at: number } => edgePoint(main, side, at);
  const bottom = Array.from({ length: columns + 1 }, (_, i) => edgeAt(rings[i]!));
  const top = frameAt(branch.path, port);
  const right = rightOf(top.tangent);
  // Which edge of the side road the back corner leads to.
  const backEdge: RoadSide = distance(add(top.point, right, line.half), bottom[0]!.p) < distance(add(top.point, right, -line.half), bottom[0]!.p) ? 1 : -1;
  const portAt = (s: number): { p: Vec2; lift: number } => {
    const x = mix(backEdge, -backEdge, s) * line.half;
    return { p: add(top.point, right, x), lift: carriagewayHeight(line.module, x) };
  };

  const curves = corners.map((one, index): CurvePoint[] => {
    const start = bottom[index ? columns : 0]!;
    const edge = (index ? -backEdge : backEdge) as RoadSide;
    const tangentPoint = frameAt(branch.path, one.side);
    const sideRight = rightOf(tangentPoint.tangent);
    const arcEnd: Vec2 = [sideRight[0] * edge, sideRight[1] * edge];
    // The corner's centre lies outwards of both edges; the arc turns from one to the other around it.
    const a = Math.atan2(-start.outward[1], -start.outward[0]);
    let sweep = Math.atan2(-arcEnd[1], -arcEnd[0]) - a;
    while (sweep > Math.PI) sweep -= 2 * Math.PI;
    while (sweep < -Math.PI) sweep += 2 * Math.PI;
    const steps = Math.max(3, Math.ceil(Math.abs(sweep) * one.radius / ROW_STEP), Math.ceil(Math.abs(sweep) / 0.2));
    const points: { p: Vec2; outward: Vec2; y: number }[] = [{ p: start.p, outward: start.outward, y: start.y }];
    for (let i = 1; i <= steps; i++) {
      const direction: Vec2 = [Math.cos(a + sweep * i / steps), Math.sin(a + sweep * i / steps)];
      points.push({ p: add(one.centre, direction, one.radius), outward: [-direction[0], -direction[1]], y: mix(start.y, tangentPoint.y, i / steps) });
    }
    const straight = Math.ceil((port - one.side) / ROW_STEP);
    for (let i = 1; i <= straight; i++) {
      const { point, y, tangent } = frameAt(branch.path, mix(one.side, port, i / straight));
      const sideways = rightOf(tangent);
      const outward: Vec2 = [sideways[0] * edge, sideways[1] * edge];
      points.push({ p: add(point, outward, line.half), outward, y });
    }
    let along = 0;
    return points.map((point, i) => ({ ...point, along: (along += i ? distance(point.p, points[i - 1]!.p) : 0) }));
  });

  const rows = Math.max(2, ...corners.map(({ radius }, i) => Math.ceil(curves[i]!.at(-1)!.along / Math.min(0.5, radius * 0.25))));
  const resampled = curves.map((curve) => Array.from({ length: rows + 1 }, (_, row) => {
    const wanted = curve.at(-1)!.along * row / rows;
    let i = 1;
    while (i < curve.length - 1 && curve[i]!.along < wanted) i++;
    const a = curve[i - 1]!, b = curve[i]!, t = (wanted - a.along) / (b.along - a.along || 1);
    if (row === 0 || row === rows) return curve[row ? curve.length - 1 : 0]!;
    return { p: [mix(a.p[0], b.p[0], t), mix(a.p[1], b.p[1], t)] as Vec2, outward: unit([mix(a.outward[0], b.outward[0], t), mix(a.outward[1], b.outward[1], t)]), y: mix(a.y, b.y, t), along: wanted };
  })) as [CurvePoint[], CurvePoint[]];

  const middle = edgeAt((from + to) / 2);
  const forward = frameAt(main.path, middle.at).tangent;
  /** The main road's own metres, run on over the mouth. */
  const plane = (p: Vec2): Vec2 => {
    const offset: Vec2 = [p[0] - middle.p[0], p[1] - middle.p[1]];
    return [side * (main.half + dot(offset, middle.outward)), middle.at + dot(offset, forward)];
  };
  const edgeLift = carriagewayHeight(main.module, side * main.half);
  const surface = patch(main.chain.assetId, carriagewayMaterial(main.module));
  const patches = [surface];
  // Each row lies along the main road's edge, moved out to the two corner curves, so a mouth on the inside of a
  // bend does not fold over the edge; towards the port it turns into the side road's own section.
  const frames = resampled.map((curve, index) => curve.map(({ p }, row) => {
    const at = row ? nearest(main.path, p, from - 45, to + 45).at : index ? to : from;
    const edge = edgeAt(at).p;
    return { at, offset: [p[0] - edge[0], p[1] - edge[1]] as Vec2 };
  }));
  const along = (row: number, s: number): Vec2 => {
    const [a, b] = [frames[0]![row]!, frames[1]![row]!];
    return add(add(edgeAt(mix(a.at, b.at, s)).p, a.offset, 1 - s), b.offset, s);
  };
  const last = Array.from({ length: columns + 1 }, (_, column) => along(rows, (rings[column]! - from) / (to - from)));
  grid(surface, rows, columns, (row, column) => {
    const t = row / rows, s = (rings[column]! - from) / (to - from);
    const base = bottom[column]!, cap = portAt(s);
    const [left, opposite] = [resampled[0][row]!, resampled[1][row]!];
    const p = row === rows ? cap.p : add(along(row, s), [cap.p[0] - last[column]![0], cap.p[1] - last[column]![1]], t * t);
    const ease = t * t * (3 - 2 * t);
    const own = plane(p), seam = plane(base.p);
    return {
      p, y: mix(mix(left.y, opposite.y, s), mix(base.y, top.y, t), 0.5),
      lift: mix(edgeLift, cap.lift, ease),
      uv: [own[0] + (side * main.half - seam[0]) * (1 - t), own[1] + (base.at - seam[1]) * (1 - t)], blend: 0,
    };
  });
  // The strips take the surface's own vertices along the corners.
  resampled.forEach((curve, index) => {
    const edge = (index ? -backEdge : backEdge) as RoadSide;
    const own = { asset: main.chain.assetId, module: main.module, side };
    // The side road's own frame runs outwards from the junction; its module's may run the other way.
    const outer = (branch.end ? -edge : edge) as RoadSide;
    const strips = cornerStrips(own, { asset: line.chain.assetId, module: line.module, side: outer });
    const start = index ? to : from;
    sweepStrips(strips, curve, (along, d) => [side * (main.half + d), start + (index ? along : -along)], patches);
  });
  return patches;
}

// ---- entrances ----

/** A road's strips beside the carriageway, and the same strips dropped to an entrance; null without a kerb. */
function droppedStrips(line: Line, side: RoadSide): SideStrip[] | null {
  const low = surfaceEdge(line.module.section) + DROPPED_KERB;
  const pieces = sidePieces(line.module, side);
  if (!pieces.some(({ piece, points }) => piece.kind === "kerb" && points.some(({ y }) => y > low))) return null;
  return pieces.map(({ piece, points }, index): SideStrip => {
    // The strip outside the kerb slopes down to it; a kerb at the road's edge takes the edge down with it.
    const afterKerb = pieces[index - 1]?.piece.kind === "kerb";
    const drops = (point: number): boolean => piece.kind === "kerb" || (afterKerb && (piece.kind === "edge" || point === 0));
    return {
      kind: piece.kind, assetId: line.chain.assetId, material: piece.material,
      points: points.map(({ d, y, blend }, i) => ({ d: [d, d], y: [y, drops(i) ? Math.min(y, low) : y], blend: [blend, blend] })),
    };
  });
}

/** Opens the strips at the lots' entrances, and fills the openings; one that a mouth takes is left to the mouth. */
function openEntrances(lines: readonly Line[], entrances: readonly SplineEntrance[], maxCopies: number): void {
  const drops = new Map<Line, { side: RoadSide; from: number; to: number }[]>();
  for (const { position, width } of entrances) {
    let best: { line: Line; room: number; at: number; side: RoadSide } | null = null;
    for (const line of lines) {
      const { gap, at, lateral } = nearest(line.path, flat(position)), room = gap - line.reach;
      if (room < ENTRANCE_REACH && (!best || room < best.room)) best = { line, room, at, side: lateral < 0 ? -1 : 1 };
    }
    if (!best) continue;
    const { line, at, side } = best;
    drops.set(line, [...drops.get(line) ?? [], { side, from: at - width / 2, to: at + width / 2 }]);
  }
  for (const [line, wanted] of drops) {
    const opened: { side: RoadSide; from: number; to: number; strips: SideStrip[] }[] = [];
    for (const side of [-1, 1] as const) {
      const strips = droppedStrips(line, side);
      if (!strips) continue;
      // Entrances with no room for the kerb to rise between them are one.
      const merged: { from: number; to: number }[] = [];
      for (const { from, to } of wanted.filter((one) => one.side === side).sort((a, b) => a.from - b.from)) {
        const last = merged.at(-1);
        if (last && from - last.to < 3 * DROP_LENGTH) last.to = Math.max(last.to, to);
        else merged.push({ from, to });
      }
      for (const { from, to } of merged) {
        const [start, end] = [from - DROP_LENGTH, to + DROP_LENGTH];
        if (start < line.from + 0.1 || end > line.to - 0.1) continue;
        if (line.openings.some((other) => other.side === side && other.from < end + 0.1 && other.to > start - 0.1)) continue;
        opened.push({ side, from, to, strips });
      }
    }
    for (const { side, from, to } of opened) line.openings.push({ side, from: from - DROP_LENGTH, to: to + DROP_LENGTH });
    for (const { side, from, to, strips } of opened) {
      const start = from - DROP_LENGTH;
      const curve = ringsOver(line, start, to + DROP_LENGTH, maxCopies).map((at): CurvePoint => {
        const t = Math.max(0, Math.min(1, 1 - Math.max(from - at, at - to) / DROP_LENGTH));
        return { ...edgePoint(line, side, at), along: at - start, t: t * t * (3 - 2 * t) };
      });
      const patches: RoadPatch[] = [];
      sweepStrips(strips, curve, (along, d) => [side * (line.half + d), start + along], patches);
      line.patches.push(...patches);
    }
  }
}

// ---- ends ----

/** Area of a patch that faces down: a mouth that folds over itself. */
function foldedArea({ positions, indices }: RoadPatch): number {
  let folded = 0;
  for (let i = 0; i < indices.length; i += 3) {
    const [a, b, c] = [indices[i]!, indices[i + 1]!, indices[i + 2]!].map((v): Vec2 => [positions[3 * v]!, positions[3 * v + 2]!]) as [Vec2, Vec2, Vec2];
    folded += Math.max(0, ((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) / 2);
  }
  return folded;
}

/** A half disc over the width of the road, its strips around it. */
function buildEnd(line: Line, end: 0 | 1): RoadPatch[] {
  const at = end ? line.to : line.from;
  const { point, y, tangent } = frameAt(line.path, at);
  const outward: Vec2 = end ? tangent : [-tangent[0], -tangent[1]];
  const right = rightOf(tangent);
  const { half, module } = line;
  const steps = Math.max(8, Math.ceil(Math.PI * half / ROW_STEP));
  const curve = Array.from({ length: steps + 1 }, (_, i): CurvePoint => {
    const turn = Math.PI * i / steps;
    const direction: Vec2 = [right[0] * Math.cos(turn) + outward[0] * Math.sin(turn), right[1] * Math.cos(turn) + outward[1] * Math.sin(turn)];
    return { p: add(point, direction, half), outward: direction, y, along: half * turn };
  });
  const surface = patch(line.chain.assetId, carriagewayMaterial(module));
  const patches = [surface];
  const sign = end ? 1 : -1;
  const plane = (p: Vec2): Vec2 => [dot([p[0] - point[0], p[1] - point[1]], right), at + sign * dot([p[0] - point[0], p[1] - point[1]], outward)];
  const rings = Math.max(1, Math.ceil(half / 1.5));
  grid(surface, rings, steps, (row, column) => {
    const r = row / rings;
    const p = add(point, curve[column]!.outward, half * r);
    return { p, y, lift: carriagewayHeight(module, half * r), uv: plane(p), blend: 0 };
  });
  const own = (side: RoadSide) => ({ asset: line.chain.assetId, module, side });
  sweepStrips(cornerStrips(own(1), own(-1)), curve, (along, d) => [half + d, at + sign * along], patches);
  return patches;
}

// ---- section changes ----

/** The wider road's surface narrowing over the first metres of the road it continues as. */
function buildChange(wide: Line, wideEnd: 0 | 1, narrow: Line, narrowEnd: 0 | 1, length: number): RoadPatch[] {
  const start = frameAt(wide.path, wideEnd ? wide.path.total : 0);
  const base = wideEnd ? wide.path.total : 0, sign = wideEnd ? 1 : -1;
  const away = (tangent: Vec2, forward: boolean): Vec2 => (forward ? tangent : [-tangent[0], -tangent[1]]);
  const first = rightOf(away(start.tangent, wideEnd === 1));
  const rows = Math.max(2, Math.ceil(length / ROW_STEP));
  const ring = Array.from({ length: rows + 1 }, (_, row) => {
    const u = length * row / rows, t = row / rows, ease = t * t * (3 - 2 * t);
    const { point, y, tangent } = frameAt(narrow.path, narrowEnd ? narrow.path.total - u : u);
    const right = rightOf(away(tangent, narrowEnd === 0)), turn = Math.min(1, u / 2);
    return { u, t: ease, point, y, right: unit([mix(first[0], right[0], turn), mix(first[1], right[1], turn)]), half: mix(wide.half, narrow.half, ease) };
  });
  const surface = patch(wide.chain.assetId, carriagewayMaterial(wide.module));
  const patches = [surface];
  grid(surface, rows, 4, (row, column) => {
    const { u, t, point, y, right, half } = ring[row]!, x = column / 2 - 1;
    return {
      p: add(point, right, x * half), y, uv: [x * half, base + sign * u], blend: 0,
      lift: mix(carriagewayHeight(wide.module, x * wide.half), carriagewayHeight(narrow.module, x * narrow.half), t),
    };
  });
  for (const side of [-1, 1] as const) {
    const strips = cornerStrips(
      { asset: wide.chain.assetId, module: wide.module, side: (wideEnd ? side : -side) as RoadSide },
      { asset: narrow.chain.assetId, module: narrow.module, side: (narrowEnd ? -side : side) as RoadSide },
    );
    const curve = ring.map(({ u, point, y, right, half }): CurvePoint =>
      ({ p: add(point, right, side * half), outward: [right[0] * side, right[1] * side], y, along: u }));
    sweepStrips(strips, curve, (along, d) => [side * (mix(wide.half, narrow.half, along / length) + d), base + sign * along], patches);
  }
  return patches;
}

// ---- network ----

/**
 * The roads as they are built: joined, opened at their side roads' mouths, rounded at their ends. `round` gives the
 * line a module follows (roadCentreline.ts) and runs on the joined road, so a node bends like any other point.
 */
export function resolveRoadNetwork(
  chains: readonly RoadJunctionChain[],
  round: (chain: LandscapeSplineMeshChain) => LandscapeSplineMeshChain,
  maxCopies: number,
  entrances: readonly SplineEntrance[] = [],
): RoadNetwork {
  const problems: string[] = [];
  const joined = joinRoadChains(chains);
  const changes = runWiderRoadsOn(joined);
  const tips = joined.flatMap(({ chain }) => (chain.closed ? [] : [chain.points[0]!, chain.points.at(-1)!]));
  const stubs = joined.map((entry, index) => stubbed(entry, joined.filter((_, i) => i !== index)));
  const lines = stubs.map(({ entry, start, end }): Line => {
    const chain = round(reseamed(entry.chain, tips));
    const points = chain.closed ? [...chain.points, chain.points[0]!] : chain.points;
    const path = pathSegmentLengths(points);
    return {
      chain, module: entry.module, name: entry.name, from: start, to: path.total - end, openings: [], patches: [], path,
      half: entry.module.section.carriagewayWidth / 2, reach: entry.module.section.groundWidth / 2,
      ends: chain.closed ? [null, null] : [...entry.ends],
    };
  });
  for (const { wide, wideEnd, narrow, narrowEnd } of changes) {
    const [main, other] = [lines[wide]!, lines[narrow]!];
    const length = Math.min(CHANGE_LENGTH, other.path.total / 3);
    main.patches.push(...buildChange(main, wideEnd, other, narrowEnd, length));
    if (narrowEnd) other.to -= length;
    else other.from += length;
  }
  const bounds = lines.map(({ chain, reach }) => {
    const xs = chain.points.map(([x]) => x), zs = chain.points.map(([, , z]) => z), room = reach + MEET_REACH;
    const limits = (values: number[]): Vec2 => values.reduce<Vec2>(([low, high], v) => [Math.min(low, v), Math.max(high, v)], [Infinity, -Infinity]);
    const [x, z] = [limits(xs), limits(zs)];
    return ([px, pz]: Vec2): boolean => px >= x[0] - room && px <= x[1] + room && pz >= z[0] - room && pz <= z[1] + room;
  });

  const found: { branch: Line; end: 0 | 1; main: Line }[] = [];
  for (const line of lines) for (const end of [0, 1] as const) {
    // An end run on for the side road beside it is that road's main road.
    if (line.ends[end] === null || (end ? line.to < line.path.total : line.from > 0)) continue;
    const tip = frameAt(line.path, end ? line.to : line.from).point;
    let best: { main: Line; gap: number } | null = null;
    lines.forEach((main, index) => {
      if (main === line || !bounds[index]!(tip)) return;
      const { gap, at } = nearest(main.path, tip);
      // Two ends at one node: the wider road runs through, its own end does not meet the other's.
      const tipToTip = !main.chain.closed && (at < 0.5 || at > main.path.total - 0.5);
      if (gap > main.reach + MEET_REACH || (tipToTip && main.half <= line.half)) return;
      if (!best || main.half > best.main.half || (main.half === best.main.half && gap < best.gap)) best = { main, gap };
    });
    if (best) found.push({ branch: line, end, main: (best as { main: Line }).main });
  }

  // A road that is a side road at both ends keeps some of itself between its mouths.
  const both = new Set(found.map(({ branch }) => branch).filter((branch, i, all) => all.indexOf(branch) !== i));
  let mouths: Mouth[] = [];
  const meeting = new Set(found.map(({ branch, end }) => `${lines.indexOf(branch)}/${end}`));
  const solve = (entry: (typeof found)[number]): Mouth | null => {
    const { branch, end, main } = entry;
    const limit = Math.min(60, (both.has(branch) ? branch.path.total / 2 : branch.path.total) - MIN_ROAD / 2);
    for (const way of APPROACHES) {
      if (way.drop > limit - MIN_ROAD) break;
      const mouth = solveMouth(main, sideRoad(main, branch, end, limit, way), CORNER_TRIES);
      if (mouth && mouth.to - mouth.from < MAX_MOUTH && buildMouth(mouth, maxCopies).reduce((sum, one) => sum + foldedArea(one), 0) < 0.01) return mouth;
    }
    return null;
  };
  /** Roads that lie on another one over their whole length; they are not built. */
  const buried = new Set<Line>();
  /** A side road without a mouth stops where it is clear of the main road. */
  const cutOff = ({ branch, end, main }: (typeof found)[number]): void => {
    const apart = main.half + branch.half + 1;
    let at = 0;
    while (at < branch.path.total - MIN_ROAD && nearest(main.path, frameAt(branch.path, end ? branch.path.total - at : at).point).gap < apart) at += 0.5;
    at += branch.half;
    if (at > branch.path.total - MIN_ROAD) {
      buried.add(branch);
      return;
    }
    if (end) branch.to = Math.min(branch.to, branch.path.total - at);
    else branch.from = Math.max(branch.from, at);
    meeting.delete(`${lines.indexOf(branch)}/${end}`);
  };
  for (const entry of found) {
    const mouth = solve(entry);
    if (mouth) mouths.push(mouth);
    else {
      cutOff(entry);
      problems.push(`${entry.branch.name}: no room for its mouth on ${entry.main.name}`);
    }
  }
  // Mouths that overlap on one side of a road cannot both open it: the narrower road ends where it did.
  mouths = mouths.filter((mouth) => {
    const rival = mouths.find((other) => other !== mouth && other.main === mouth.main && other.side === mouth.side
      && other.from < mouth.to && other.to > mouth.from
      && (other.branch.line.half > mouth.branch.line.half || (other.branch.line.half === mouth.branch.line.half && mouths.indexOf(other) < mouths.indexOf(mouth))));
    if (rival) cutOff({ branch: mouth.branch.line, end: mouth.branch.end, main: mouth.main });
    if (rival) problems.push(`${mouth.branch.line.name}: its mouth on ${mouth.main.name} overlaps that of ${rival.branch.line.name}`);
    return !rival;
  });
  mouths = mouths.filter(({ main, branch }) => !buried.has(main) && !buried.has(branch.line));
  for (const mouth of mouths) {
    const { main, branch, side, from, to, port } = mouth;
    const at = port - branch.lead + branch.drop;
    if (branch.end) branch.line.to = branch.line.path.total - at;
    else branch.line.from = at;
    main.openings.push({ from, to, side });
    main.from = Math.min(main.from, from);
    main.to = Math.max(main.to, to);
  }
  openEntrances(lines.filter((line) => !buried.has(line)), entrances, maxCopies);
  for (const mouth of mouths) mouth.main.patches.push(...buildMouth(mouth, maxCopies));

  lines.forEach((line, index) => {
    for (const end of [0, 1] as const) {
      if (line.ends[end] === null || buried.has(line) || meeting.has(`${index}/${end}`)) continue;
      const tip = samplePathAtDistance(line.path, end ? line.to : line.from)!.position;
      const shared = lines.some((other) => other !== line && !other.chain.closed
        && [other.chain.points[0]!, other.chain.points.at(-1)!].some((p) => Math.hypot(p[0] - tip[0], p[2] - tip[2]) < 0.5));
      if (!shared && !line.module.section.tracks.length) line.patches.push(...buildEnd(line, end));
    }
  });
  return {
    runs: lines.filter((line) => !buried.has(line)), problems,
    mouths: mouths.map(({ main, branch, angle, from, to }) => ({
      main: main.name, side: branch.line.name, at: samplePathAtDistance(main.path, (from + to) / 2)!.position, angle: angle * 180 / Math.PI,
    })),
  };
}

// Ported from Forge WebGL src/scene/SceneRuntimeCore.ts. The local frame is the terrain centre.
// Unlike Forge, a bent model repeats along a segment at about its own length (user decision
// 2026-11-25) instead of being stretched over it once: the road follows the curve between a
// segment's points and the model's details keep their length.
import type { Vec3 } from "../../core/index.ts";
import {
  computeLandscapeSplineMeshInstances,
  resolveLandscapeSplineMeshChains,
  type LandscapeSplineMeshChain,
  type ForgeLandscapeSpline,
  type LandscapeSplineMeshInstance,
} from "./landscape.ts";
import type { TerrainSplineMeshSource } from "./terrainSplineMeshes.ts";
import { roundedRoadChain } from "./roadCentreline.ts";
import { deckGap, deckGround } from "./roadDeck.ts";
import { ROAD_COVER_ATTRIBUTE } from "./roadCover.ts";
import { defaultTraffic, ROAD_TRAFFIC, TRAFFIC_AMOUNT, type RoadTraffic } from "./snowUse.ts";
import { fitRoadPartToGround } from "./roadGroundFit.ts";
import { CROSSING_SETBACK, ROAD_MARK_ATTRIBUTE, roadMarkingAt, roadMarkings } from "./roadMarkings.ts";
import { moduleCopies, resolveRoadNetwork, runCuts, type RoadJunctionChain, type RoadNetwork, type RoadPatch, type RoadRun } from "./roadJunctions.ts";
import { ROAD_HOLLOW_ATTRIBUTE, reliefFade, roadReliefAt } from "./roadRelief.ts";
import type { RoadCondition, RoadRelief, RoadSection } from "../procgen/road/roadSection.ts";
import { nearest, pathSegmentLengths, samplePathAtDistance, type SampledPath } from "./roadPath.ts";

export interface RoadMeshAttribute {
  readonly size: number;
  readonly values: Float32Array;
}

/** One drawable piece in model root space. Position has size 3. UV is optional. */
export interface RoadMeshPart {
  readonly attributes: Readonly<Record<string, RoadMeshAttribute>>;
  readonly indices: Uint32Array | null;
}

export interface RoadMeshModel {
  readonly parts: readonly RoadMeshPart[];
  /** A road recipe's straight module: its cross-section, so roads can join, and the part that draws each of its materials. */
  readonly roadModule?: { readonly section: RoadSection; readonly partOf: readonly number[] };
}

export interface RoadMeshDeformPath {
  readonly points: readonly Vec3[];
  readonly scale: Vec3;
  readonly offset: Vec3;
  readonly yawOffset: number;
  readonly bank: number;
  readonly alignToTerrain: boolean;
  readonly distanceStart?: number;
  readonly pathDistanceStart?: number;
  readonly pathDistanceEnd?: number;
}

export interface RoadMeshChunk {
  readonly assetId: string;
  /** Index in the model's parts. */
  readonly part: number;
  /** `x_z` of the local grid cell. */
  readonly cell: string;
  readonly attributes: Readonly<Record<string, RoadMeshAttribute>>;
  readonly indices: Uint32Array;
  /** The road's condition where a segment chose one: its carriageway takes that surface (`RoadSection.surfaces`). */
  readonly condition?: RoadCondition;
  /** The surface strewn over this one, by the `ROAD_COVER_ATTRIBUTE` (roadCover.ts). */
  readonly over?: { readonly assetId: string; readonly part: number };
}

export interface RoadMeshBuild {
  readonly chunks: readonly RoadMeshChunk[];
  readonly instances: readonly LandscapeSplineMeshInstance[];
  readonly problems: readonly string[];
  /** Side roads that found their mouth on a main road. */
  readonly mouths: RoadNetwork["mouths"];
}

const MIN_LENGTH = 1e-6;
const END_RING_TOLERANCE = 1e-5;
const WELD_TOLERANCE = 1e-5;
/** Copies of the model along one segment at most (a tiny model on a long segment). */
const MAX_COPIES = 256;
const WORLD_UP: Vec3 = [0, 1, 0];
const WORLD_FORWARD: Vec3 = [0, 0, 1];

type Extent = { readonly min: number; readonly max: number };
type NormalAt = TerrainSplineMeshSource["normalAt"];
type Rotation = { cosine: number; sine: number };
type BendRelief = { profile: RoadRelief; half: number; fadeAt: (distance: number) => number };

function rotation(degrees: number): Rotation {
  const radians = (degrees * Math.PI) / 180;
  return { cosine: Math.cos(radians), sine: Math.sin(radians) };
}

function forwardExtent(parts: readonly RoadMeshPart[], yaw?: Rotation): Extent {
  let min = Infinity;
  let max = -Infinity;
  for (const { attributes } of parts) {
    const values = attributes.position!.values;
    for (let i = 0; i < values.length; i += 3) {
      const z = yaw ? Math.fround(values[i + 2]! * yaw.cosine - values[i]! * yaw.sine) : values[i + 2]!;
      min = Math.min(min, z);
      max = Math.max(max, z);
    }
  }
  return { min, max };
}

/** Z extent of the whole model, or zero when it has no vertices. */
export function roadModelForwardLength(model: RoadMeshModel): number {
  const { min, max } = forwardExtent(model.parts);
  return Math.max(0, max - min);
}

function vectorAt(values: ArrayLike<number>, offset: number): Vec3 {
  return [values[offset]!, values[offset + 1]!, values[offset + 2]!];
}

function subtract(a: Vec3, b: Vec3): Vec3 {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

function dot(a: Vec3, b: Vec3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function cross(a: Vec3, b: Vec3): Vec3 {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

function normalize(vector: Vec3): Vec3 {
  const inverseLength = 1 / (Math.sqrt(dot(vector, vector)) || 1);
  return [vector[0] * inverseLength, vector[1] * inverseLength, vector[2] * inverseLength];
}

/** A part whose longitudinal UV spans one tile within this share keeps the model-wide 0..1 mapping. */
const UV_TILE_SNAP = 1e-3;

/**
 * The UV component that runs along the model, and its density. A part that spans one UV tile over its own
 * length (Forge's 0..1 road models) continues per model length as before (`perMetre` null); any other density
 * (a generated module authored in metres) is kept per metre.
 */
function resolveLongitudinalSplineUv(positions: Float32Array, uv: RoadMeshAttribute, extent: Extent): { component: 0 | 1; perMetre: number | null } {
  const count = positions.length / 3;
  if (uv.size < 2 || uv.values.length !== count * uv.size || count === 0) return { component: 1, perMetre: null };
  let partMin = Infinity;
  let partMax = -Infinity;
  let sumT = 0;
  let sumU = 0;
  let sumV = 0;
  let sumTT = 0;
  let sumTU = 0;
  let sumTV = 0;
  let sumUU = 0;
  let sumVV = 0;
  const length = extent.max - extent.min;
  for (let i = 0; i < count; i += 1) {
    const z = positions[i * 3 + 2]!;
    partMin = Math.min(partMin, z);
    partMax = Math.max(partMax, z);
    const t = (z - extent.min) / length;
    const u = uv.values[i * uv.size]!;
    const v = uv.values[i * uv.size + 1]!;
    sumT += t;
    sumU += u;
    sumV += v;
    sumTT += t * t;
    sumTU += t * u;
    sumTV += t * v;
    sumUU += u * u;
    sumVV += v * v;
  }
  const covariance = (sumXY: number, sumX: number, sumY: number): number => sumXY - (sumX * sumY) / count;
  const varT = covariance(sumTT, sumT, sumT);
  const varU = covariance(sumUU, sumU, sumU);
  const varV = covariance(sumVV, sumV, sumV);
  const scoreU = varT > 1e-8 && varU > 1e-8 ? Math.abs(covariance(sumTU, sumT, sumU)) / Math.sqrt(varT * varU) : 0;
  const scoreV = varT > 1e-8 && varV > 1e-8 ? Math.abs(covariance(sumTV, sumT, sumV)) / Math.sqrt(varT * varV) : 0;
  const component = scoreU > scoreV ? 0 : 1;
  // Least-squares slope of the chosen component per metre, and the tiles it spans over the part's own length.
  const perMetre = varT > 1e-8 ? Math.abs(covariance(component === 0 ? sumTU : sumTV, sumT, component === 0 ? sumU : sumV)) / varT / length : 0;
  const tiles = perMetre * (partMax - partMin);
  return { component, perMetre: !(tiles > 1e-6) || Math.abs(tiles - 1) < UV_TILE_SNAP ? null : perMetre };
}

/** Bends one part with a shared or part-local yawed Z extent. Drops stale normals and tangents. */
export function deformRoadPart(part: RoadMeshPart, path: RoadMeshDeformPath, normalAt: NormalAt, extent?: Extent): RoadMeshPart | null {
  const yaw = rotation(path.yawOffset);
  return deformPart(part, path, normalAt, extent ?? forwardExtent([part], yaw), yaw, pathSegmentLengths(path.points));
}

function deformPart(
  part: RoadMeshPart,
  path: RoadMeshDeformPath,
  normalAt: NormalAt,
  extent: Extent,
  yaw: Rotation,
  sampledPath: SampledPath,
  fitToGround = false,
  relief?: BendRelief,
): RoadMeshPart | null {
  const sourceLength = extent.max - extent.min;
  const pathStart = path.pathDistanceStart ?? 0;
  const pathEnd = path.pathDistanceEnd ?? sampledPath.total;
  const span = pathEnd - pathStart;
  if (sourceLength <= MIN_LENGTH || sampledPath.total <= MIN_LENGTH || span <= MIN_LENGTH || pathEnd > sampledPath.total + 1e-4) {
    return null;
  }

  const { position, uv, normal: _normal, tangent: _tangent, ...otherAttributes } = part.attributes;
  const values = position!.values.slice();
  for (let i = 0; i < values.length; i += 3) {
    const x = values[i]!;
    const z = values[i + 2]!;
    values[i] = x * yaw.cosine + z * yaw.sine;
    values[i + 2] = z * yaw.cosine - x * yaw.sine;
  }
  const longitudinalUv = uv ? resolveLongitudinalSplineUv(values, uv, extent) : { component: 1, perMetre: null };
  const uvValues = uv?.values.slice();
  const profileHeight = fitToGround ? new Float32Array(values.length / 3) : null;
  const hollow = relief && profileHeight ? new Float32Array(profileHeight.length) : null;
  const groundBlend = relief ? (otherAttributes._groundblend ?? otherAttributes._GROUNDBLEND)?.values : undefined;
  const profileEdge = relief ? Math.fround(relief.half) : 0;
  const distanceStart = path.distanceStart ?? 0;
  const bank = Math.abs(path.bank) > MIN_LENGTH ? rotation(path.bank) : null;

  for (let i = 0; i < values.length; i += 3) {
    const rawT = (values[i + 2]! - extent.min) / sourceLength;
    // Snap near-end rings so floating-point drift cannot give them different frames.
    const t = rawT <= END_RING_TOLERANCE ? 0 : rawT >= 1 - END_RING_TOLERANCE ? 1 : rawT;
    const distance = t * span;
    const sample = samplePathAtDistance(sampledPath, pathStart + distance);
    if (!sample) continue;
    const { position: centre } = sample;
    const tangent = fitToGround ? normalize([sample.tangent[0], 0, sample.tangent[2]]) : sample.tangent;
    const upHint = path.alignToTerrain && !fitToGround ? normalAt(centre[0], centre[2]) : WORLD_UP;
    let right = normalize(cross(upHint, tangent));
    if (dot(right, right) <= 1e-8) right = normalize(cross(WORLD_FORWARD, tangent));
    if (bank) {
      const perpendicular = cross(tangent, right);
      const alongAxis = dot(tangent, right) * (1 - bank.cosine);
      right = [
        right[0] * bank.cosine + perpendicular[0] * bank.sine + tangent[0] * alongAxis,
        right[1] * bank.cosine + perpendicular[1] * bank.sine + tangent[1] * alongAxis,
        right[2] * bank.cosine + perpendicular[2] * bank.sine + tangent[2] * alongAxis,
      ];
    }
    const up = normalize(cross(tangent, right));
    const x = values[i]! * path.scale[0];
    const y = values[i + 1]! * path.scale[1];
    const height = right[1] * x + up[1] * y + path.offset[1];
    values[i] = centre[0] + right[0] * x + (fitToGround ? 0 : up[0] * y) + path.offset[0];
    values[i + 1] = centre[1] + height;
    values[i + 2] = centre[2] + right[2] * x + (fitToGround ? 0 : up[2] * y) + path.offset[2];
    const vertex = i / 3;
    if (profileHeight) {
      profileHeight[vertex] = height;
      // Upright strip faces can have an inward UV offset even though they sit on the edge.
      if (relief && hollow && uv && groundBlend?.[vertex] === 0 && Math.abs(position!.values[i]!) < profileEdge) {
        const u = uv.values[vertex * uv.size]!;
        const along = t === 1 ? pathEnd : pathStart + distance;
        const fade = relief.fadeAt(along);
        if (fade > 0 && Math.abs(u) <= relief.half + 1e-3) {
          const surface = roadReliefAt(relief.profile, relief.half, u, values[i]!, values[i + 2]!);
          profileHeight[vertex] = height + surface.height * fade;
          hollow[vertex] = surface.hollow * fade;
        }
      }
    }
    if (uv && uvValues) uvValues[i / 3 * uv.size + longitudinalUv.component] = longitudinalUv.perMetre === null
      ? (distanceStart + distance) / sourceLength
      : (distanceStart + distance) * longitudinalUv.perMetre;
  }

  const attributes = {
    ...otherAttributes, position: { size: 3, values },
    ...(uv && uvValues ? { uv: { size: uv.size, values: uvValues } } : {}),
    ...(profileHeight ? { profileHeight: { size: 1, values: profileHeight } } : {}),
    ...(hollow ? { [ROAD_HOLLOW_ATTRIBUTE]: { size: 1, values: hollow } } : {}),
  };
  return { attributes, indices: part.indices };
}

interface MeshBuffer {
  attributes: { name: string; size: number; values: number[] }[];
  vertexCount: number;
  indices: number[];
}

// Keep junction and traffic boundaries out of the weld so a change of use
// never changes normals. Only duplicate the shared vertices when writing roaduse.
// roaduse.x is 0 on a paved mouth, 1 for metric UV, 2 for the
// transposed metres of a stone sill. Texture UVs stay as authored.
/** roaduse.x of a strip without the section's own metres (`RoadPatch.corner`). Snow reads it as metric UV, road water does not. */
export const ROAD_CORNER_FRAME = 1.25;
type RunPart = RoadMeshPart & { paved?: boolean; swappedUv?: boolean; corner?: boolean; traffic?: RoadTraffic };
type UseRange = { start: number; end: number; frame: number; traffic: number | undefined; variant: number };
type IndexedPart = RoadMeshPart & { readonly indices: Uint32Array; traffic?: number; ranges?: UseRange[] };

function meshBuffer(source: RoadMeshPart["attributes"]): MeshBuffer {
  return {
    attributes: Object.entries(source).map(([name, { size }]) => ({ name, size, values: [] })),
    vertexCount: 0,
    indices: [],
  };
}

function appendVertex(target: MeshBuffer, source: RoadMeshPart["attributes"], vertex: number): number {
  for (const { name, size, values } of target.attributes) {
    const input = source[name]!.values;
    for (let i = vertex * size; i < (vertex + 1) * size; i += 1) values.push(input[i]!);
  }
  return target.vertexCount++;
}

function finishMesh(buffer: MeshBuffer): IndexedPart {
  return {
    attributes: Object.fromEntries(buffer.attributes.map(({ name, size, values }) => [name, { size, values: Float32Array.from(values) }])),
    indices: Uint32Array.from(buffer.indices),
  };
}

/** Finds the vertex with the same attributes, to the weld tolerance. A road has hundreds of thousands: no strings. */
class WeldIndex {
  private readonly width: number;
  /** Rounded values of every kept vertex, `width` each: its attributes, then whether it is on an upright face. */
  private readonly kept: number[] = [];
  private readonly heads = new Map<number, number>();
  private readonly next: number[] = [];
  private readonly probe: Float64Array;
  constructor(attributes: readonly { readonly size: number }[]) {
    this.width = attributes.reduce((sum, { size }) => sum + size, 1);
    this.probe = new Float64Array(this.width);
  }
  /** The kept vertex like this one, else -1 after keeping it as the next. */
  find(attributes: readonly RoadMeshAttribute[], vertex: number, upright: boolean): number {
    const { width, kept, probe, next } = this;
    let at = 0, hash = upright ? 1 : 0;
    for (const { size, values } of attributes) {
      for (let i = vertex * size; i < (vertex + 1) * size; i += 1) {
        // `+ 0` makes one zero of the two.
        const value = Math.round(values[i]! / WELD_TOLERANCE) + 0;
        probe[at++] = value;
        hash = Math.imul(hash ^ (value | 0), 0x9e3779b1);
        hash ^= hash >>> 15;
      }
    }
    probe[at] = upright ? 1 : 0;
    const head = this.heads.get(hash) ?? -1;
    for (let index = head; index >= 0; index = next[index]!) {
      let i = 0;
      while (i < width && kept[index * width + i] === probe[i]) i += 1;
      if (i === width) return index;
    }
    this.heads.set(hash, next.length);
    next.push(head);
    for (let i = 0; i < width; i += 1) kept.push(probe[i]!);
    return -1;
  }
}

function computeVertexNormals(positions: Float32Array, indices: Uint32Array): Float32Array {
  const normals = new Float32Array(positions.length);
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i]! * 3;
    const b = indices[i + 1]! * 3;
    const c = indices[i + 2]! * 3;
    const middle = vectorAt(positions, b);
    // The cross product's magnitude weights each face by its area.
    const face = cross(subtract(vectorAt(positions, c), middle), subtract(vectorAt(positions, a), middle));
    for (const offset of [a, b, c]) {
      normals[offset] = normals[offset]! + face[0];
      normals[offset + 1] = normals[offset + 1]! + face[1];
      normals[offset + 2] = normals[offset + 2]! + face[2];
    }
  }
  for (let i = 0; i < normals.length; i += 3) normals.set(normalize(vectorAt(normals, i)), i);
  return normals;
}

/** A kerb's upright face: far steeper than any road, bank or ramp. */
function isUpright(positions: Float32Array, a: number, b: number, c: number): boolean {
  const middle = vectorAt(positions, b * 3);
  const face = cross(subtract(vectorAt(positions, c * 3), middle), subtract(vectorAt(positions, a * 3), middle));
  return Math.abs(face[1]) < 0.5 * Math.hypot(...face);
}

/** `creased`: upright faces share no vertex with the tops beside them, so a kerb's edge shades sharp. */
function mergeAndWeld(pieces: Iterable<RunPart>, creased = false): IndexedPart | null {
  const ranges: UseRange[] = [];
  let welded: MeshBuffer | undefined;
  let vertices: WeldIndex | undefined;
  for (const piece of pieces) {
    const target = welded ??= meshBuffer(piece.attributes);
    const start = target.indices.length;
    const index = vertices ??= new WeldIndex(target.attributes);
    const attributes = target.attributes.map(({ name }) => piece.attributes[name]!);
    const count = piece.indices?.length ?? piece.attributes.position!.values.length / 3;
    const positions = piece.attributes.position!.values;
    const vertexAt = (index: number): number => piece.indices?.[index] ?? index;
    const remaps: [(number | undefined)[], (number | undefined)[]] = [[], []];
    function weldVertex(corner: number, upright: boolean): number {
      const vertex = vertexAt(corner), remap = remaps[upright ? 1 : 0];
      const mapped = remap[vertex];
      if (mapped !== undefined) return mapped;
      let weldedIndex = index.find(attributes, vertex, upright);
      if (weldedIndex < 0) weldedIndex = appendVertex(target, piece.attributes, vertex);
      remap[vertex] = weldedIndex;
      return weldedIndex;
    }
    for (let i = 0; i + 2 < count; i += 3) {
      const upright = creased && isUpright(positions, vertexAt(i), vertexAt(i + 1), vertexAt(i + 2));
      const a = weldVertex(i, upright);
      const b = weldVertex(i + 1, upright);
      const c = weldVertex(i + 2, upright);
      if (a !== b && b !== c && c !== a) target.indices.push(a, b, c);
    }
    if ((piece.paved || piece.corner || piece.traffic) && target.indices.length > start) {
      const variant = piece.traffic ? ROAD_TRAFFIC.indexOf(piece.traffic) + 1 : 0;
      ranges.push({ start, end: target.indices.length, frame: piece.swappedUv ? 2 : piece.paved ? 0 : piece.corner ? ROAD_CORNER_FRAME : 1, variant,
        traffic: piece.traffic ? TRAFFIC_AMOUNT[piece.traffic] : undefined });
    }
  }
  if (!welded || welded.indices.length === 0) return null;
  const { attributes, indices } = finishMesh(welded);
  const normals = computeVertexNormals(attributes.position!.values, indices);
  return { attributes: { ...attributes, normal: { size: 3, values: normals } }, indices, ranges };
}

function bendChain(chain: LandscapeSplineMeshChain, model: RoadMeshModel, source: TerrainSplineMeshSource): (IndexedPart | null)[] {
  const points = chain.closed ? [...chain.points, chain.points[0]!] : chain.points;
  const sampledPath = pathSegmentLengths(points);
  const yaw = rotation(chain.yawOffset);
  const extent = forwardExtent(model.parts, yaw);
  function* bendPieces(part: RoadMeshPart): Iterable<RoadMeshPart> {
    for (const { distanceStart, distanceEnd, deck } of chain.segments) {
      for (const [start, end] of copiesBetween(distanceStart, distanceEnd, extent.max - extent.min)) {
        const path = { ...chain, alignToTerrain: chain.alignToTerrain && !deck, points, distanceStart: start, pathDistanceStart: start, pathDistanceEnd: end };
        const piece = deformPart(part, path, source.normalAt, extent, yaw, sampledPath);
        if (piece) yield piece;
      }
    }
  }
  return model.parts.map((part) => mergeAndWeld(bendPieces(part)));
}

function* copiesBetween(from: number, to: number, length: number): Iterable<readonly [number, number]> {
  const span = to - from;
  const copies = moduleCopies(span, length, MAX_COPIES);
  // The last copy ends exactly where the next segment starts.
  for (let copy = 0; copy < copies; copy += 1) {
    yield [from + (span * copy) / copies, copy + 1 === copies ? to : from + (span * (copy + 1)) / copies];
  }
}

/** The part without the strips beyond the carriageway on the given sides. */
function withoutSides(part: RoadMeshPart, half: number, sides: ReadonlySet<number>): RoadMeshPart {
  if (sides.size === 0) return part;
  const values = part.attributes.position!.values;
  const source = part.indices ?? Uint32Array.from({ length: values.length / 3 }, (_, i) => i);
  const indices: number[] = [];
  for (let i = 0; i + 2 < source.length; i += 3) {
    const corners = [source[i]!, source[i + 1]!, source[i + 2]!];
    if (![...sides].some((side) => corners.every((corner) => values[3 * corner]! * side >= half - 1e-3))) indices.push(...corners);
  }
  return { attributes: part.attributes, indices: Uint32Array.from(indices) };
}

/** A generated module uses X metres on every top. Only upright steps stretch
 * U to cover the drop. A longitudinal tile on a 1 m module also resolves to metres. */
function metricRoadUv(part: RoadMeshPart, extent: Extent): boolean {
  const { position, uv } = part.attributes;
  if (uv?.size !== 2) return false;
  const p = position!.values;
  const v = resolveLongitudinalSplineUv(p, uv, extent);
  if (v.component !== 1 || Math.abs((v.perMetre ?? 1 / (extent.max - extent.min)) - 1) >= 1e-5) return false;
  const count = part.indices?.length ?? p.length / 3;
  for (let i = 0; i < count; i += 3) {
    const a = part.indices?.[i] ?? i, b = part.indices?.[i + 1] ?? i + 1, c = part.indices?.[i + 2] ?? i + 2;
    if (p[3 * a] === p[3 * b] && p[3 * a] === p[3 * c]) continue;
    for (let j = i; j < i + 3; j++) {
      const k = part.indices?.[j] ?? j;
      if (Math.abs(p[k * 3]! - uv.values[k * 2]!) > 1e-4) return false;
    }
  }
  return true;
}

/** A junction surface with the attributes of the part it is drawn with. */
function patchPart(surface: RoadPatch, part: RoadMeshPart, marked: boolean): RoadMeshPart {
  const count = surface.lifts.length;
  const attributes: Record<string, RoadMeshAttribute> = {};
  for (const [name, { size }] of Object.entries(part.attributes)) {
    if (name === "normal" || name === "tangent") continue;
    const values = new Float32Array(count * size);
    if (name === "position") for (let i = 0; i < values.length; i++) values[i] = surface.positions[i]! + (i % 3 === 1 ? surface.lifts[(i - 1) / 3]! : 0);
    else if (name === "uv") values.set(surface.uvs);
    else if (name.toLowerCase() === "_groundblend") values.set(surface.groundBlend);
    attributes[name] = { size, values };
  }
  if (marked) attributes[ROAD_MARK_ATTRIBUTE] = { size: 4, values: Float32Array.from({ length: 4 * count }, (_, i) => surface.marks?.[i % 4] ?? 0) };
  if (surface.over) attributes[ROAD_COVER_ATTRIBUTE] = { size: 3, values: Float32Array.from(surface.cover) };
  attributes.profileHeight = { size: 1, values: Float32Array.from(surface.lifts) };
  return { attributes, indices: Uint32Array.from(surface.indices) };
}

interface RunPiece { readonly assetId: string; readonly part: number; readonly over?: RoadMeshChunk["over"]; readonly condition?: RoadCondition | undefined }

/** Whether a module's carriageway carries `ROAD_MARK_ATTRIBUTE`: it has lines, joints or an edge that breaks away. */
const isMarked = ({ section }: NonNullable<RoadMeshModel["roadModule"]>): boolean => !!section.markings || !!section.slabs || !!section.crumble;

const carriagewayPart = ({ section, partOf }: NonNullable<RoadMeshModel["roadModule"]>): number =>
  partOf[section.pieces.find(({ kind }) => kind === "carriageway")!.material]!;

/** A road of the network with its junction surfaces, per model, part and condition. */
function bendRun(run: RoadRun, models: ReadonlyMap<string, RoadMeshModel>, source: TerrainSplineMeshSource): (RunPiece & { mesh: IndexedPart })[] {
  const { chain, openings } = run;
  const model = models.get(chain.assetId)!;
  const points = chain.closed ? [...chain.points, chain.points[0]!] : chain.points;
  const sampledPath = pathSegmentLengths(points);
  const yaw = rotation(chain.yawOffset);
  const extent = forwardExtent(model.parts, yaw);
  const section = model.roadModule!.section;
  const half = section.carriagewayWidth / 2;
  const ground = chain.alignToTerrain && source.ground
    ? deckGround(source.ground, chain, Math.max(-section.meshExtent[0], section.meshExtent[1])) : undefined;
  const whole = chain.closed && run.from === 0 && run.to === sampledPath.total;
  const relief: BendRelief | undefined = ground && section.relief ? {
    profile: section.relief, half,
    // A deck's top lies just below the road: no wheel track is worn into it.
    fadeAt: (along) => {
      const gap = deckGap(chain, along);
      return Math.min(whole ? 1 : reliefFade(along, run.from, run.to), gap < Infinity ? reliefFade(gap, 0, Infinity) : 1);
    },
  } : undefined;
  const cuts = runCuts(run);
  const carriageway = carriagewayPart(model.roadModule!);
  const segmentAt = (distance: number) => chain.segments.find(({ distanceEnd }) => distance <= distanceEnd) ?? chain.segments.at(-1);
  const lines = section.markings && roadMarkings({
    path: sampledPath, from: run.from, to: run.to, closed: whole,
    joined: run.joined, crossings: run.crossings ?? [], openings: openings.filter(({ mouth }) => mouth),
  }, section.markings);
  /** A bent piece's lines; its UV runs in metres along the road. */
  const marked = (piece: RoadMeshPart, open: ReadonlySet<number>, middle: number): RoadMeshPart => {
    if (!isMarked(model.roadModule!)) return piece;
    const { size, values: uvs } = piece.attributes.uv!;
    const values = new Float32Array(uvs.length / size * 4), frame = 1 + (open.has(-1) ? 1 : 0) + (open.has(1) ? 2 : 0);
    // Cuts isolate the setback on each side. Both copies of a boundary ring keep their own paint.
    const crossing = lines?.crossings?.find(({ from, to }) => middle >= from - CROSSING_SETBACK && middle <= to + CROSSING_SETBACK);
    let last = Number.NaN, at: ReturnType<typeof roadMarkingAt> = { centre: 0, left: 0, right: 0 };
    for (let i = 0; i < values.length / 4; i++) {
      const distance = uvs[i * size + 1]!;
      if (lines && !crossing && distance !== last) {
        // Sample just inside a cut so float32 UV rounding cannot blank the last painted ring.
        const inward = Math.max(-0.001, Math.min(0.001, middle - distance));
        at = roadMarkingAt(lines, lines.crossings?.length ? distance + inward : distance);
        last = distance;
      }
      values.set(crossing ? [-1, crossing.from, crossing.to, frame] : [at.centre, at.left, at.right, frame], 4 * i);
    }
    return { ...piece, attributes: { ...piece.attributes, [ROAD_MARK_ATTRIBUTE]: { size: 4, values } } };
  };
  const pieces = new Map<string, RunPiece & { list: RunPart[]; metric: boolean }>();
  const push = ({ assetId, part, over, condition }: RunPiece, piece: RoadMeshPart, traffic?: RoadTraffic, patch?: RoadPatch): void => {
    const key = `${assetId}|${part}|${over ? `${over.assetId}|${over.part}` : ""}|${condition ?? ""}|${patch?.swappedUv ?? false}`;
    const entry = pieces.get(key);
    if (models.get(assetId)!.roadModule!.section.relief && !piece.attributes[ROAD_HOLLOW_ATTRIBUTE]) {
      const values = new Float32Array(piece.attributes.position!.values.length / 3);
      piece = { ...piece, attributes: { ...piece.attributes, [ROAD_HOLLOW_ATTRIBUTE]: { size: 1, values } } };
    }
    const fitted = ground ? fitRoadPartToGround(piece, ground) : piece;
    const item: RunPart = traffic || (patch && (!patch.strip || patch.corner))
      ? { ...fitted, paved: !!patch && !patch.strip && !patch.lanes, swappedUv: !!patch?.swappedUv, corner: !!patch?.corner, ...(traffic ? { traffic } : {}) } : fitted;
    if (entry) entry.list.push(item);
    else {
      // Legacy tiled models cannot supply this frame. A generated sill
      // always uses metres, regardless of the kerb material's original UVs.
      const parts = models.get(assetId)!.parts;
      const metric = chain.alignToTerrain && chain.yawOffset === 0 && chain.scale[0] === 1
        && (patch?.swappedUv || metricRoadUv(parts[part]!, forwardExtent(parts)));
      pieces.set(key, { assetId, part, ...(over ? { over } : {}), ...(condition ? { condition } : {}), list: [item], metric });
    }
  };
  for (let i = 1; i < cuts.length; i++) {
    const [from, to] = [cuts[i - 1]!, cuts[i]!];
    if (to - from <= 1e-4) continue;
    const middle = (from + to) / 2;
    const sides = new Set(openings.filter((opening) => middle > opening.from && middle < opening.to).map(({ side }) => side));
    const parts = model.parts.map((part) => withoutSides(part, half, sides));
    for (const [start, end] of copiesBetween(from, to, extent.max - extent.min)) {
      const path = { ...chain, points, distanceStart: start, pathDistanceStart: start, pathDistanceEnd: end };
      const segment = segmentAt((start + end) / 2);
      parts.forEach((part, index) => {
        const piece = deformPart(part, path, source.normalAt, extent, yaw, sampledPath, ground !== undefined, relief);
        if (!piece) return;
        if (index === carriageway) push({ assetId: chain.assetId, part: index, condition: section.surfaces && segment?.condition }, marked(piece, sides, middle), segment?.traffic);
        else push({ assetId: chain.assetId, part: index }, piece, segment?.traffic);
      });
    }
  }
  for (const surface of run.patches) {
    const { roadModule, parts } = models.get(surface.assetId)!;
    const part = roadModule!.partOf[surface.material]!;
    const paved = part === carriagewayPart(roadModule!);
    const piece = patchPart(surface, parts[part]!, paved && isMarked(roadModule!));
    if (!ground) delete (piece.attributes as Record<string, RoadMeshAttribute>).profileHeight;
    const over = surface.over && { assetId: surface.over.assetId, part: models.get(surface.over.assetId)!.roadModule!.partOf[surface.over.material]! };
    const segment = surface.assetId === chain.assetId && surface.positions.length
      ? segmentAt(nearest(sampledPath, [surface.positions[0]!, surface.positions[2]!]).at) : undefined;
    const condition = paved && section.surfaces ? segment?.condition : undefined;
    push({ assetId: surface.assetId, part, ...(over ? { over } : {}), condition }, piece, segment?.traffic, surface);
  }
  return Array.from(pieces.values()).flatMap(({ list, metric, ...piece }) => {
    const mesh = mergeAndWeld(list, true);
    if (mesh && metric) mesh.traffic = defaultTraffic(models.get(piece.assetId)!.roadModule!.section);
    return mesh ? [{ ...piece, mesh }] : [];
  });
}

interface ChunkBuffer {
  assetId: string;
  part: number;
  cell: string;
  over?: RoadMeshChunk["over"];
  condition?: RoadCondition;
  mesh: MeshBuffer;
  use?: number[];
}

function splitIntoCells(
  source: IndexedPart,
  assetId: string,
  part: number,
  cellSize: number,
  chunks: Map<string, ChunkBuffer>,
  over?: RoadMeshChunk["over"],
  condition?: RoadCondition,
): void {
  const { attributes, indices } = source;
  const positions = attributes.position!.values;
  const layout = Object.keys(attributes).sort().map((name) => [name, attributes[name]!.size]);
  const cells = new Map<string, { mesh: MeshBuffer; use: number[] | undefined; remap: Map<number, number> }>();
  let range = 0;
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i]!;
    const b = indices[i + 1]!;
    const c = indices[i + 2]!;
    const x = (positions[a * 3]! + positions[b * 3]! + positions[c * 3]!) / 3;
    const z = (positions[a * 3 + 2]! + positions[b * 3 + 2]! + positions[c * 3 + 2]!) / 3;
    const cell = `${Math.floor(x / cellSize)}_${Math.floor(z / cellSize)}`;
    let target = cells.get(cell);
    if (!target) {
      const key = JSON.stringify([assetId, part, cell, layout, over ?? null, condition ?? null, source.traffic !== undefined]);
      let chunk = chunks.get(key);
      if (!chunk) {
        chunk = { assetId, part, cell, ...(over ? { over } : {}), ...(condition ? { condition } : {}), mesh: meshBuffer(attributes) };
        chunks.set(key, chunk);
      }
      target = { mesh: chunk.mesh, use: source.traffic === undefined ? undefined : chunk.use ??= [], remap: new Map() };
      cells.set(cell, target);
    }
    while (source.ranges?.[range] && i >= source.ranges[range]!.end) range++;
    const next = source.ranges?.[range];
    const use = target.use && next && i >= next.start ? next : undefined;
    const frame = use?.frame ?? 1;
    // A corner strip keeps its own copy of the ring it shares with the road.
    const variant = (use?.variant ?? 0) + (frame === ROAD_CORNER_FRAME ? ROAD_TRAFFIC.length + 1 : 0);
    const offset = variant * (positions.length / 3);
    for (const vertex of [a, b, c]) {
      const key = frame ? vertex + offset : ~(vertex + offset);
      let index = target.remap.get(key);
      if (index === undefined) {
        index = appendVertex(target.mesh, attributes, vertex);
        target.use?.push(frame, use?.traffic ?? source.traffic!);
        target.remap.set(key, index);
      }
      target.mesh.indices.push(index);
    }
  }
}

/**
 * A chain as the road network reads it. An end inside its spline meets nothing (an older level's bridge), unless another road
 * module goes on from there.
 */
function roadChain(chain: LandscapeSplineMeshChain, spline: ForgeLandscapeSpline, models: ReadonlyMap<string, RoadMeshModel>, length: number): RoadJunctionChain {
  const model = models.get(chain.assetId)!;
  const tips = [spline.points[0]!, spline.points.at(-1)!, ...spline.points.filter(({ id }) => spline.segments.some(({ startPointId, endPointId, mesh }) =>
    (startPointId === id || endPointId === id) && mesh?.enabled && mesh.assetId !== chain.assetId && models.get(mesh.assetId)?.roadModule))];
  const width = (point: Vec3): number | null => tips.find(({ position }) => Math.hypot(
    position[0] - point[0], position[1] - point[1], position[2] - point[2]) < 1e-3)?.width ?? null;
  const rings = new Set(model.parts.flatMap(({ attributes }) => {
    const { values } = attributes.position!;
    return Array.from({ length: values.length / 3 }, (_, i) => Math.round(values[3 * i + 2]! * 1e3));
  })).size;
  return {
    chain, name: spline.name || spline.id, ends: [width(chain.points[0]!), width(chain.points.at(-1)!)],
    module: { section: model.roadModule!.section, length, divisions: Math.max(1, rings - 1) },
  };
}

export function buildRoadMeshes(
  source: TerrainSplineMeshSource,
  models: ReadonlyMap<string, RoadMeshModel>,
  options: { readonly cellSize: number; readonly collisionOnly?: boolean },
): RoadMeshBuild {
  const chunks = new Map<string, ChunkBuffer>();
  const instances: LandscapeSplineMeshInstance[] = [];
  const problems: string[] = [];
  const roads: RoadJunctionChain[] = [];
  const meshForwardLengths = new Map(Array.from(models, ([assetId, model]) => [assetId, roadModelForwardLength(model)]));
  for (const authored of source.splines) {
    if (authored.hidden) continue;
    const spline = options.collisionOnly ? {
      ...authored,
      segments: authored.segments.map((segment) => segment.mesh?.collision === false
        ? { ...segment, mesh: { ...segment.mesh, enabled: false } }
        : segment),
    } : authored;
    const recordProblem = (error: unknown): void => {
      problems.push(`${spline.name || spline.id}: ${error instanceof Error ? error.message : String(error)}`);
    };
    try {
      // Preserve curve neighbours while skipping normal queries for unloaded assets.
      const segments = spline.segments.map((segment) => segment.mesh && !models.has(segment.mesh.assetId)
        ? { ...segment, mesh: { ...segment.mesh, enabled: false } }
        : segment);
      const placed = computeLandscapeSplineMeshInstances({ ...spline, segments }, { normalAt: source.normalAt, meshForwardLengths });
      for (const instance of placed) instances.push(instance);
    } catch (error) {
      recordProblem(error);
    }
    for (const chain of resolveLandscapeSplineMeshChains(spline, spline.smooth ? 32 : 1)) {
      const model = models.get(chain.assetId);
      if (!model) continue;
      if (model.roadModule) {
        roads.push(roadChain(chain, spline, models, meshForwardLengths.get(chain.assetId)!));
        continue;
      }
      try {
        // Finish all parts before publishing any triangles from this chain.
        const parts = bendChain(chain, model, source);
        for (const [part, mesh] of parts.entries()) {
          if (mesh) splitIntoCells(mesh, chain.assetId, part, options.cellSize, chunks);
        }
      } catch (error) {
        recordProblem(error);
      }
    }
  }
  const entrances = source.splines.flatMap((spline) => (spline.hidden ? [] : spline.entrances ?? []));
  const crossings = source.splines.flatMap((spline) => (spline.hidden ? [] : spline.crossings ?? []));
  const network = resolveRoadNetwork(roads, roundedRoadChain, MAX_COPIES, entrances, crossings);
  problems.push(...network.problems);
  for (const run of network.runs) {
    try {
      for (const { assetId, part, over, condition, mesh } of bendRun(run, models, source)) splitIntoCells(mesh, assetId, part, options.cellSize, chunks, over, condition);
    } catch (error) {
      problems.push(`${run.name}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  return {
    mouths: network.mouths,
    chunks: Array.from(chunks.values(), ({ assetId, part, cell, over, condition, mesh, use }) => {
      if (use) mesh.attributes.push({ name: "roaduse", size: 2, values: use });
      return { assetId, part, cell, ...(over ? { over } : {}), ...(condition ? { condition } : {}), ...finishMesh(mesh) };
    }),
    instances,
    problems,
  };
}

// World-space detail sources. Sampling never edits the saved terrain or depends on tile residency.
import { SplineCorridorIndex, splineToPolyline, type ForgeLandscapeSplinePoint, type LandscapeSplinePolylineSample } from "./landscape.ts";
import { landscapeBrushFalloff } from "./landscapeBrush.ts";
import { lakeBedDistance, type BedPoint } from "./lakeBed.ts";
import { mix } from "./roadPath.ts";
import { padBounds } from "./terrainPads.ts";
import { TERRAIN_MAX_LAYERS, type TerrainWorldBounds } from "./terrainTypes.ts";

interface Identity {
  /** Unique region id. Several regions can derive from the same source (e.g. a saved spline id). */
  readonly id: string;
  readonly source: string;
  readonly version: number;
  /** Larger priorities go on top. Equal priorities are applied in ascending code unit order of id. */
  readonly priority: number;
}

interface Channels {
  /** Metres. Omitted or at least the base spacing leaves that channel untouched. */
  readonly geometrySpacing?: number;
  readonly paintSpacing?: number;
}

export interface SurfaceEffect {
  id: string;
  /** Signed metres from the shape's edge, negative inside. */
  distance: number;
  influence: number;
  /** Absolute world height or relative metres, both before applying influence. */
  targetHeight?: number;
  heightDelta?: number;
  /** Complete normalized reconstruction of the base paint, before additive edits. */
  targetWeights?: readonly number[];
  /** Generated layer coverage, or an additive Landscape brush operation. */
  layer?: number;
  operation?: "paint" | "erase";
  strength?: number;
}

export interface SurfaceRegion extends Identity, Channels {
  /** A reconstruction of a particular bake must not override subsequent tile edits. */
  readonly discardOnEdit?: boolean;
  readonly transition: number;
  /** Inclusive world XZ bounds including the transition. */
  readonly bounds: TerrainWorldBounds;
  /** Closed footprint test for a quadtree patch. Custom regions may conservatively use bounds. */
  intersects?(box: TerrainWorldBounds): boolean;
  /** Conservative rejection before sampling base paint. */
  paintCandidate?(x: number, z: number): boolean;
  /** Conservative world target and additive displacement for visibility, before influence. */
  readonly heightRange?: readonly [number, number];
  readonly heightDelta?: number;
  readonly heightDeltaRange?: readonly [number, number];
  /** Parts of one continuous bed share a single height blend and must have the same priority. */
  readonly bedId?: string;
  /** Absolute reconstructions can fade earlier generated detail back into their edges. */
  sample(x: number, z: number, base?: SurfacePoint, generatedDelta?: number): SurfaceEffect | null;
}

export interface SurfacePoint {
  height: number;
  /** Normalised, in terrain layer order. Untouched channels retain the original array. */
  weights: readonly number[];
  geometrySpacing: number;
  paintSpacing: number;
}

export type SurfaceBrush = Identity & {
  x: number; z: number; radius: number;
  /** Positive falloff exponent as in Landscape. Strength in metres for raise/lower, otherwise (0, 1]. */
  falloff: number; strength: number;
} & (
  | { operation: "raise" | "lower"; geometrySpacing: number }
  | { operation: "flatten"; geometrySpacing: number; height: number }
  | { operation: "paint" | "erase"; paintSpacing: number; layer: number }
);

interface Profile extends Identity, Channels {
  transition: number;
  layer?: number;
  bedId?: string;
}

export interface SurfacePolygon extends Profile {
  polygon: readonly (readonly [number, number])[];
  /** World height at the first vertex and optional vertical rise per horizontal metre. */
  height?: number;
  slopeX?: number;
  slopeZ?: number;
}

export interface SurfaceSpline extends Profile {
  points: readonly { x: number; z: number; height: number; width: number }[];
  smooth?: boolean;
  /** Ordered [fraction of half-width, offset in metres], mirrored about the centre. */
  section?: readonly (readonly [number, number])[];
  /** Open spans [start, end] in metres along the resolved XZ curve. Both abutments stay on land. */
  bridges?: readonly (readonly [number, number])[];
}

function check(ok: boolean, field: string): asserts ok {
  if (!ok) throw new Error("Invalid surface region " + field);
}

const positive = (n: number) => Number.isFinite(n) && n > 0;
const named = (s: string) => typeof s === "string" && s.trim().length > 0;
const validLayer = (n: number) => Number.isInteger(n) && n >= 0 && n < TERRAIN_MAX_LAYERS;

function discTouches(b: TerrainWorldBounds, x: number, z: number, radius: number): boolean {
  const dx = Math.max(b.minX - x, 0, x - b.maxX), dz = Math.max(b.minZ - z, 0, z - b.maxZ);
  return dx * dx + dz * dz <= radius * radius;
}

// The projection interval of the box along the segment also lets a spline
// exclude a patch entirely inside a bridge without sampling its vertices.
function segmentTouches(
  b: TerrainWorldBounds, x: number, z: number, endX: number, endZ: number,
  radius: number, endRadius = radius,
  masked?: (t0: number, t1: number) => boolean,
): boolean {
  const dx = endX - x, dz = endZ - z, length2 = dx * dx + dz * dz;
  const x0 = b.minX - x, x1 = b.maxX - x, z0 = b.minZ - z, z1 = b.maxZ - z;
  const lo = Math.min(dx * x0, dx * x1) + Math.min(dz * z0, dz * z1);
  const hi = Math.max(dx * x0, dx * x1) + Math.max(dz * z0, dz * z1);
  const t0 = Math.max(0, Math.min(1, lo / length2)), t1 = Math.max(0, Math.min(1, hi / length2));
  if (masked?.(t0, t1)) return false;
  if (lo <= 0 && discTouches(b, x, z, radius)) return true;
  if (hi >= length2 && discTouches(b, endX, endZ, endRadius)) return true;
  if (lo > length2 || hi < 0) return false;
  // Separating axes of the box and the strip. Use the widest radius in
  // the projected interval for a conservative bound on a taper.
  const r = mix(radius, endRadius, radius > endRadius ? t0 : t1);
  const length = Math.sqrt(length2);
  const rx = Math.abs(dz) * r / length, rz = Math.abs(dx) * r / length;
  return x0 <= Math.max(dx, 0) + rx && x1 >= Math.min(dx, 0) - rx
    && z0 <= Math.max(dz, 0) + rz && z1 >= Math.min(dz, 0) - rz
    && Math.min(dx * z0, dx * z1) - Math.max(dz * x0, dz * x1) <= r * length
    && Math.max(dx * z0, dx * z1) - Math.min(dz * x0, dz * x1) >= -r * length;
}

function identity({ id, source, version, priority }: Identity): Identity {
  check(named(id) && named(source), "id or source");
  check(Number.isSafeInteger(version) && version > 0, "version");
  check(Number.isFinite(priority), "priority");
  return { id, source, version, priority };
}

export function createBrushRegion(brush: SurfaceBrush): SurfaceRegion {
  const { id, x, z, radius, strength, falloff, operation } = brush;
  check(Number.isFinite(x) && Number.isFinite(z) && positive(radius), "brush bounds");
  check(positive(falloff) && positive(strength) && (operation === "raise" || operation === "lower" || strength <= 1), "brush strength or falloff");
  let effect: Partial<SurfaceEffect>;
  let channels: Channels;
  if (brush.operation === "paint" || brush.operation === "erase") {
    check(positive(brush.paintSpacing) && validLayer(brush.layer), "brush paint");
    channels = { paintSpacing: brush.paintSpacing };
    effect = { operation: brush.operation, layer: brush.layer, strength };
  } else {
    check("geometrySpacing" in brush && positive(brush.geometrySpacing), "brush geometry");
    channels = { geometrySpacing: brush.geometrySpacing };
    if (brush.operation === "flatten") {
      check(Number.isFinite(brush.height), "flatten height");
      effect = { targetHeight: brush.height };
    } else {
      check(operation === "raise" || operation === "lower", "brush operation");
      effect = { heightDelta: operation === "raise" ? strength : -strength };
    }
  }
  return {
    ...identity(brush), ...channels, transition: radius,
    ...(effect.heightDelta !== undefined ? { heightDelta: effect.heightDelta } : {}),
    ...(effect.targetHeight !== undefined ? { heightRange: [effect.targetHeight, effect.targetHeight] as const } : {}),
    intersects: box => discTouches(box, x, z, radius),
    bounds: { minX: x - radius, minZ: z - radius, maxX: x + radius, maxZ: z + radius },
    sample(wx, wz) {
      const r = Math.hypot(wx - x, wz - z);
      const influence = landscapeBrushFalloff(r, radius, falloff) * (operation === "flatten" ? strength : 1);
      return influence > 0 ? { id, distance: r - radius, influence, ...effect } : null;
    },
  };
}

function checkProfile(profile: Profile): void {
  const { geometrySpacing, paintSpacing, transition, layer, bedId } = profile;
  check(Number.isFinite(transition) && transition >= 0, "transition");
  check(geometrySpacing !== undefined || paintSpacing !== undefined, "channels");
  check(geometrySpacing === undefined || positive(geometrySpacing), "geometry spacing");
  check(paintSpacing === undefined || (positive(paintSpacing) && layer !== undefined && validLayer(layer)), "paint");
  check(bedId === undefined || (geometrySpacing !== undefined && named(bedId)), "bed");
}

function profileRegion(
  profile: Profile, bounds: TerrainWorldBounds,
  heightRange: readonly [number, number], intersects: (box: TerrainWorldBounds) => boolean,
  at: (x: number, z: number) => { distance: number; influence: number; height: number } | null,
): SurfaceRegion {
  const { id, geometrySpacing, paintSpacing, transition, layer, bedId } = profile;
  return {
    ...identity(profile), bounds, transition, intersects,
    ...(bedId === undefined ? {} : { bedId }),
    ...(geometrySpacing === undefined ? {} : { geometrySpacing, heightRange }),
    ...(paintSpacing === undefined ? {} : { paintSpacing }),
    sample(x, z) {
      const hit = at(x, z);
      if (!hit) return null;
      const effect: SurfaceEffect = { id, distance: hit.distance, influence: hit.influence };
      if (geometrySpacing !== undefined) effect.targetHeight = hit.height;
      if (paintSpacing !== undefined) effect.layer = layer!;
      return effect;
    },
  };
}

export function createPolygonRegion(input: SurfacePolygon): SurfaceRegion {
  checkProfile(input);
  const { transition, slopeX = 0, slopeZ = 0, height = 0 } = input;
  check(input.geometrySpacing === undefined || Number.isFinite(input.height), "polygon height");
  check(Number.isFinite(slopeX) && Number.isFinite(slopeZ), "polygon slope");
  const polygon: BedPoint[] = [];
  // lakeBedDistance closes the ring itself and expects non-zero edges.
  for (const [x, z] of input.polygon) {
    check(Number.isFinite(x) && Number.isFinite(z), "polygon vertex");
    const prev = polygon.at(-1);
    if (!prev || prev[0] !== x || prev[1] !== z) polygon.push([x, z]);
  }
  check(polygon.length >= 3, "polygon");
  const [ox, oz] = polygon[0]!;
  if (polygon.at(-1)![0] === ox && polygon.at(-1)![1] === oz) polygon.pop();
  check(polygon.length >= 3, "polygon");
  const bounds = padBounds({ polygon, height, falloff: transition }, 0);
  const y = (x: number, z: number) => height + slopeX * (x - ox) + slopeZ * (z - oz);
  const corners = [y(bounds.minX, bounds.minZ), y(bounds.minX, bounds.maxZ), y(bounds.maxX, bounds.minZ), y(bounds.maxX, bounds.maxZ)];
  const intersects = (box: TerrainWorldBounds) => lakeBedDistance(polygon, box.minX, box.minZ) >= 0
    || polygon.some(([x, z], i) => {
      const next = polygon[(i + 1) % polygon.length]!;
      return segmentTouches(box, x, z, next[0], next[1], transition);
    });
  return profileRegion(input, bounds, [Math.min(...corners), Math.max(...corners)], intersects, (x, z) => {
    const distance = -lakeBedDistance(polygon, x, z);
    if (distance > 0 && distance >= transition) return null;
    const t = distance <= 0 ? 1 : 1 - distance / transition;
    return { distance, influence: t * t * (3 - 2 * t), height: y(x, z) };
  });
}

export function createSplineRegion(input: SurfaceSpline): SurfaceRegion {
  checkProfile(input);
  const { id, transition, smooth = false } = input;
  check(input.points.length >= 2, "spline points");
  const points = input.points.map(({ x, z, height, width }, i): ForgeLandscapeSplinePoint => {
    check(Number.isFinite(x) && Number.isFinite(z) && Number.isFinite(height) && positive(width), "spline point");
    return { id: String(i), position: [x, height, z], width, falloff: transition };
  });
  const segments = points.slice(1).map((p, i) => ({ id: p.id, startPointId: points[i]!.id, endPointId: p.id }));
  const pieces = splineToPolyline({ id, points, segments, smooth });
  const stations = new Map<LandscapeSplinePolylineSample, { from: number; length: number }>();
  let total = 0;
  for (const { start, end } of pieces) {
    const length = Math.hypot(end.position[0] - start.position[0], end.position[2] - start.position[2]);
    check(positive(length), "spline length");
    stations.set(start, { from: total, length });
    total += length;
  }
  const spans = (input.bridges ?? []).map(([from, to]) => {
    check(0 <= from && from < to && to <= total, "bridge span");
    return { from, to };
  });
  const section = (input.section ?? []).map(([u, dy], i) => {
    check(Number.isFinite(dy) && u >= 0 && u <= 1 && (!i || u > input.section![i - 1]![0]), "spline section");
    return { u, dy };
  });
  function offset(u: number): number {
    for (let i = 0; i < section.length; i++) {
      const b = section[i]!, a = section[i - 1];
      if (u <= b.u) return a ? mix(a.dy, b.dy, (u - a.u) / (b.u - a.u)) : b.dy;
    }
    return section.at(-1)?.dy ?? 0;
  }
  const index = new SplineCorridorIndex(pieces, 8);
  let min = Infinity, max = -Infinity;
  for (const { start, end } of pieces) {
    const lean = Math.max(Math.abs(start.tilt ?? 0) * start.width, Math.abs(end.tilt ?? 0) * end.width) / 2;
    min = Math.min(min, start.position[1] - lean, end.position[1] - lean);
    max = Math.max(max, start.position[1] + lean, end.position[1] + lean);
  }
  const heightRange = [min + section.reduce((v, s) => Math.min(v, s.dy), 0),
    max + section.reduce((v, s) => Math.max(v, s.dy), 0)] as const;
  const intersects = (box: TerrainWorldBounds) => pieces.some(({ start, end }) => {
    const a = start.position, b = end.position;
    const station = stations.get(start)!;
    return segmentTouches(box, a[0], a[2], b[0], b[2], start.width / 2 + transition, end.width / 2 + transition,
      spans.length ? (t0, t1) => spans.some(({ from, to }) =>
        from < station.from + t0 * station.length && station.from + t1 * station.length < to) : undefined);
  });
  return profileRegion(input, index.reach!, heightRange, intersects, (x, z) => {
    const hit = index.sample(x, z);
    if (!hit) return null;
    const { start, end, t, influence } = hit;
    // Mask after projection. Removing bridge pieces would leave round end caps in the water.
    const station = stations.get(start)!;
    const along = station.from + station.length * t;
    if (spans.some(({ from, to }) => from < along && along < to)) return null;
    const a = start.position, b = end.position;
    const r = Math.hypot(x - mix(a[0], b[0], t), z - mix(a[2], b[2], t));
    const half = mix(start.width, end.width, t) / 2;
    return { distance: r - half, influence, height: mix(a[1], b[1], t) + offset(r / half) };
  });
}

// Tile bytes can sum to 254 or 256. Normalise only when a paint source actually contributes.
function copyWeights(base: readonly number[]): number[] {
  const sum = base.reduce((a, b) => a + b, 0);
  return base.map((w, i) => sum > 0 ? w / sum : Number(i === 0));
}

function paint(weights: number[], layer: number, effect: SurfaceEffect): void {
  const active = weights[layer]!;
  const amount = effect.influence * (effect.strength ?? 1);
  // Landscape erases to its base layer. Painting adds weight, generated masks cover a fraction
  // of what's underneath. Keep full precision across the stack, including the untouched ratios.
  if (effect.operation === "erase") {
    const removed = Math.min(amount, active);
    weights[layer] = active - removed;
    weights[0] = weights[0]! + removed;
    return;
  }
  const target = effect.operation === "paint" ? Math.min(1, active + amount) : mix(active, 1, amount);
  let others = 0;
  for (let i = 0; i < weights.length; i++) if (i !== layer) others += weights[i]!;
  const scale = others > 0 ? (1 - target) / others : 0;
  for (let i = 0; i < weights.length; i++) weights[i] = i === layer ? target : weights[i]! * scale;
}

/** Compile once per candidate set. Baked ids identify whole sources, including all their pieces. */
export function createSurfaceQuery(regions: readonly SurfaceRegion[], bakedSources?: ReadonlySet<string>) {
  const ordered = regions.filter(r => !bakedSources?.has(r.source));
  ordered.sort((a, b) => a.priority - b.priority || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  check(new Set(ordered.map(r => r.id)).size === ordered.length, "duplicate id");
  const priorities = new Map<string, number>();
  for (const { bedId, priority } of ordered) {
    if (bedId === undefined) continue;
    check(!priorities.has(bedId) || priorities.get(bedId) === priority, "shared bed priority");
    priorities.set(bedId, priority);
  }

  return (x: number, z: number, base: SurfacePoint): SurfacePoint & { effects: SurfaceEffect[] } => {
    let { geometrySpacing, paintSpacing } = base;
    let generatedDelta = 0;
    let weights: number[] | undefined;
    const effects: SurfaceEffect[] = [];
    const heights: SurfaceEffect[] = [];
    const beds = new Map<string, { target: SurfaceEffect; sum: number }>();
    for (const region of ordered) {
      const b = region.bounds;
      if (x < b.minX || x > b.maxX || z < b.minZ || z > b.maxZ) continue;
      const geometry = region.geometrySpacing !== undefined && region.geometrySpacing < base.geometrySpacing;
      const colour = region.paintSpacing !== undefined && region.paintSpacing < base.paintSpacing;
      if (!geometry && !colour) continue;
      const hit = region.sample(x, z, base, generatedDelta);
      if (!hit) continue;
      const effect: SurfaceEffect = { id: hit.id, distance: hit.distance, influence: hit.influence };
      if (colour && hit.targetWeights) {
        check(hit.targetWeights.length === base.weights.length, "paint layer count");
        weights = [...hit.targetWeights];
        effect.targetWeights = hit.targetWeights;
        paintSpacing = Math.min(paintSpacing, region.paintSpacing!);
      }
      if (colour && hit.layer !== undefined) {
        check(hit.layer < base.weights.length, "missing terrain layer");
        paintSpacing = Math.min(paintSpacing, region.paintSpacing!);
        effect.layer = hit.layer;
        if (hit.operation !== undefined) effect.operation = hit.operation;
        if (hit.strength !== undefined) effect.strength = hit.strength;
        weights ??= copyWeights(base.weights);
        paint(weights, hit.layer, hit);
      }
      if (geometry) {
        geometrySpacing = Math.min(geometrySpacing, region.geometrySpacing!);
        if (hit.targetHeight !== undefined) effect.targetHeight = hit.targetHeight;
        if (hit.heightDelta !== undefined) {
          effect.heightDelta = hit.heightDelta;
          if (region.discardOnEdit) generatedDelta += hit.heightDelta * hit.influence;
        }
        // A bed occupies its first contributing id's slot at the shared priority. Blend the
        // influence-weighted mean target once at maximum coverage. Paint keeps its own id order.
        if (region.bedId === undefined) heights.push(effect);
        else {
          const bed = beds.get(region.bedId);
          if (bed) {
            bed.sum += hit.influence;
            bed.target.targetHeight = mix(bed.target.targetHeight!, hit.targetHeight!, hit.influence / bed.sum);
            bed.target.influence = Math.max(bed.target.influence, hit.influence);
          } else {
            const target = { ...effect };
            beds.set(region.bedId, { target, sum: hit.influence });
            heights.push(target);
          }
        }
      }
      effects.push(effect);
    }
    let height = base.height;
    for (const h of heights) {
      if (h.targetHeight !== undefined) height = mix(height, h.targetHeight, h.influence);
      if (h.heightDelta !== undefined) height += h.heightDelta * h.influence;
    }
    return { height, weights: weights ?? base.weights, geometrySpacing, paintSpacing, effects };
  };
}

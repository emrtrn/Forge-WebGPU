/**
 * Models that stand in for a building role's box (buildings plan §7.2, PB0a).
 *
 * A model stands on its pivot (bottom centre) with its entrance on local +Z and
 * is never scaled: a lot takes one that fits its buildable area, and its pad is
 * built from that model's own footprint. The footprint is the outline of the
 * model's collision boxes (BK9): eaves, balconies and chimneys carry none. A
 * model without a collision box gives its bounding box, which counts them, and
 * the build says so. A lot is entered in front of the model's main entrance
 * (BK13); a model without one is entered in the middle of its front.
 *
 * Pure and deterministic; the caller reads the files (`tools/world/buildingFootprints.ts`).
 */
import type { Vec3 } from "../../core/index.ts";
import { composeMat4 } from "../math/affine.ts";
import { eulerDegreesToQuaternion } from "../math/euler.ts";
import { transformZoneBox, type ZoneBox } from "../world/zones.ts";
import type { WorldPoint } from "./normalize.ts";

/** What a model covers on the ground, metres. */
export interface ModelFootprint {
  /** Shown in the report. */
  name: string;
  /** Along local X and Z. */
  width: number;
  depth: number;
  /** Middle of the footprint from the pivot, in local X and Z. */
  offset: WorldPoint;
  /** Read from the bounding box, as the model has no collision box. */
  fromBounds: boolean;
  /** The main entrance along local X from the middle of the footprint, when not in the middle. */
  entrance?: number;
  /** The side (as seen from the street) with a door of its own: nothing may adjoin it there. */
  open?: "left" | "right";
}

export interface BuildingModel extends ModelFootprint {
  assetId: string;
}

/** The models of each building role; a role that is not listed keeps its box. */
export type BuildingModels = ReadonlyMap<string, readonly BuildingModel[]>;

/** The part of a model's collision settings read here; a saved file may leave defaults out. */
export interface ModelCollisionShapes {
  readonly primitives?: ReadonlyArray<{
    readonly shape?: string; readonly size?: readonly number[]; readonly center?: readonly number[]; readonly rotation?: readonly number[];
  }>;
}

/** The part of a model's `import.entrances` read here. */
export type ModelEntrances = ReadonlyArray<{ readonly position?: readonly number[]; readonly yaw?: number }>;

/** Room missing by less than this still fits a model: lot outlines are rounded, metres. */
const FIT_TOLERANCE = 0.005;

/** The model's collision boxes on the ground, else its bounding box; null when it has neither. */
export function modelFootprint(name: string, collision: ModelCollisionShapes | undefined, bounds: ZoneBox | null, entrances: ModelEntrances = []): ModelFootprint | null {
  const vec = (value: readonly number[] | undefined, fallback: number): Vec3 => [0, 1, 2].map((axis) => value?.[axis] ?? fallback) as Vec3;
  const boxes = (collision?.primitives ?? []).filter(({ shape }) => (shape ?? "box") === "box").map(({ size, center, rotation }) => {
    const half = vec(size, 1).map((axis) => axis / 2) as Vec3;
    return transformZoneBox({ min: half.map((axis) => -axis) as Vec3, max: half }, composeMat4(vec(center, 0), eulerDegreesToQuaternion(vec(rotation, 0)), [1, 1, 1]));
  });
  const parts = boxes.length > 0 ? boxes : bounds ? [bounds] : [];
  if (parts.length === 0) return null;
  const range = (axis: 0 | 2): [number, number] => [Math.min(...parts.map(({ min }) => min[axis])), Math.max(...parts.map(({ max }) => max[axis]))];
  const [x, z] = [range(0), range(2)];
  const round = (value: number): number => Number(value.toFixed(3)) || 0;
  const width = round(x[1] - x[0]), depth = round(z[1] - z[0]);
  if (!(width > 0 && depth > 0)) return null;
  const door = entrances[0]?.position?.[0];
  const entrance = door === undefined ? 0 : round(door - (x[0] + x[1]) / 2);
  const open = entrances.some(({ yaw }) => yaw === 90) ? "right" : entrances.some(({ yaw }) => yaw === -90) ? "left" : undefined;
  return { name, width, depth, offset: [round((x[0] + x[1]) / 2), round((z[0] + z[1]) / 2)], fromBounds: boxes.length === 0, ...(entrance === 0 ? {} : { entrance }), ...(open ? { open } : {}) };
}

/** The model with the smallest footprint, which a lot has to hold at least. */
export function smallestModel(models: readonly BuildingModel[]): BuildingModel | undefined {
  return bySize(models)[0];
}

export function modelFits(model: BuildingModel, room: { width: number; depth: number }): boolean {
  return model.width <= room.width + FIT_TOLERANCE && model.depth <= room.depth + FIT_TOLERANCE;
}

/**
 * The models to try on a lot, in order: a seeded pick (`pick`, 0..1) among those that fit its room, then the
 * others that fit and are narrower or shallower. `avoid` holds the models next door, the nearest last: they are
 * picked only when nothing else fits, and tried last. When none fits, the smallest alone.
 */
export function modelOrder(models: readonly BuildingModel[], room: { width: number; depth: number }, pick: number, avoid: readonly string[] = []): BuildingModel[] {
  const sorted = bySize(models);
  const fitting = sorted.filter((model) => modelFits(model, room));
  if (fitting.length === 0) return sorted.slice(0, 1);
  let next = [...avoid];
  let pool = fitting.filter(({ assetId }) => !next.includes(assetId));
  while (pool.length === 0) {
    next = next.slice(1);
    pool = fitting.filter(({ assetId }) => !next.includes(assetId));
  }
  const first = pool[Math.min(pool.length - 1, Math.floor(pick * pool.length))]!;
  const smaller = fitting.filter((model) => model.width < first.width || model.depth < first.depth).reverse();
  return [first, ...smaller.filter(({ assetId }) => !avoid.includes(assetId)), ...smaller.filter(({ assetId }) => avoid.includes(assetId))];
}

/** Where the model's pivot goes for its footprint to be centred on `center`. */
export function modelPivot(model: BuildingModel, center: WorldPoint, yawDeg: number): WorldPoint {
  const yaw = (yawDeg * Math.PI) / 180, c = Math.cos(yaw), s = Math.sin(yaw), [x, z] = model.offset;
  return [center[0] - (x * c + z * s), center[1] - (z * c - x * s)];
}

/** `point`, in the middle of a front that faces `outward`, moved along it to the model's main entrance, at most `reach` away. */
export function atEntrance(point: WorldPoint, outward: WorldPoint, model: ModelFootprint | undefined, reach = Infinity): WorldPoint {
  const offset = Math.max(-reach, Math.min(reach, model?.entrance ?? 0));
  return offset === 0 ? point : [point[0] + outward[1] * offset, point[1] - outward[0] * offset];
}

/** Every model of every role by asset id, for reading back a placement's footprint. */
export function modelsByAsset(models: BuildingModels | undefined): ReadonlyMap<string, BuildingModel> {
  return new Map([...models?.values() ?? []].flat().map((model) => [model.assetId, model]));
}

/** Smallest footprint first; ties keep one order whatever the list's. */
function bySize(models: readonly BuildingModel[]): BuildingModel[] {
  return [...models].sort((a, b) => a.width * a.depth - b.width * b.depth || a.width - b.width || (a.assetId < b.assetId ? -1 : 1));
}

/**
 * Collision for foliage instances: models can carry convex hulls and triangle surfaces. The bodies follow
 * what the ring draws: the ring hands each cell's instances here as well as to its batches, and only cells near
 * the physics focus (the possessed pawn, or the camera without one) hold bodies, one static body per instance
 * and shape, with vertices baked through the instance matrix.
 *
 * Pure apart from the static collision source it is given; loads in Node.
 */
import type { ActorId, Vec3 } from "../../core/index.ts";
import type { ColliderPrimitive } from "../physics/colliderTypes.ts";
import type { StaticCollisionSource } from "../physics/physicsService.ts";
import type { Mat4 } from "../math/affine.ts";
import { triangleMeshPrimitive, type ModelTriangleMesh } from "../physics/triangleMeshCollider.ts";

/** Cells within this many metres of the focus hold bodies. */
export const FOLIAGE_COLLISION_RADIUS = 64;
/** A cell lets its bodies go only past this share of the radius: a pawn on the edge does not churn them. */
const RELEASE_FACTOR = 1.25;
/** Bodies at most; past it the farthest cells wait (a warning once). */
export const FOLIAGE_COLLISION_MAX_BODIES = 4096;
const COMPONENT = "foliage";

/** One instance's collider for one model-space hull (flat XYZ): world origin and the hull relative to it. */
export function foliageInstanceHull(matrices: ArrayLike<number>, at: number, hull: ArrayLike<number>): { position: Vec3; primitive: ColliderPrimitive } | null {
  if (hull.length < 12 || hull.length % 3 !== 0) return null;
  const m = (index: number): number => matrices[at + index]!;
  const position: Vec3 = [m(12), m(13), m(14)];
  const points: Vec3[] = [];
  const min: Vec3 = [Infinity, Infinity, Infinity], max: Vec3 = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < hull.length; i += 3) {
    const x = hull[i]!, y = hull[i + 1]!, z = hull[i + 2]!;
    const point: Vec3 = [m(0) * x + m(4) * y + m(8) * z, m(1) * x + m(5) * y + m(9) * z, m(2) * x + m(6) * y + m(10) * z];
    if (!point.every(Number.isFinite)) return null;
    points.push(point);
    for (const axis of [0, 1, 2] as const) {
      min[axis] = Math.min(min[axis], point[axis]);
      max[axis] = Math.max(max[axis], point[axis]);
    }
  }
  if (!position.every(Number.isFinite)) return null;
  return {
    position,
    primitive: {
      shape: "convex", points,
      size: [Math.max(0.001, max[0] - min[0]), Math.max(0.001, max[1] - min[1]), Math.max(0.001, max[2] - min[2])],
      center: [(max[0] + min[0]) / 2, (max[1] + min[1]) / 2, (max[2] + min[2]) / 2],
    },
  };
}

interface Cell {
  readonly actor: ActorId;
  readonly typeId: string;
  readonly matrices: Float32Array;
  readonly count: number;
  /** XZ bounds of the instances' origins, widened by the hulls' reach. */
  readonly minX: number; readonly minZ: number; readonly maxX: number; readonly maxZ: number;
  /** Registered body ids; null while the cell holds none. */
  bodies: string[] | null;
}

export interface FoliageCollisionOptions {
  readonly source: StaticCollisionSource;
  /** A type's model-space convex hulls (flat XYZ each); empty: the type does not collide. */
  readonly hulls: (typeId: string) => readonly ArrayLike<number>[];
  readonly surface?: (typeId: string) => { triangles: readonly ModelTriangleMesh[]; physicalMaterial?: string } | undefined;
  readonly radius?: number;
  readonly maxBodies?: number;
  readonly warn?: (message: string) => void;
}

export class FoliageCollision {
  private readonly cells = new Map<string, Cell>();
  private readonly byOwner = new Map<string, Set<string>>();
  private focus: readonly (readonly [number, number])[] = [];
  private count = 0;
  /** Body ids are unique per registration. */
  private serial = 0;
  private warned = false;
  private disposed = false;

  private readonly options: FoliageCollisionOptions;

  constructor(options: FoliageCollisionOptions) {
    this.options = options;
  }

  /** Whether the type collides (the ring then hands its cells here). */
  collides(typeId: string): boolean {
    return this.options.hulls(typeId).length > 0 || (this.options.surface?.(typeId)?.triangles.length ?? 0) > 0;
  }

  /** Replaces the instances `owner` places of `typeId` (16 column-major floats each); none removes them. */
  set(actor: ActorId, owner: string, typeId: string, matrices: ArrayLike<number>, count: number): void {
    if (this.disposed) return;
    const key = `${owner}\u0000${typeId}`;
    this.drop(key);
    const hulls = this.options.hulls(typeId);
    const triangles = this.options.surface?.(typeId)?.triangles ?? [];
    if (count <= 0 || (hulls.length === 0 && triangles.length === 0)) return;
    let reach = 0;
    for (const hull of hulls) for (let i = 0; i + 2 < hull.length; i += 3) reach = Math.max(reach, Math.hypot(hull[i]!, hull[i + 2]!));
    for (const { points } of triangles) for (let i = 0; i + 2 < points.length; i += 3) reach = Math.max(reach, Math.hypot(points[i]!, points[i + 2]!));
    let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity, scale = 0;
    for (let index = 0; index < count; index += 1) {
      const at = index * 16;
      minX = Math.min(minX, matrices[at + 12]!); maxX = Math.max(maxX, matrices[at + 12]!);
      minZ = Math.min(minZ, matrices[at + 14]!); maxZ = Math.max(maxZ, matrices[at + 14]!);
      scale = Math.max(scale, Math.hypot(matrices[at]!, matrices[at + 1]!, matrices[at + 2]!));
    }
    const pad = reach * scale;
    const cell: Cell = {
      actor, typeId, matrices: Float32Array.from({ length: count * 16 }, (_, i) => matrices[i]!), count,
      minX: minX - pad, minZ: minZ - pad, maxX: maxX + pad, maxZ: maxZ + pad, bodies: null,
    };
    this.cells.set(key, cell);
    let keys = this.byOwner.get(owner);
    if (!keys) this.byOwner.set(owner, keys = new Set());
    keys.add(key);
    if (this.distance(cell) <= this.radius) this.add(cell);
  }

  /** Removes everything `owner` placed, every type. */
  remove(owner: string): void {
    for (const key of this.byOwner.get(owner) ?? []) this.drop(key);
    this.byOwner.delete(owner);
  }

  /** Moves the focus (world X/Z points); cells coming near get bodies, cells gone past the release distance lose them. */
  update(focus: readonly (readonly [number, number])[]): void {
    if (this.disposed) return;
    this.focus = focus;
    const waiting: Cell[] = [];
    for (const cell of this.cells.values()) {
      const distance = this.distance(cell);
      if (cell.bodies && distance > this.radius * RELEASE_FACTOR) this.release(cell);
      else if (!cell.bodies && distance <= this.radius) waiting.push(cell);
    }
    waiting.sort((a, b) => this.distance(a) - this.distance(b));
    for (const cell of waiting) this.add(cell);
  }

  /** Registered bodies. */
  get bodies(): number {
    return this.count;
  }

  dispose(): void {
    if (this.disposed) return;
    for (const cell of this.cells.values()) this.release(cell);
    this.cells.clear();
    this.byOwner.clear();
    this.disposed = true;
  }

  private get radius(): number {
    return this.options.radius ?? FOLIAGE_COLLISION_RADIUS;
  }

  /** The nearest focus's distance to the cell's bounds; Infinity without a focus. */
  private distance(cell: Cell): number {
    let best = Infinity;
    for (const [x, z] of this.focus) {
      const dx = Math.max(cell.minX - x, 0, x - cell.maxX), dz = Math.max(cell.minZ - z, 0, z - cell.maxZ);
      best = Math.min(best, Math.hypot(dx, dz));
    }
    return best;
  }

  private add(cell: Cell): void {
    const hulls = this.options.hulls(cell.typeId);
    const surface = this.options.surface?.(cell.typeId);
    const max = this.options.maxBodies ?? FOLIAGE_COLLISION_MAX_BODIES;
    if (this.count + cell.count * (hulls.length + (surface?.triangles.length ?? 0)) > max) {
      if (!this.warned) this.options.warn?.(`foliage collision: over ${max} bodies near the focus; farther cells wait`);
      this.warned = true;
      return;
    }
    const ids: string[] = [];
    const base = `foliage:${++this.serial}`;
    for (let index = 0; index < cell.count; index += 1) {
      hulls.forEach((hull, part) => {
        const body = foliageInstanceHull(cell.matrices, index * 16, hull);
        if (!body) return;
        const id = `${base}:${index}.${part}`;
        this.options.source.add(id, cell.actor, COMPONENT, body.position, body.primitive);
        ids.push(id);
      });
      if (surface?.triangles.length) {
        const at = index * 16;
        const matrix = [...cell.matrices.subarray(at, at + 12), 0, 0, 0, 1] as Mat4;
        const position: Vec3 = [cell.matrices[at + 12]!, cell.matrices[at + 13]!, cell.matrices[at + 14]!];
        surface.triangles.forEach(({ points, indices }, part) => {
          const id = `${base}:${index}.${hulls.length + part}`;
          this.options.source.add(id, cell.actor, COMPONENT, position, triangleMeshPrimitive(points, indices, matrix), surface.physicalMaterial);
          ids.push(id);
        });
      }
    }
    cell.bodies = ids;
    this.count += ids.length;
  }

  private release(cell: Cell): void {
    if (!cell.bodies) return;
    if (cell.bodies.length) this.options.source.remove(cell.bodies);
    this.count -= cell.bodies.length;
    cell.bodies = null;
  }

  private drop(key: string): void {
    const cell = this.cells.get(key);
    if (!cell) return;
    this.release(cell);
    this.cells.delete(key);
  }
}

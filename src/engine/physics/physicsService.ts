import { createServiceKey, type ActorId, type Vec3 } from "../../core/index.ts";
import type { ColliderPrimitive } from "./colliderTypes.ts";
import type { CastFilter, CastHit, RayCast, ShapeCast } from "./physicsCasts.ts";
import type { PhysicsSubsystem } from "./physicsSubsystem.ts";
import type { RapierModule } from "./physicsTypes.ts";
import type { PhysicsAabb, PhysicsContact, PhysicsSurfaceTriangle } from "./physicsQuery.ts";
import type { PhysicsImpact } from "./impactEvents.ts";
import type { CollisionObjectChannel, CollisionTraceChannel } from "./collision.ts";

export interface PhysicsHit extends CastHit {
  readonly actor: ActorId;
  readonly component: string;
  readonly physicalMaterial: string | null;
}

export interface PhysicsCastFilter extends CastFilter {
  readonly ignore?: readonly ActorId[];
  readonly channel?: CollisionTraceChannel;
  /** Only solid bodies that block this object channel, including physics-only bodies. */
  readonly physicalChannel?: CollisionObjectChannel;
  /** Only bodies that stay in place: the ground under a unit, not the unit. */
  readonly fixedOnly?: boolean;
}

export interface PhysicsService {
  castRay(query: RayCast, filter?: PhysicsCastFilter): PhysicsHit | null;
  castShape(query: ShapeCast, filter?: PhysicsCastFilter): PhysicsHit | null;
  applyImpulse(actor: ActorId, impulse: Readonly<Vec3>): void;
  /** Switches an actor's live collision. A persistent toggle is included in checkpoints. */
  setCollisionEnabled(actor: ActorId, enabled: boolean, options?: { readonly persist?: boolean }): boolean;
}

export const PhysicsServiceKey = createServiceKey<PhysicsService>("forge.physics");
export const WORLD_PHYSICS_ID = "forge.physics";

/** Internal World geometry queries for the character solver. */
export interface MovementPhysicsQuery {
  staticBlockerAabbsNear(actor: ActorId, x: number, z: number, radius: number): readonly PhysicsAabb[];
  staticSurfaceTrianglesNear(actor: ActorId, x: number, z: number): readonly PhysicsSurfaceTriangle[];
  hasStaticGround(actor: ActorId): boolean;
  colliderHalfExtents(actor: ActorId, component: string): Readonly<Vec3> | null;
}

export const MovementPhysicsKey = createServiceKey<MovementPhysicsQuery>("forge.physics.movement");

interface ModelCollision {
  readonly building?: boolean;
  readonly bounds: { readonly min: Readonly<Vec3>; readonly max: Readonly<Vec3> } | null;
  readonly settings: unknown;
}

export type ModelCollisionSource = (asset: string) => ModelCollision | null;

export interface CollisionTriangleMesh {
  readonly positions: ArrayLike<number>;
  readonly indices: ArrayLike<number>;
}

export type ModelCollisionGeometry = (asset: string) => Promise<readonly CollisionTriangleMesh[]>;

/** Boot inputs, installed before feature creation. */
export const PreparedPhysicsKey = createServiceKey<{
  readonly rapier: RapierModule;
  readonly model?: ModelCollisionSource;
  readonly triangles?: ModelCollisionGeometry;
}>("forge.physics.prepared");

/** Geometry from other features, registered and removed on the owning World. */
export interface StaticCollisionSource {
  add(id: string, actor: ActorId, component: string, position: Vec3, primitive: ColliderPrimitive, physicalMaterial?: string): void;
  remove(ids: readonly string[]): void;
  ray(query: RayCast, accept: (id: string) => boolean): CastHit | null;
  /** What `change` removes and adds again differs only inside `areas`: the navigation is made again there alone. */
  within?(areas: readonly { readonly minX: number; readonly minZ: number; readonly maxX: number; readonly maxZ: number }[], change: () => void): void;
}

export const StaticCollisionSourceKey = createServiceKey<StaticCollisionSource>("forge.physics.static");
export const PhysicsRuntimeKey = createServiceKey<{
  readonly physics: PhysicsSubsystem;
  owner(body: string): ActorId | undefined;
  ids(actor: ActorId): Iterable<string>;
  contacts(): readonly PhysicsContact[];
  impacts(): readonly PhysicsImpact[];
  ready(): Promise<void>;
  suspendCollision(actor: ActorId): () => void;
}>("forge.physics.runtime");

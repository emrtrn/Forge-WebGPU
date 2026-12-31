// WebGL import placement records and World Builder's in-memory placement output.
import type { Vec3 } from "../../core/index.ts";
import type { CollisionEnabled, CollisionObjectChannel, CollisionPresetId, CollisionResponseMap, NavigationRole } from "../physics/collision.ts";

export type LayoutPhysicsAxisLocks = [boolean, boolean, boolean];

/**
 * Generic, project-defined gameplay metadata value. The base editor stays
 * schema-agnostic: it stores whatever scalar/list a project's metadata schema
 * declares without knowing the gameplay semantics.
 */
export type MetadataValue = string | number | boolean | string[];
export type LayoutMetadata = Record<string, MetadataValue>;

/**
 * Authoring reference to a runtime behavior script: a registered `script` id and
 * optional JSON-ish `params`. The runtime behavior registry resolves the id to
 * an update function; the saved layout only stores the reference.
 */
export interface LayoutBehavior {
  script: string;
  params?: LayoutMetadata;
}

/**
 * Authoring reference to a particle/VFX emitter: a manifest `effectId` plus a
 * small set of per-instance overrides. Behaviour (spawn/lifetime/velocity/…)
 * lives in the effect asset (`.effect.json`) — the single source of truth — so a
 * reused effect looks the same in every scene. Overrides only re-skin/re-time
 * this one placement: `enabled` (default true) toggles the emitter, `autoPlay`
 * plays it on scene load, `scale` uniformly grows the effect, `tint` recolours
 * it, and `loop` forces looping on/off for this instance. The runtime VFX system
 * resolves `effectId` and simulates (see `engine/render-three/particleEffect`).
 */
export interface LayoutParticleEmitter {
  effectId: string;
  enabled?: boolean;
  autoPlay?: boolean;
  scale?: number;
  tint?: string;
  loop?: boolean;
}

/**
 * Authored interaction marker: an `action` id the runtime interprets, with an
 * optional player-facing `prompt`, default `enabled` flag, a `requires` gate
 * and a `cooldown` (seconds). Project game rules interpret these at runtime.
 */
export interface LayoutInteraction {
  action: string;
  prompt?: string;
  enabled?: boolean;
  requires?: string;
  cooldown?: number;
}

export interface LayoutPhysics {
  /** Override mass in kilograms. Absent lets the physics backend derive mass from the collider. */
  massKg?: number;
  /** Linear velocity damping. Absent means the runtime default. */
  linearDamping?: number;
  /** Angular velocity damping. Absent means the runtime default. */
  angularDamping?: number;
  /** Whether world gravity affects this body. Absent means true. */
  enableGravity?: boolean;
  /** Per-axis translation locks, X/Y/Z. Absent means all axes are free. */
  lockPosition?: LayoutPhysicsAxisLocks;
  /** Per-axis rotation locks, X/Y/Z. Absent means all axes are free. */
  lockRotation?: LayoutPhysicsAxisLocks;
}

// K12: `audio` (audio component) and `movingPlatform` are cut from the placement; `fracture` waits for Faz 8.
export interface LayoutPlacement {
  /**
   * Stable identity that survives reindexing and asset swaps (World Builder
   * ownership, placeholder → model). Unique within a layout; absent on objects
   * nothing refers to. A duplicate never inherits it (`editor/core/layoutSnapshots.ts`).
   */
  id?: string;
  /**
   * Semantic role, e.g. `building.residential.detached` (`isSemanticRole`).
   * Says what the object is; a region profile decides which asset shows it.
   */
  role?: string;
  /** false keeps it in the persistent level when the level is World Partitioned (OPEN_WORLD_PLAN Faz 5) */
  spatiallyLoaded?: boolean;
  name?: string;
  hidden?: boolean;
  locked?: boolean;
  groupId?: string;
  /** Stable id assigned when this object becomes a parent (referenced by children). */
  nodeId?: string;
  /** This object's parent, referencing the parent's `nodeId`. */
  parentId?: string;
  position: Vec3;
  /** Legacy Y-only rotation in degrees. Read as a fallback when `rotation` is absent. */
  rotationYDeg?: number;
  /** Full Euler rotation (XYZ order) in degrees. Preferred over `rotationYDeg`. */
  rotation?: Vec3;
  /**
   * Authoring pivot: a point in the object's local (model) space that rotation
   * and scale gizmos act around. Absent/`[0,0,0]` means the model origin.
   * Editor-only; runtime should consume the baked world transform.
   */
  pivot?: Vec3;
  /** Uniform scalar (legacy) or per-axis scale. */
  scale?: number | Vec3;
  /** Editor hint: keep scale axes proportional when editing. */
  scaleLocked?: boolean;
  /** Legacy/runtime hint. Editor renderer controls instanced static shadows centrally. */
  castShadow?: boolean;
  /** Runtime hint: object participates in collision. Absent means true (default on). */
  collision?: boolean;
  /** Per-placement collision preset override; absent means inherit the asset default. */
  collisionPreset?: CollisionPresetId;
  /** Per-placement collision enabled override; absent means inherit the preset/asset default. */
  collisionEnabled?: CollisionEnabled;
  /** Per-placement object channel override; absent means inherit the preset/asset default. */
  objectType?: CollisionObjectChannel;
  /** Per-placement response overrides, mainly for Custom collision. */
  responses?: CollisionResponseMap;
  /** Per-placement physical material override. */
  physicalMaterialId?: string;
  /** Per-placement AI navigation role override; absent means inherit the asset default. */
  navigationRole?: NavigationRole;
  /** Emit begin/end overlap events for sensors. Absent means inherit/default true. */
  generateOverlapEvents?: boolean;
  /** Emit hit events while simulating physics. Absent means inherit/default true. */
  simulationGeneratesHitEvents?: boolean;
  /** Per-placement material override. References a manifest material asset id. */
  materialSlot?: string;
  /**
   * `#rrggbb` base colour replacing the material's own (textures still apply),
   * e.g. a World Builder placeholder's role or land-use colour. Absent keeps the
   * material colour.
   */
  color?: string;
  /** `forge.staticMesh` or a fence's `wear`, 0 to 1; absent is clean. World Builder's. */
  wear?: number;
  /** Fence posts or paving corners (`forge.structure`), relative to `position`. World Builder's. */
  points?: LayoutFencePoint[];
  /** Runtime hint: collider is a non-blocking sensor (trigger zone). Absent means false. */
  sensor?: boolean;
  /** Runtime hint: this object is a dynamic rigid body in Play mode. Absent means false. */
  simulatePhysics?: boolean;
  /** Runtime physics body settings used when this object simulates physics. */
  physics?: LayoutPhysics;
  /** Project-defined gameplay metadata (schema-driven; omitted when empty). */
  metadata?: LayoutMetadata;
  /** Runtime behavior script reference (resolved by the behavior registry). */
  behavior?: LayoutBehavior;
  /** Runtime particle/VFX emitter attached to this object. */
  particle?: LayoutParticleEmitter;
  /** Authored interaction marker (interpreted by runtime game rules). */
  interaction?: LayoutInteraction;
  // `fracture` (per-placement fracture override) waits for the fracture port (Faz 8).
}

export interface LayoutFencePoint { at: Vec3; next: "panel" | "gate" | "open"; post?: boolean }

export interface LayoutModelInstances {
  assetId: string;
  placements: LayoutPlacement[];
}

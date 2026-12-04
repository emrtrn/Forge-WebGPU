// Run-time damage (plan phases 8f, 8g): what games and the renderer see of
// dents and fracture. The `forge.damage` subsystem provides every key here.

import { createServiceKey, type ActorId, type Vec3, type Vec4 } from "../../core/index.ts";
import type { DentMesh, DentTarget } from "./deformable/dentTarget.ts";
import type { FractureChunk } from "./fracture/fractureBake.ts";

export interface DamageSnapshot {
  /** Actors that can dent, dented ones, and their dents. */
  readonly deformable: number;
  readonly dented: number;
  readonly dents: number;
  /** Hits that found no surface / were too weak or queued past the frame budget. */
  readonly missed: number;
  readonly skipped: number;
  /** Milliseconds of the latest dent. */
  readonly lastDentMs: number;
  /** Loose parts torn off deformables. */
  readonly detachedParts: number;
  /** Actors that can break now (intact or partly standing). */
  readonly fracturable: number;
  /** Actors that came down entirely since the level loaded (they leave the world). */
  readonly fractured: number;
  /** Partly broken actors whose chunks still stand. */
  readonly damaged: number;
  /** Falling chunk bodies, standing chunk bodies, chunks released by lost support. */
  readonly activeChunks: number;
  readonly staticChunks: number;
  readonly collapsedChunks: number;
  readonly breaks: number;
  /** Milliseconds of the latest break (bodies only; the bake is at load). */
  readonly lastBreakMs: number;
  /** Fracture bakes done and their total time, ms. */
  readonly bakes: number;
  readonly bakeMs: number;
}

export interface DamageService {
  /** Breaks a fracturable actor whole (a partly standing one: what still stands). False when it cannot. */
  breakActor(actor: ActorId, instigator?: ActorId): boolean;
  /** Adds damage; breaks when it reaches the asset's `damageToBreak`. True when it broke. */
  applyDamage(actor: ActorId, amount: number, instigator?: ActorId): boolean;
  /** Queues a dent at a world point; `direction` points into the actor. False when the actor cannot dent. */
  dent(actor: ActorId, point: Readonly<Vec3>, direction: Readonly<Vec3>, impulse: number, instigator?: ActorId): boolean;
  snapshot(): DamageSnapshot;
}

export const DamageServiceKey = createServiceKey<DamageService>("forge.damage");

/** The `?debug` World line; null while nothing in the level can dent or break. */
export function formatDamage(s: DamageSnapshot): string | null {
  if (s.deformable + s.fracturable + s.fractured + s.activeChunks + s.staticChunks === 0) return null;
  return `damage: ${s.dents} dents on ${s.dented}/${s.deformable} (${s.lastDentMs.toFixed(1)} ms, ${s.missed} missed, ${s.skipped} skipped), `
    + `${s.fracturable} breakable (${s.damaged} partly standing), ${s.fractured} broken, chunks ${s.activeChunks} + ${s.staticChunks} static, `
    + `${s.detachedParts} parts, bakes ${s.bakes} (${s.bakeMs.toFixed(0)} ms)`;
}

/** One piece of debris the renderer draws (plan 8g); the pose is the physics body's. */
export interface DamageDebris {
  readonly id: string;
  /** A falling chunk, a standing chunk of a partly broken source, or a torn-off part. */
  readonly kind: "chunk" | "standing" | "part";
  /** The actor it came from. */
  readonly owner: ActorId;
  /** The model and, for chunks, the fracture asset whose bake it is. */
  readonly model: string;
  readonly fracture: string | null;
  readonly chunkIndex: number;
  /** For a part: its id. */
  readonly part: string | null;
  readonly scale: Readonly<Vec3>;
  /** For a part: the meshes that left with it (live surfaces by model mesh index) and their centre, the body's origin, in dent space. */
  readonly piece?: { readonly surfaces: readonly DentMesh[]; readonly centre: Readonly<Vec3> };
  /** For a standing chunk: its fixed pose (a static body is not simulated, so physics has no pose for it). */
  readonly rest?: { readonly position: Readonly<Vec3>; readonly rotation: Readonly<Vec4> };
}

/** A fracture asset baked in this world: the renderer prepares its chunks before the first break. */
export interface DamageBake {
  readonly fracture: string;
  readonly model: string;
  /** The `forge.material` of cut faces; null: the exterior's. */
  readonly interiorMaterial: string | null;
  /** Chunk geometry relative to each chunk's pivot, in model space; a chunk body sits at its pivot (×scale). */
  readonly chunks: readonly FractureChunk[];
}

export interface DamageDebrisSource {
  /** Changes when debris is added or removed, or a bake is done. */
  version(): number;
  list(): readonly DamageDebris[];
  /** World position and rotation (quaternion) now; null once the body is gone. */
  pose(id: string): { readonly position: Vec3; readonly rotation: Vec4 } | null;
  /** Fracture assets baked so far (at load, F8-M). */
  bakes(): readonly DamageBake[];
}

/** One actor's live dent surfaces, for the renderer (plan 8g). */
export interface DamageDentView {
  readonly actor: ActorId;
  /** The component that draws the model, and the model. */
  readonly component: string;
  readonly model: string;
  /** The actor's scale the surfaces carry: dent space = model root × scale. */
  readonly scale: Readonly<Vec3>;
  /** Deepest a vertex goes, metres: bounds grow by it once. */
  readonly maxDepth: number;
  /** Paint scraped off where dents go, on the named materials; null: none. */
  readonly wear: { readonly depth: number; readonly color: readonly [number, number, number]; readonly roughness: number; readonly materials: readonly string[] } | null;
  /** The meshes that dent (a vehicle's wheels do not), by model mesh index (`DamageMeshSource` order). */
  readonly target: DentTarget;
}

export interface DamageDents {
  /** Changes when an actor starts or stops denting. */
  version(): number;
  list(): readonly DamageDentView[];
  of(actor: ActorId): DamageDentView | null;
}

export const DamageDentsKey = createServiceKey<DamageDents>("forge.damage.dents");

export const DamageDebrisKey = createServiceKey<DamageDebrisSource>("forge.damage.debris");

/** Development checks (`__forgeDev.damage`): one actor's dents or fracture state; null when it has none. */
export interface DamageInspect {
  deformable(actor: ActorId): {
    readonly dents: readonly { readonly point: readonly number[]; readonly direction: readonly number[]; readonly depth: number; readonly part?: string }[];
    readonly detached: readonly string[];
    readonly lastMoved: number;
    readonly lastPart: string | null;
    readonly hash: string;
  } | null;
  fracturable(actor: ActorId): {
    readonly state: "intact" | "fractured" | null;
    readonly damage: number;
    readonly breakImpulse: number | null;
    readonly chunks: number;
    readonly standing: number | null;
    readonly hash: string;
  } | null;
}

export const DamageInspectKey = createServiceKey<DamageInspect>("forge.damage.inspect");

/** Actors the Static Mesh batches leave out: a partly broken source stands as chunks, a dented one draws alone (plan 8g). */
export interface HiddenActors {
  isHidden(actor: ActorId): boolean;
  onChange(listener: (actor: ActorId) => void): () => void;
}

export const HiddenActorsKey = createServiceKey<HiddenActors>("forge.hiddenActors");

// Run-time damage (plan phase 8f): what games and the renderer see of dents and
// fracture. The `forge.damage` subsystem provides all three keys.

import { createServiceKey, type ActorId, type Vec3, type Vec4 } from "../../core/index.ts";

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
  /** For a part: its id and the mesh sources (DentTarget) that left with it. */
  readonly part: string | null;
  readonly scale: Readonly<Vec3>;
}

export interface DamageDebrisSource {
  /** Changes when debris is added or removed. */
  version(): number;
  list(): readonly DamageDebris[];
  /** World position and rotation (quaternion) now; null once the body is gone. */
  pose(id: string): { readonly position: Vec3; readonly rotation: Vec4 } | null;
}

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

/** Actors the renderer leaves out: a partly broken source stands as chunks. */
export interface HiddenActors {
  isHidden(actor: ActorId): boolean;
  onChange(listener: (actor: ActorId) => void): () => void;
}

export const HiddenActorsKey = createServiceKey<HiddenActors>("forge.hiddenActors");

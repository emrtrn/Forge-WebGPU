// Shared run-time pieces of the damage feature (plan phase 8f): where an
// actor's model is, its mesh geometry, transient effect actors, the debris
// list the renderer reads (8g) and the hidden-actor set.

import { createId, parseComponentTypeTag, type ActorId, type SubsystemContext, type Vec3, type Vec4, type WorldActor } from "../../core/index.ts";
import { decomposeMat4 } from "../../engine/math/affine.ts";
import { DamageGeometryKey, type DamageMeshSource } from "../../engine/physics/damageGeometry.ts";
import type { DamageDebris, DamageDebrisSource, HiddenActors } from "../../engine/physics/damageService.ts";
import { damageModelHash } from "../../engine/physics/damageSave.ts";
import { eulerDegreesFromQuaternion, quaternionFromEulerDegrees } from "../../engine/physics/physicsBodies.ts";
import type { PhysicsSubsystem } from "../../engine/physics/physicsSubsystem.ts";
import { WorldJsonAssetsKey } from "../../engine/world/worldAssets.ts";
import { actorMatrix, componentMatrix } from "../../engine/world/worldMatrices.ts";

/** Body ids of debris; impacts with them are not hits. */
export const CHUNK_PREFIX = "fracture:";
export const PART_PREFIX = "detached:";
export const isDebris = (body: string): boolean => body.startsWith(CHUNK_PREFIX) || body.startsWith(PART_PREFIX);

/** Seconds one collision lasts: inside it only a harder hit counts (Forge's HIT_EPISODE_SECONDS). */
export const HIT_EPISODE_SECONDS = 0.25;

/** The actor's component that shows `model` (a static mesh's `mesh`, a vehicle's or model's `model`); null when none. */
export function modelComponentKey(actor: WorldActor, model: string): string | null {
  for (const [key, record] of Object.entries(actor.components)) {
    if (record.mesh === model || record.model === model) return key;
  }
  return null;
}

/** The key of the first component of a type. */
export function componentKeyOf(actor: WorldActor, type: string): string | null {
  for (const [key, record] of Object.entries(actor.components)) {
    if (parseComponentTypeTag(record.type)?.name === type) return key;
  }
  return null;
}

export interface MeshPose {
  readonly position: Vec3;
  /** Unit quaternion [x, y, z, w]. */
  readonly rotation: Vec4;
  readonly scale: Vec3;
}

/** The world pose of the component that draws the model. */
export function meshPose(world: SubsystemContext, actor: WorldActor, key: string): MeshPose {
  const { p, r, s } = decomposeMat4(componentMatrix(actor, key, actorMatrix(actor, (id) => world.actor(id))));
  return { position: p, rotation: r, scale: s };
}

export const eulerOf = ([x, y, z, w]: Readonly<Vec4>): Vec3 => eulerDegreesFromQuaternion({ x, y, z, w });
export function quatOf(rotation: Readonly<Vec3>): Vec4 {
  const { x, y, z, w } = quaternionFromEulerDegrees([...rotation]);
  return [x, y, z, w];
}

export interface ModelGeometry {
  readonly meshes: readonly DamageMeshSource[];
  /** R-05: a save made on another model keeps its damage off this one. */
  readonly hash: string;
}

/** Model geometry by GUID, loaded once per world; null without a geometry source or on failure. */
export function createGeometryCache(world: SubsystemContext): (model: string) => Promise<ModelGeometry | null> {
  const cache = new Map<string, Promise<ModelGeometry | null>>();
  return (model) => {
    let request = cache.get(model);
    if (!request) {
      const source = world.services.get(DamageGeometryKey);
      request = source
        ? source(model).then(({ meshes }) => ({ meshes, hash: damageModelHash(meshes) }), (error: unknown) => {
          console.warn(`forge damage: geometry of ${model} failed`, error);
          return null;
        })
        : Promise.resolve(null);
      cache.set(model, request);
    }
    return request;
  };
}

/** A JSON asset by GUID, read by `read`; null when it cannot be read. Loaded once per world. */
export function createAssetCache<T>(world: SubsystemContext, read: (raw: unknown) => T | null): (id: string) => Promise<T | null> {
  const cache = new Map<string, Promise<T | null>>();
  return (id) => {
    let request = cache.get(id);
    if (!request) {
      const loader = world.services.get(WorldJsonAssetsKey);
      request = loader
        ? loader(id).then(read, (error: unknown) => {
          console.warn(`forge damage: asset ${id} failed`, error);
          return null;
        })
        : Promise.resolve(null);
      cache.set(id, request);
    }
    return request;
  };
}

const EFFECT_ACTOR_NAME = "Damage Effect";
const EFFECT_SECONDS = 4;

/**
 * Break and crumble effects as short-lived emitter actors. An effect actor a
 * save brought back (spawned actors are saved) is not ours: it goes at once.
 */
export function createEffects(world: SubsystemContext) {
  const live = new Map<ActorId, number>();
  let clock = 0;
  return {
    spawn(effect: string, position: Readonly<Vec3>): void {
      const [actor] = world.spawnActors([{
        id: createId("actor"),
        name: EFFECT_ACTOR_NAME,
        parent: null,
        spatiallyLoaded: false,
        transform: { p: [...position], r: [0, 0, 0, 1], s: [1, 1, 1] },
        components: { effect: { type: "forge.particleEmitter@1", parent: null, local: { p: [0, 0, 0], r: [0, 0, 0, 1], s: [1, 1, 1] }, effect, enabled: true } },
      }]);
      if (actor) live.set(actor.id, clock + EFFECT_SECONDS);
    },
    added(actors: readonly WorldActor[]): void {
      const strays = actors.filter((actor) => actor.name === EFFECT_ACTOR_NAME && actor.origin === "spawned" && !live.has(actor.id));
      if (strays.length > 0) world.destroyActors(strays.map(({ id }) => id));
    },
    tick(dt: number): void {
      clock += dt;
      const done = [...live].filter(([, until]) => until <= clock).map(([id]) => id);
      for (const id of done) live.delete(id);
      if (done.length > 0) world.destroyActors(done.filter((id) => world.actor(id)));
    },
    clear(): void {
      live.clear();
    },
  };
}

/** The debris list (8g draws it from here) over the physics bodies. */
export function createDebris(physics: () => PhysicsSubsystem | null) {
  const items = new Map<string, DamageDebris>();
  let version = 0;
  const source: DamageDebrisSource = {
    version: () => version,
    list: () => [...items.values()],
    pose(id) {
      const transform = physics()?.simulatedTransform(id) ?? null;
      if (!transform) return null;
      return { position: [...transform.position], rotation: quatOf(transform.rotation) };
    },
  };
  return {
    source,
    add(item: DamageDebris): void {
      items.set(item.id, item);
      version += 1;
    },
    remove(ids: readonly string[]): void {
      let removed = false;
      for (const id of ids) removed = items.delete(id) || removed;
      if (removed) version += 1;
    },
    get: (id: string) => items.get(id),
    count: (kind: DamageDebris["kind"]) => [...items.values()].filter((item) => item.kind === kind).length,
  };
}

/** Hidden actors with change listeners. */
export function createHiddenActors() {
  const hidden = new Set<ActorId>();
  const listeners = new Set<(actor: ActorId) => void>();
  const service: HiddenActors = {
    isHidden: (actor) => hidden.has(actor),
    onChange(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  const set = (actor: ActorId, value: boolean): void => {
    if (hidden.has(actor) === value) return;
    if (value) hidden.add(actor);
    else hidden.delete(actor);
    for (const listener of listeners) listener(actor);
  };
  return { service, set };
}

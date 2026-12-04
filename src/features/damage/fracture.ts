// Pre-baked fracture at run time (plan phase 8f; Forge WebGL's fractureModule,
// rewritten onto the World). An actor with an enabled `forge.fracturable`
// component whose asset names the model it shows breaks at the asset's (or
// the component's) break impulse, or when its damage reaches `damageToBreak`.
// The chunks are baked once per asset when the level loads (F8-M). A break
// destroys the actor and spawns the chunks as dynamic convex bodies with an
// outward kick (debris for 8g to draw), inside a level budget, with the break
// effect and sound; small chunks crumble into an effect instead. An anchored
// asset breaks only around the hit: what stays anchored stands as static
// chunk bodies, the actor is hidden with its collision off, and the standing
// set is the component's run-time state (F8-L), saved with the model's hash.
// Bodies added and removed mark the navigation mesh dirty (physics does).

import type { ActorId, ComponentRecord, SubsystemContext, Vec3, WorldActor } from "../../core/index.ts";
import { AudioServiceKey } from "../../engine/audio/worldAudio.ts";
import { fractureDefFromAsset } from "../../engine/physics/damageAssets.ts";
import type { DamageMeshSource } from "../../engine/physics/damageGeometry.ts";
import { captureFractureState, restoreFractureState } from "../../engine/physics/damageSave.ts";
import { bakeFracture, type FractureBakeResult } from "../../engine/physics/fracture/fractureBake.ts";
import {
  ChunkBudget, FractureRegistry, planChunkSpawns,
  type ChunkSpawnSpec, type FractureImpactInfo, type FracturePlacement, type FractureVec3,
} from "../../engine/physics/fracture/fractureRuntime.ts";
import { anchoredChunks, damageRadius, releaseSupportHit } from "../../engine/physics/fracture/fractureSupport.ts";
import { fractureGrain, type AssetFractureDef } from "../../engine/physics/fracture/fractureTypes.ts";
import { polyhedronFromMesh, polyhedronVolume, type FractureSourceMesh } from "../../engine/physics/fracture/voronoiFracture.ts";
import { PhysicsRuntimeKey } from "../../engine/physics/physicsService.ts";
import {
  CHUNK_PREFIX, componentKeyOf, eulerOf, HIT_EPISODE_SECONDS, isDebris, meshPose, modelComponentKey, quatOf,
  type createDebris, type createEffects, type createHiddenActors, type ModelGeometry,
} from "./runtime.ts";
import { Fracturable, type FractureAssetData } from "./schema.ts";

/**
 * Share of the breaking impulse handed back to the body that hit. The source
 * stopped it during the physics step, before the break; without this a car
 * would halt dead at a crate it then shatters.
 */
const BREAKTHROUGH_RESTITUTION = 0.6;
/** Crumble effects one break may spawn; the rest of the small chunks just vanish. */
const MAX_CRUMBLE_EFFECTS = 6;
/** Falling chunks kept in a level; the oldest goes first. */
const LEVEL_CHUNK_BUDGET = 96;
const THRESHOLD_OWNER = "forge.damage.fracture";
const HIDDEN_OWNER = "fracture";

interface Baked {
  readonly id: string;
  readonly model: string;
  readonly def: AssetFractureDef;
  readonly bake: FractureBakeResult;
  readonly hash: string;
}

interface Source {
  readonly actor: ActorId;
  /** The Fracturable component's key: its record holds the saved state. */
  readonly key: string;
  readonly meshKey: string;
  readonly asset: Baked;
}

/** A source broken only around its hits (`support.mode` anchored). */
interface DamagedSource {
  readonly source: Source;
  readonly pose: FracturePlacement;
  /** Impulse that breaks a standing chunk further, N·s. */
  readonly threshold: number;
  readonly anchored: readonly boolean[];
  /** Chunk index → still standing. */
  readonly present: boolean[];
  /** Chunk index → its static body while standing. */
  readonly staticIds: (string | null)[];
  lastHitAt: number;
  /** Ends the source's collision suspension. */
  readonly release: () => void;
}

interface LiveChunk {
  readonly origin: FractureVec3;
  readonly maxSeparation: number;
}

export interface FractureDeps {
  readonly asset: (id: string) => Promise<FractureAssetData | null>;
  readonly geometry: (model: string) => Promise<ModelGeometry | null>;
  readonly debris: ReturnType<typeof createDebris>;
  readonly effects: ReturnType<typeof createEffects>;
  readonly hidden: ReturnType<typeof createHiddenActors>;
  /** A broken actor stops denting. */
  readonly broke: (actor: ActorId) => void;
}

/** Every mesh of the model as one triangle list in its root space (the bake's input). */
export function fractureSourceMesh(meshes: readonly DamageMeshSource[]): FractureSourceMesh {
  let vertices = 0;
  let corners = 0;
  for (const mesh of meshes) {
    vertices += mesh.positions.length / 3;
    corners += mesh.indices?.length ?? mesh.positions.length / 3;
  }
  const positions = new Float32Array(vertices * 3);
  const normals = new Float32Array(vertices * 3);
  const uvs = new Float32Array(vertices * 2);
  const indices = new Uint32Array(corners);
  let base = 0;
  let corner = 0;
  for (const mesh of meshes) {
    const count = mesh.positions.length / 3;
    positions.set(mesh.positions, base * 3);
    if (mesh.uvs) uvs.set(mesh.uvs, base * 2);
    const local = mesh.indices ?? Uint32Array.from({ length: count }, (_, index) => index);
    for (let i = 0; i < local.length; i += 1) indices[corner + i] = base + local[i]!;
    if (mesh.normals) normals.set(mesh.normals, base * 3);
    else {
      // Face-averaged, area-weighted.
      for (let i = 0; i + 2 < local.length; i += 3) {
        const [a, b, c] = [local[i]!, local[i + 1]!, local[i + 2]!].map((v) => (base + v) * 3) as [number, number, number];
        const ab = [positions[b]! - positions[a]!, positions[b + 1]! - positions[a + 1]!, positions[b + 2]! - positions[a + 2]!];
        const ac = [positions[c]! - positions[a]!, positions[c + 1]! - positions[a + 1]!, positions[c + 2]! - positions[a + 2]!];
        const n = [ab[1]! * ac[2]! - ab[2]! * ac[1]!, ab[2]! * ac[0]! - ab[0]! * ac[2]!, ab[0]! * ac[1]! - ab[1]! * ac[0]!];
        for (const o of [a, b, c]) for (let axis = 0; axis < 3; axis += 1) normals[o + axis]! += n[axis]!;
      }
      for (let v = base; v < base + count; v += 1) {
        const l = Math.hypot(normals[v * 3]!, normals[v * 3 + 1]!, normals[v * 3 + 2]!) || 1;
        for (let axis = 0; axis < 3; axis += 1) normals[v * 3 + axis]! /= l;
      }
    }
    base += count;
    corner += local.length;
  }
  return { positions, normals, uvs, indices };
}

function meanPosition(specs: readonly ChunkSpawnSpec[]): FractureVec3 | null {
  if (specs.length === 0) return null;
  const sum = specs.reduce<[number, number, number]>((total, spec) =>
    [total[0] + spec.position[0], total[1] + spec.position[1], total[2] + spec.position[2]], [0, 0, 0]);
  return [sum[0] / specs.length, sum[1] / specs.length, sum[2] / specs.length];
}

export function createFractureRuntime(world: SubsystemContext, deps: FractureDeps) {
  const registry = new FractureRegistry();
  const budget = new ChunkBudget();
  const baked = new Map<string, Promise<Baked | null>>();
  const sources = new Map<ActorId, Source>();
  const loading = new Map<ActorId, symbol>();
  const damaged = new Map<ActorId, DamagedSource>();
  const staticChunks = new Map<string, { readonly sourceId: ActorId; readonly chunkIndex: number }>();
  const chunks = new Map<string, LiveChunk>();
  let clock = 0;
  let serial = 0;
  let breaks = 0;
  let collapsed = 0;
  /** Sources that came down entirely since the level loaded (they leave the world). */
  let brokenSources = 0;
  let lastBreakMs = 0;
  let bakes = 0;
  let bakeMs = 0;
  const physics = () => world.services.get(PhysicsRuntimeKey);

  const ensureBaked = (id: string): Promise<Baked | null> => {
    let request = baked.get(id);
    if (!request) {
      request = (async () => {
        const values = await deps.asset(id);
        if (!values || values.model === null) return null;
        const def = fractureDefFromAsset(values);
        if (!def.enabled) return null;
        const geometry = await deps.geometry(values.model);
        if (!geometry || geometry.meshes.length === 0) return null;
        const started = performance.now();
        const mesh = fractureSourceMesh(geometry.meshes);
        const volume = polyhedronVolume(polyhedronFromMesh(mesh));
        const grain = fractureGrain(def);
        // Baked up front so a break only creates bodies (F8-M).
        const bake = bakeFracture(mesh, {
          seed: def.seed, cellCount: def.cellCount, totalMass: volume * def.density, interiorUvScale: def.interiorUvScale,
          ...(grain ? { grain } : {}),
        });
        bakes += 1;
        bakeMs += performance.now() - started;
        deps.debris.baked({ fracture: id, model: values.model, interiorMaterial: values.interiorMaterial ?? null, chunks: bake.chunks });
        return { id, model: values.model, def, bake, hash: geometry.hash };
      })().catch((error: unknown) => {
        console.warn(`forge damage: fracture bake of ${id} failed`, error);
        return null;
      });
      baked.set(id, request);
    }
    return request;
  };

  const record = (actor: ActorId, key: string): ComponentRecord | undefined => world.actor(actor)?.components[key];
  const writeState = (source: Source): void => {
    const target = record(source.actor, source.key);
    if (!target) return;
    const partly = damaged.get(source.actor);
    Object.assign(target, captureFractureState({
      damage: registry.damage(source.actor),
      standing: partly ? partly.present : null,
      anchored: partly ? [...partly.anchored] : null,
      modelHash: source.asset.hash,
    }));
  };

  const setThreshold = (actor: ActorId, impulse: number | null): void => {
    const runtime = physics();
    for (const body of runtime?.ids(actor) ?? []) runtime!.physics.setImpactEventThreshold(body, impulse, THRESHOLD_OWNER);
  };

  const placement = (source: Source): FracturePlacement | null => {
    const actor = world.actor(source.actor);
    if (!actor) return null;
    const pose = meshPose(world, actor, source.meshKey);
    return { position: pose.position, rotation: eulerOf(pose.rotation), scale: pose.scale };
  };

  const removeChunks = (ids: readonly string[]): void => {
    if (ids.length === 0) return;
    physics()?.physics.removeEntities(ids);
    deps.debris.remove(ids);
    for (const id of ids) chunks.delete(id);
  };

  /** The asset's break effect and sound at the break point, and its crumble effects. */
  const presentBreak = (def: AssetFractureDef, origin: FractureVec3, crumbled: readonly ChunkSpawnSpec[]): void => {
    if (def.breakEffect) deps.effects.spawn(def.breakEffect, origin as Vec3);
    if (def.crumbleEffect) for (const spec of crumbled.slice(0, MAX_CRUMBLE_EFFECTS)) deps.effects.spawn(def.crumbleEffect, spec.position as Vec3);
    if (def.breakSound) world.services.get(AudioServiceKey)?.playOneShot(def.breakSound, { spatial: true, position: [...origin] });
  };

  const crumbles = (def: AssetFractureDef, spec: ChunkSpawnSpec): boolean => def.crumbleBelow > 0 && spec.volumeFraction < def.crumbleBelow;

  const spawnDynamic = (owner: ActorId, asset: Baked, specs: readonly ChunkSpawnSpec[], origin: FractureVec3): void => {
    const runtime = physics();
    if (!runtime || specs.length === 0) return;
    const ids = specs.map((spec) => `${CHUNK_PREFIX}${owner}:${spec.chunkId}:${serial++}`);
    runtime.physics.addBodies(specs.map((spec, index) => ({
      id: ids[index]!,
      transform: { position: [...spec.position], rotation: [...spec.rotation], scale: [1, 1, 1] },
      collider: {
        shape: "box", size: [1, 1, 1], isStatic: false, isSensor: false, simulatePhysics: true, massKg: spec.massKg,
        primitives: [{ shape: "convex", size: [1, 1, 1], points: spec.hull.map((point) => [...point] as Vec3) }],
      },
    })));
    specs.forEach((spec, index) => {
      const id = ids[index]!;
      // The source's velocity and the outward kick, as one impulse on a body at rest.
      runtime.physics.applyImpulse(id, [
        spec.impulse[0] + spec.linearVelocity[0] * spec.massKg,
        spec.impulse[1] + spec.linearVelocity[1] * spec.massKg,
        spec.impulse[2] + spec.linearVelocity[2] * spec.massKg,
      ]);
      chunks.set(id, { origin, maxSeparation: asset.def.maxSeparation });
      budget.add({ id, ownerId: owner, bornAt: clock, expiresAt: clock + spec.lifetime });
      deps.debris.add({ id, kind: "chunk", owner, model: asset.model, fracture: asset.id, chunkIndex: spec.chunkIndex, part: null, scale: spec.scale });
    });
    removeChunks(budget.enforce(LEVEL_CHUNK_BUDGET));
  };

  /** Every chunk of the asset at a pose, index-aligned. */
  const planAll = (asset: Baked, pose: FracturePlacement, impact: FractureImpactInfo | null): ChunkSpawnSpec[] =>
    planChunkSpawns(asset.bake, { ...asset.def, maxActiveChunks: asset.bake.chunks.length }, pose, [0, 0, 0], impact);

  const releaseAround = (state: DamagedSource, specs: readonly ChunkSpawnSpec[], hit: FractureVec3, impulse: number): number[] => {
    const support = state.source.asset.def.support;
    const radius = damageRadius(support.damageRadius, support.damageRadiusPerImpulse, impulse, support.damageRadiusMax);
    const { inRadius, collapsed: cut } = releaseSupportHit(specs.map((spec) => spec.position), state.source.asset.bake.links, state.anchored, state.present, hit, radius);
    collapsed += cut.length;
    return [...inRadius, ...cut];
  };

  /** Released chunks fall: the largest become bodies (per-asset cap), the rest crumble. */
  const dropReleased = (owner: ActorId, asset: Baked, specs: readonly ChunkSpawnSpec[], released: readonly number[], origin: FractureVec3): void => {
    const chosen = released.map((index) => specs[index]!).sort((a, b) => b.volumeFraction - a.volumeFraction || a.chunkIndex - b.chunkIndex);
    const bodies = chosen.filter((spec) => !crumbles(asset.def, spec)).slice(0, asset.def.maxActiveChunks);
    presentBreak(asset.def, origin, chosen.filter((spec) => !bodies.includes(spec)));
    spawnDynamic(owner, asset, bodies, origin);
  };

  const addStaticChunks = (state: DamagedSource, specs: readonly ChunkSpawnSpec[]): void => {
    const runtime = physics();
    if (!runtime) return;
    const owner = state.source.actor;
    const standing = specs.filter((spec) => state.present[spec.chunkIndex]);
    runtime.physics.addBodies(standing.map((spec) => {
      const id = `${CHUNK_PREFIX}${owner}:static:${spec.chunkId}:${serial++}`;
      state.staticIds[spec.chunkIndex] = id;
      return {
        id,
        transform: { position: [...spec.position], rotation: [...spec.rotation], scale: [1, 1, 1] },
        collider: { shape: "box", size: [1, 1, 1], isStatic: true, isSensor: false, primitives: [{ shape: "convex", size: [1, 1, 1], points: spec.hull.map((point) => [...point] as Vec3) }] },
      };
    }));
    for (const spec of standing) {
      const id = state.staticIds[spec.chunkIndex]!;
      staticChunks.set(id, { sourceId: owner, chunkIndex: spec.chunkIndex });
      runtime.physics.setImpactEventThreshold(id, state.threshold, THRESHOLD_OWNER);
      deps.debris.add({ id, kind: "standing", owner, model: state.source.asset.model, fracture: state.source.asset.id, chunkIndex: spec.chunkIndex, part: null, scale: spec.scale,
        rest: { position: [...spec.position], rotation: quatOf(spec.rotation) } });
    }
  };

  const removeStaticChunks = (state: DamagedSource, indices: readonly number[]): void => {
    const ids = indices.map((index) => state.staticIds[index]).filter((id): id is string => !!id);
    if (ids.length === 0) return;
    const runtime = physics();
    runtime?.physics.removeEntities(ids);
    deps.debris.remove(ids);
    for (const id of ids) {
      runtime?.physics.setImpactEventThreshold(id, null, THRESHOLD_OWNER);
      const chunk = staticChunks.get(id);
      staticChunks.delete(id);
      if (chunk) state.staticIds[chunk.chunkIndex] = null;
    }
  };

  /** The actor stays (it carries the saved state) but neither draws nor collides: its chunks stand in for it. */
  const standIn = (source: Source, pose: FracturePlacement, anchored: readonly boolean[], present: boolean[], lastHitAt: number): DamagedSource => {
    const release = physics()?.suspendCollision(source.actor) ?? (() => {});
    setThreshold(source.actor, null);
    deps.hidden.set(source.actor, HIDDEN_OWNER, true);
    const state: DamagedSource = {
      source, pose, threshold: registry.breakImpulse(source.actor) ?? source.asset.def.breakImpulse,
      anchored, present, staticIds: present.map(() => null), lastHitAt, release,
    };
    damaged.set(source.actor, state);
    addStaticChunks(state, planAll(source.asset, pose, null));
    return state;
  };

  /** Nothing of it stands any more: the actor goes, as a whole break's does. `broken` counts it (a save that loads broken does not). */
  const finish = (actor: ActorId, broken = true): void => {
    if (broken) brokenSources += 1;
    deps.broke(actor);
    if (world.actor(actor)) world.destroyActors([actor]);
  };

  /**
   * First hit of an anchored source: anchors from the asset's regions and,
   * with World Support, from what the chunks touch now. False when nothing
   * anchors it; then it breaks whole.
   */
  const breakAnchored = (source: Source, impact: FractureImpactInfo): boolean => {
    const runtime = physics();
    const pose = placement(source);
    if (!runtime || !pose) return false;
    const { def, bake } = source.asset;
    const specs = planAll(source.asset, pose, impact);
    const anchored = anchoredChunks(bake.chunks, def.support.anchors);
    if (def.support.worldSupport) {
      const exclude = new Set(runtime.ids(source.actor));
      specs.forEach((spec, index) => {
        if (!anchored[index]) anchored[index] = runtime.physics.touchesStaticWorld(spec.position, quatOf(spec.rotation), spec.hull, exclude);
      });
    }
    if (!anchored.some(Boolean)) return false;
    const state = standIn(source, pose, anchored, specs.map(() => true), clock);
    const hit = impact.point ?? meanPosition(specs) ?? pose.position;
    const released = releaseAround(state, specs, hit, impact.impulse);
    removeStaticChunks(state, released);
    dropReleased(source.actor, source.asset, specs, released, hit);
    afterRelease(state);
    return true;
  };

  const afterRelease = (state: DamagedSource): void => {
    if (state.present.some(Boolean)) writeState(state.source);
    else finish(state.source.actor);
  };

  /** A later hit on a standing chunk (or `all` = a scripted collapse) of a partly broken source. */
  const hitDamaged = (actor: ActorId, hit: FractureVec3 | null, impulse: number, all = false): boolean => {
    const state = damaged.get(actor);
    if (!state) return false;
    const asset = state.source.asset;
    const point = hit ?? meanPosition(planAll(asset, state.pose, null).filter((spec) => state.present[spec.chunkIndex]));
    if (!point) return false;
    const specs = planAll(asset, state.pose, { point, impulse });
    const released = all ? state.present.flatMap((standing, index) => (standing ? [index] : [])) : releaseAround(state, specs, point, impulse);
    if (all) state.present.fill(false);
    removeStaticChunks(state, released);
    dropReleased(actor, asset, specs, released, point);
    afterRelease(state);
    return released.length > 0;
  };

  const breakActor = (actor: ActorId, impact: FractureImpactInfo | null): void => {
    const source = sources.get(actor);
    if (!source) return;
    const started = performance.now();
    breaks += 1;
    // Anchored assets break only around a hit; a scripted break still brings it all down.
    if (impact && source.asset.def.support.mode === "anchored" && breakAnchored(source, impact)) {
      lastBreakMs = performance.now() - started;
      return;
    }
    const pose = placement(source);
    if (!pose) return;
    const runtime = physics();
    const body = runtime ? [...runtime.ids(actor)][0] : undefined;
    const velocity = (body === undefined ? null : runtime?.physics.velocityOf(body)) ?? [0, 0, 0];
    const def = source.asset.def;
    const planned = planChunkSpawns(source.asset.bake, def, pose, velocity, impact);
    const origin = impact?.point ?? meanPosition(planned) ?? pose.position;
    setThreshold(actor, null);
    presentBreak(def, origin, planned.filter((spec) => crumbles(def, spec)));
    spawnDynamic(actor, source.asset, planned.filter((spec) => !crumbles(def, spec)), origin);
    finish(actor);
    lastBreakMs = performance.now() - started;
  };

  const register = async (actor: WorldActor, key: string, component: ComponentRecord): Promise<void> => {
    const token = Symbol();
    loading.set(actor.id, token);
    const asset = typeof component.asset === "string" ? await ensureBaked(component.asset) : null;
    if (loading.get(actor.id) !== token) return;
    loading.delete(actor.id);
    const live = world.actor(actor.id);
    if (!asset || !live) return;
    const meshKey = modelComponentKey(live, asset.model);
    if (meshKey === null) {
      console.warn(`forge damage: ${live.name} shows no ${asset.model}, the model of its fracture asset; it does not break.`);
      return;
    }
    const breakImpulse = typeof component.breakImpulse === "number" && component.breakImpulse > 0 ? component.breakImpulse : undefined;
    if (!registry.register(actor.id, asset.def, { enabled: true, ...(breakImpulse === undefined ? {} : { breakImpulse }) })) return;
    const source: Source = { actor: actor.id, key, meshKey, asset };
    sources.set(actor.id, source);
    const restored = restoreFractureState(live.components[key], { chunkCount: asset.bake.chunks.length, modelHash: asset.hash });
    registry.restoreDamage(actor.id, restored.damage);
    if (restored.status === "intact") {
      setThreshold(actor.id, registry.breakImpulse(actor.id));
      return;
    }
    registry.markFractured(actor.id);
    if (restored.status === "broken") {
      // Re-baked or another model since the save: the masks name other chunks. It loads broken.
      console.warn(`forge damage: saved fracture of ${live.name} no longer fits (${restored.reason}); it loads broken.`);
      finish(actor.id, false);
      return;
    }
    const pose = placement(source);
    if (pose) standIn(source, pose, restored.anchored, restored.standing, -Infinity);
  };

  const forget = (actor: ActorId): void => {
    loading.delete(actor);
    const state = damaged.get(actor);
    if (state) {
      removeStaticChunks(state, state.staticIds.map((_, index) => index));
      state.release();
      damaged.delete(actor);
    }
    deps.hidden.set(actor, HIDDEN_OWNER, false);
    if (!sources.delete(actor)) return;
    registry.unregister(actor);
    setThreshold(actor, null);
  };

  return {
    added(actors: readonly WorldActor[]): void {
      for (const actor of actors) {
        const key = componentKeyOf(actor, Fracturable.name);
        const component = key === null ? undefined : actor.components[key];
        if (key !== null && component && component.enabled !== false) void register(actor, key, component);
      }
    },
    removed(actors: readonly WorldActor[]): void {
      for (const { id } of actors) forget(id);
    },
    tick(dt: number): void {
      clock += dt;
      const runtime = physics();
      if (!runtime) return;
      if (sources.size > 0 || staticChunks.size > 0) {
        for (const impact of runtime.impacts()) {
          for (const [body, other] of [[impact.a, impact.b], [impact.b, impact.a]] as const) {
            const standing = staticChunks.get(body);
            if (standing) {
              // Debris landing on the structure does not bring it down, and the frames after a hit are the same collision.
              const state = damaged.get(standing.sourceId);
              if (!state || impact.impulse < state.threshold || other.startsWith(CHUNK_PREFIX)) continue;
              if (clock - state.lastHitAt < HIT_EPISODE_SECONDS) continue;
              state.lastHitAt = clock;
              hitDamaged(standing.sourceId, impact.point ?? null, impact.impulse);
            } else {
              const actor = runtime.owner(body);
              if (actor === undefined || isDebris(other) || runtime.owner(other) === actor || !registry.has(actor)) continue;
              if (!registry.applyImpact(actor, impact.impulse)) continue;
              breakActor(actor, { point: impact.point, impulse: impact.impulse });
            }
            // The normal points out of `a`: give the hitter part of what the source took from it.
            const back = impact.impulse * BREAKTHROUGH_RESTITUTION * (body === impact.a ? -1 : 1);
            runtime.physics.applyImpulse(other, [impact.normal[0] * back, impact.normal[1] * back, impact.normal[2] * back]);
          }
        }
      }
      removeChunks(budget.expire(clock));
      const strayed: string[] = [];
      for (const [id, chunk] of chunks) {
        if (chunk.maxSeparation <= 0) continue;
        const position = runtime.physics.simulatedTransform(id)?.position;
        if (position && Math.hypot(position[0] - chunk.origin[0], position[1] - chunk.origin[1], position[2] - chunk.origin[2]) > chunk.maxSeparation) strayed.push(id);
      }
      for (const id of strayed) budget.remove(id);
      removeChunks(strayed);
    },
    breakActor(actor: ActorId): boolean {
      if (damaged.has(actor)) return hitDamaged(actor, null, 0, true);
      if (!registry.requestBreak(actor)) return false;
      breakActor(actor, null);
      return true;
    },
    applyDamage(actor: ActorId, amount: number): boolean {
      const source = sources.get(actor);
      if (!source) return false;
      if (registry.applyDamage(actor, amount)) {
        breakActor(actor, null);
        return true;
      }
      writeState(source);
      return false;
    },
    counts() {
      const ids = registry.ids();
      return {
        fracturable: ids.length,
        fractured: brokenSources,
        damaged: damaged.size,
        activeChunks: chunks.size,
        staticChunks: staticChunks.size,
        collapsedChunks: collapsed,
        breaks, lastBreakMs, bakes, bakeMs,
      };
    },
    /** Dev: a source's state, its standing mask and its bake. */
    inspect(actor: ActorId) {
      const source = sources.get(actor);
      if (!source) return null;
      const state = damaged.get(actor);
      return {
        state: registry.state(actor), damage: registry.damage(actor), breakImpulse: registry.breakImpulse(actor),
        chunks: source.asset.bake.chunks.length, standing: state ? state.present.filter(Boolean).length : null, hash: source.asset.hash,
      };
    },
    clear(): void {
      for (const actor of [...sources.keys(), ...damaged.keys()]) forget(actor);
      removeChunks(budget.clear());
      registry.clear();
      loading.clear();
    },
  };
}

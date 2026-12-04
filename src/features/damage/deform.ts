// Impact dents at run time (plan phase 8f; Forge WebGL's deformableModule,
// rewritten onto the World). An actor with an enabled `forge.deformable`
// component whose asset names the model it shows opts into impact events at
// the asset's `dentImpulse`; a hit strong enough leaves a dent on that actor's
// own copy of the model's surfaces (engine-side `DentTarget`). The renderer
// reads them through `DamageDentsKey` (8g): a vehicle draws its own model, a
// dented static mesh leaves its instanced batch and the damage binding draws
// it. The collider never changes. A part with `detach` tears off as a loose
// body (debris, not saved). The dents and the lost parts are the component's
// run-time state, saved under the actor's GUID with the model's hash (F8-L,
// R-05): a save made on another model brings no dents onto this one.

import { parseComponentTypeTag, type ActorId, type ComponentRecord, type SubsystemContext, type Vec3, type WorldActor } from "../../core/index.ts";
import { add, rotate, scale } from "../../engine/math/affine.ts";
import { deformableDefFromAsset } from "../../engine/physics/damageAssets.ts";
import type { DamageDents, DamageDentView } from "../../engine/physics/damageService.ts";
import { captureDeformableState, restoreDeformableState } from "../../engine/physics/damageSave.ts";
import type { AssetDeformableDef } from "../../engine/physics/deformable/deformableTypes.ts";
import { DentTarget, worldToDent } from "../../engine/physics/deformable/dentTarget.ts";
import { dentDepthForImpulse, type DentVec3 } from "../../engine/physics/deformable/impactDeform.ts";
import { PhysicsRuntimeKey } from "../../engine/physics/physicsService.ts";
import { VehicleServiceKey } from "../../engine/physics/vehicle/worldVehicle.ts";
import { componentKeyOf, eulerOf, HIT_EPISODE_SECONDS, isDebris, meshPose, modelComponentKey, PART_PREFIX, type createDebris, type createHiddenActors, type ModelGeometry } from "./runtime.ts";
import { Deformable, type DeformableAssetData } from "./schema.ts";

/** Hits dented per frame; the rest wait (Forge's dentsPerFrame on high). */
const DENTS_PER_FRAME = 2;
const MAX_QUEUED_HITS = 16;
/** Loose parts kept in a level; the oldest goes first. */
const MAX_LOOSE_PARTS = 16;
const THRESHOLD_OWNER = "forge.damage.dent";
const HIDDEN_OWNER = "dents";

interface Entry {
  readonly actor: ActorId;
  /** The Deformable component's key: its record holds the saved state. */
  readonly key: string;
  /** The component that draws the model. */
  readonly meshKey: string;
  readonly model: string;
  readonly def: AssetDeformableDef;
  readonly target: DentTarget;
  readonly hash: string;
  /** Parts torn off by a hit (riders leave with them but are not listed). */
  readonly detached: Set<string>;
  /** Part ("" = body) → its running collision. */
  readonly episodes: Map<string, { startedAt: number; depth: number }>;
  /** What the renderer reads (plan 8g). */
  readonly view: DamageDentView;
  /** A static mesh: dented, it leaves its instanced batch. */
  readonly staticMesh: boolean;
}

interface Hit {
  readonly actor: ActorId;
  readonly point: Readonly<Vec3>;
  /** World unit vector, into the actor. */
  readonly direction: Readonly<Vec3>;
  readonly impulse: number;
}

export interface DeformDeps {
  readonly asset: (id: string) => Promise<DeformableAssetData | null>;
  readonly geometry: (model: string) => Promise<ModelGeometry | null>;
  readonly debris: ReturnType<typeof createDebris>;
  readonly hidden: ReturnType<typeof createHiddenActors>;
}

export function createDeformRuntime(world: SubsystemContext, deps: DeformDeps) {
  const entries = new Map<ActorId, Entry>();
  /** Actors waiting for their asset and geometry: a newer add or a removal wins. */
  const loading = new Map<ActorId, symbol>();
  const loose = new Map<string, ActorId>();
  const queue: Hit[] = [];
  let clock = 0;
  let serial = 0;
  let missed = 0;
  let skipped = 0;
  let lastDentMs = 0;
  /** Bumps when an actor starts or stops denting (the renderer's list). */
  let viewsVersion = 0;
  const physics = () => world.services.get(PhysicsRuntimeKey);

  /** A dented static mesh draws alone, with its dents (the damage binding); the batch keeps the rest. */
  const syncHidden = (entry: Entry): void => {
    if (entry.staticMesh) deps.hidden.set(entry.actor, HIDDEN_OWNER, entry.target.revision > 0);
  };

  const record = (entry: Entry): ComponentRecord | undefined => world.actor(entry.actor)?.components[entry.key];
  const writeState = (entry: Entry): void => {
    const target = record(entry);
    if (target) Object.assign(target, captureDeformableState(entry.target.dentList, entry.detached, entry.hash));
  };

  /** Wheels stay rigid: the meshes under a vehicle wheel's visual node. */
  const wheelNodes = (actor: ActorId): readonly string[] =>
    world.services.get(VehicleServiceKey)?.definition(actor)?.wheels.flatMap((wheel) => wheel.visualNode ? [wheel.visualNode] : []) ?? [];

  const setThreshold = (actor: ActorId, impulse: number | null): void => {
    const runtime = physics();
    for (const body of runtime?.ids(actor) ?? []) runtime!.physics.setImpactEventThreshold(body, impulse, THRESHOLD_OWNER);
  };

  const register = async (actor: WorldActor, key: string, component: ComponentRecord): Promise<void> => {
    const token = Symbol();
    loading.set(actor.id, token);
    const values = typeof component.asset === "string" ? await deps.asset(component.asset) : null;
    const model = values?.model ?? null;
    const meshKey = model === null ? null : modelComponentKey(actor, model);
    if (values && model !== null && meshKey === null) {
      // F8-K: the asset belongs to another model; the actor stays rigid.
      console.warn(`forge damage: ${actor.name} shows no ${model}, the model of its deformable asset; it does not dent.`);
    }
    const geometry = meshKey === null || model === null ? null : await deps.geometry(model);
    if (loading.get(actor.id) !== token) return;
    loading.delete(actor.id);
    const live = world.actor(actor.id);
    if (!values || !geometry || meshKey === null || model === null || !live) return;
    const def = deformableDefFromAsset(values);
    if (!def.enabled) return;
    const pose = meshPose(world, live, meshKey);
    const target = new DentTarget(geometry.meshes, {
      scale: [...pose.scale] as unknown as DentVec3,
      exclude: (nodes) => wheelNodes(actor.id).some((node) => nodes.includes(node)),
      parts: def.parts,
    });
    const view: DamageDentView = {
      actor: actor.id, component: meshKey, model, scale: pose.scale, maxDepth: def.maxDepth, wear: def.wear ?? null, target,
    };
    const staticMesh = parseComponentTypeTag(live.components[meshKey]?.type)?.name === "forge.staticMesh";
    const entry: Entry = { actor: actor.id, key, meshKey, model, def, target, hash: geometry.hash, detached: new Set(), episodes: new Map(), view, staticMesh };
    const detachable = new Set(def.parts?.filter((part) => part.detach).map((part) => part.id));
    const restored = restoreDeformableState(live.components[key], { modelHash: geometry.hash, maxDepth: def.maxDepth, maxDents: def.maxDents, detachable });
    // Surfaces are built now, at load, so the first crash pays only for its dent.
    target.meshes();
    if (restored.status === "ok") {
      for (const part of restored.detached) {
        target.removePart(part);
        entry.detached.add(part);
      }
      target.restore(restored.dents, def);
    } else if (restored.status === "stale") {
      console.warn(`forge damage: saved dents of ${actor.name} dropped (${restored.reason}).`);
    }
    entries.set(actor.id, entry);
    viewsVersion += 1;
    syncHidden(entry);
    writeState(entry);
    const unmatched = target.unmatchedParts();
    if (unmatched.length > 0) console.warn(`forge damage: parts of ${actor.name} match no mesh, hits land on the body: ${unmatched.join(", ")}`);
    setThreshold(actor.id, def.dentImpulse);
  };

  const removeLoose = (ids: readonly string[]): void => {
    if (ids.length === 0) return;
    physics()?.physics.removeEntities(ids);
    deps.debris.remove(ids);
    for (const id of ids) loose.delete(id);
  };

  const forget = (actor: ActorId): void => {
    loading.delete(actor);
    if (!entries.delete(actor)) return;
    viewsVersion += 1;
    deps.hidden.set(actor, HIDDEN_OWNER, false);
    setThreshold(actor, null);
    // Its loose parts would pile up where nobody goes back to.
    removeLoose([...loose].filter(([, owner]) => owner === actor).map(([id]) => id));
  };

  /** How much a hit adds after the rest of its collision; 0 = nothing new. Each part has its own collision. */
  const newDepth = (entry: Entry, part: string | null, impulse: number): number => {
    const depth = dentDepthForImpulse(entry.def, impulse);
    const episode = entry.episodes.get(part ?? "");
    if (episode && clock - episode.startedAt < HIT_EPISODE_SECONDS) {
      const extra = depth - episode.depth;
      if (extra <= 0) return 0;
      episode.depth = depth;
      return extra;
    }
    entry.episodes.set(part ?? "", { startedAt: clock, depth });
    return depth;
  };

  const tearOff = (entry: Entry, hit: Hit, partId: string, pose: ReturnType<typeof meshPose>): void => {
    const detach = entry.def.parts?.find((part) => part.id === partId)?.detach;
    const runtime = physics();
    if (!detach || hit.impulse < detach.impulse || !runtime) return;
    const piece = entry.target.detachPart(partId);
    if (!piece) return;
    entry.detached.add(partId);
    const id = `${PART_PREFIX}${entry.actor}:${partId}:${serial++}`;
    const position = add(pose.position, rotate(pose.rotation, piece.centre));
    runtime.physics.addBodies([{
      id,
      transform: { position, rotation: eulerOf(pose.rotation), scale: [1, 1, 1] },
      collider: {
        shape: "box", size: [1, 1, 1], isStatic: false, isSensor: false, simulatePhysics: true, massKg: detach.massKg,
        primitives: [{ shape: "convex", size: [1, 1, 1], points: piece.hull.map((point) => [...point] as Vec3) }],
      },
    }]);
    const bodies = [...runtime.ids(entry.actor)];
    // It starts inside the actor's collider.
    for (const body of bodies) runtime.physics.passThroughUntilApart(id, body);
    // The solver already took the hit off the actor: its velocity is the one after impact.
    const body = bodies[0];
    const velocity = (body === undefined ? null : runtime.physics.pointVelocity(body, position)) ?? [0, 0, 0];
    const outward = scale(rotate(pose.rotation, piece.outward), detach.kick);
    runtime.physics.setBodyVelocity(id, add(velocity, outward), (body === undefined ? null : runtime.physics.angularVelocityOf(body)) ?? [0, 0, 0]);
    loose.set(id, entry.actor);
    deps.debris.add({
      id, kind: "part", owner: entry.actor, model: entry.model, fracture: null, chunkIndex: -1, part: partId, scale: pose.scale,
      piece: { surfaces: piece.surfaces, centre: piece.centre as unknown as Vec3 },
    });
    if (loose.size > MAX_LOOSE_PARTS) removeLoose([loose.keys().next().value!]);
  };

  const applyHit = (hit: Hit): void => {
    const entry = entries.get(hit.actor);
    const actor = world.actor(hit.actor);
    if (!entry || !actor) return;
    const pose = meshPose(world, actor, entry.meshKey);
    const local = worldToDent(pose.position as unknown as DentVec3, pose.rotation, hit.point as unknown as DentVec3, hit.direction as unknown as DentVec3);
    const part = entry.target.partAt(local.point, local.direction, entry.def.radius);
    const depth = newDepth(entry, part, hit.impulse);
    if (depth > 0) {
      const started = performance.now();
      const outcome = entry.target.hit(local.point, local.direction, depth, entry.def);
      lastDentMs = performance.now() - started;
      if (outcome === "missed") missed += 1;
      else if (outcome === "skipped") skipped += 1;
    }
    // After the dent, so this hit's mark leaves with the part.
    if (part) tearOff(entry, hit, part, pose);
    syncHidden(entry);
    writeState(entry);
  };

  const enqueue = (hit: Hit): void => {
    if (queue.length < MAX_QUEUED_HITS) queue.push(hit);
    else skipped += 1;
  };

  return {
    added(actors: readonly WorldActor[]): void {
      for (const actor of actors) {
        const key = componentKeyOf(actor, Deformable.name);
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
      if (!runtime || entries.size === 0) return;
      for (const impact of runtime.impacts()) {
        // Out of `a`, towards `b`: the surface of `a` is pushed against the normal.
        for (const [body, other, sign] of [[impact.a, impact.b, -1], [impact.b, impact.a, 1]] as const) {
          const actor = runtime.owner(body);
          const entry = actor === undefined ? undefined : entries.get(actor);
          if (!entry || !impact.point || impact.impulse < entry.def.dentImpulse || isDebris(other) || runtime.owner(other) === actor) continue;
          enqueue({ actor: entry.actor, point: [...impact.point], direction: [impact.normal[0] * sign, impact.normal[1] * sign, impact.normal[2] * sign], impulse: impact.impulse });
        }
      }
      for (const hit of queue.splice(0, DENTS_PER_FRAME)) applyHit(hit);
    },
    dent(actor: ActorId, point: Readonly<Vec3>, direction: Readonly<Vec3>, impulse: number): boolean {
      const length = Math.hypot(direction[0], direction[1], direction[2]);
      if (!entries.has(actor) || length === 0 || !point.every(Number.isFinite) || !Number.isFinite(impulse)) return false;
      enqueue({ actor, point: [...point], direction: [direction[0] / length, direction[1] / length, direction[2] / length], impulse });
      return true;
    },
    /** A broken actor stops denting. */
    forget,
    counts() {
      let dented = 0;
      let dents = 0;
      for (const entry of entries.values()) {
        const count = entry.target.dentList.length;
        if (count > 0) dented += 1;
        dents += count;
      }
      return { deformable: entries.size, dented, dents, missed, skipped, lastDentMs, detachedParts: loose.size };
    },
    /** Dev: an actor's dents, lost parts and the vertices the latest hit moved. */
    inspect(actor: ActorId) {
      const entry = entries.get(actor);
      return entry ? { dents: entry.target.dentList.map((dent) => ({ ...dent })), detached: [...entry.detached], lastMoved: entry.target.lastMoved, lastPart: entry.target.lastPart, hash: entry.hash } : null;
    },
    /** The renderer's view of every denting actor (`DamageDentsKey`). */
    dents: {
      version: () => viewsVersion,
      list: () => [...entries.values()].map(({ view }) => view),
      of: (actor: ActorId) => entries.get(actor)?.view ?? null,
    } satisfies DamageDents,
    clear(): void {
      for (const actor of [...entries.keys()]) forget(actor);
      loading.clear();
      queue.length = 0;
    },
  };
}

import { createId, createServiceKey, LevelSettingsKey, parseComponentTypeTag, type ActorId, type AssetId, type ComponentMap, type SubsystemContext, type Transform, type Vec4, type WorldActor } from "../../core/index.ts";
import { decomposeMat4, rotate } from "../../engine/math/affine.ts";
import { ActorMotionKey } from "../../engine/world/actorMotion.ts";
import { actorMatrix, componentMatrix } from "../../engine/world/worldMatrices.ts";

export interface PlayerStartOptions {
  readonly tag?: string;
  readonly facing?: Readonly<Vec4>;
}

export interface PlayerService {
  start(options?: PlayerStartOptions): Transform;
  existing(): WorldActor | undefined;
  /** Spawns at the Player Start: an actor class (`class`) or plain `components`. */
  spawn(options?: PlayerStartOptions & {
    readonly class?: AssetId; readonly components?: ComponentMap; readonly name?: string; readonly scale?: number;
  }): WorldActor;
  possess(actor: ActorId | null): void;
  possessed(): WorldActor | undefined;
}

export const PlayerServiceKey = createServiceKey<PlayerService>("forge.player");

export function computePlayerStartSpawn(world: SubsystemContext, { tag, facing }: PlayerStartOptions = {}): Transform {
  const starts = world.componentsOf("forge.playerStart");
  const chosen = (tag ? starts.find(({ component }) => component.tag === tag) : undefined) ?? starts[0];
  if (!chosen) return { p: [0, 0, 0], r: facing ? [...facing] : [0, 0, 0, 1], s: [1, 1, 1] };
  return playerStartPose(world, chosen.actor, chosen.key);
}

export function playerStartPose(world: Pick<SubsystemContext, "actor">, actor: WorldActor, key: string): Transform {
  const pose = decomposeMat4(componentMatrix(actor, key, actorMatrix(actor, world.actor)));
  const forward = rotate(pose.r, [0, 0, -1]);
  const yaw = Math.atan2(-forward[0], -forward[2]);
  return { p: pose.p, r: [0, Math.sin(yaw / 2), 0, Math.cos(yaw / 2)], s: [1, 1, 1] };
}

export function hasPlayerCharacter(world: SubsystemContext): boolean {
  return findPlayerCharacter(world) !== undefined;
}

function findPlayerCharacter(world: SubsystemContext): WorldActor | undefined {
  return world.componentsOf("forge.characterMovement").find(({ component }) => component.player === true)?.actor
    ?? world.componentsOf("forge.behavior").find(({ component }) => component.script === "input-move")?.actor;
}

export function createPlayerService(world: SubsystemContext): PlayerService & {
  restoreBelowKillZ(): void;
  forgetSpawn(id: ActorId): void;
} {
  let current: ActorId | null = null;
  const spawnPoses = new Map<ActorId, Transform>();
  function possess(id: ActorId | null): void {
    const actor = id === null ? undefined : world.actor(id);
    if (id && !actor) throw new Error(`Cannot possess an actor outside the World: ${id}.`);
    if (actor && actor.parent === null && !spawnPoses.has(actor.id) && Object.values(actor.components).some(
      (component) => parseComponentTypeTag(component.type)?.name === "forge.characterMovement",
    )) spawnPoses.set(actor.id, structuredClone(actor.transform));
    current = id;
  }
  return {
    start: (options) => computePlayerStartSpawn(world, options),
    existing: () => findPlayerCharacter(world),
    spawn(options = {}) {
      const transform = computePlayerStartSpawn(world, options);
      if (options.scale !== undefined) transform.s = [options.scale, options.scale, options.scale];
      const base = { id: createId("actor"), name: options.name ?? "Player", parent: null, spatiallyLoaded: false, transform };
      const [actor] = world.spawnActors([options.class ? { ...base, class: options.class, overrides: {} } : {
        ...base, class: null,
        components: options.components ?? {
          movement: { type: "forge.characterMovement@1", player: true },
          behavior: { type: "forge.behavior@1", script: "input-move" },
        },
      }]);
      if (!actor) throw new Error("The supplied player pawn could not be spawned.");
      possess(actor.id);
      return actor;
    },
    possess,
    possessed: () => current === null ? undefined : world.actor(current),
    restoreBelowKillZ() {
      const actor = current === null ? undefined : world.actor(current);
      const spawn = actor && spawnPoses.get(actor.id);
      const limit = world.services.require(LevelSettingsKey).current.killZ;
      if (!actor || !spawn || actor.transform.p[1] > limit || spawn.p[1] <= limit) return;
      world.services.require(ActorMotionKey).setTransforms([{ actor: actor.id, transform: structuredClone(spawn) }]);
    },
    forgetSpawn(id) { spawnPoses.delete(id); },
  };
}

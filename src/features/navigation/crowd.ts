// The crowd in the World: `forge.crowdAgent` actors in, their transforms out.
import { parseComponentTypeTag, type ActorId, type SubsystemContext, type Vec3, type WorldActor, type WorldActorChange } from "../../core/index.ts";
import { NavCrowd, type CrowdAgentSettings } from "../../engine/navigation/navCrowd.ts";
import type { NavAabb, NavAgent } from "../../engine/navigation/navigationTypes.ts";
import type { RecastPlanner } from "../../engine/navigation/recastPlanner.ts";
import { CrowdServiceKey } from "../../engine/navigation/worldCrowd.ts";
import { PhysicsServiceKey } from "../../engine/physics/physicsService.ts";
import { TerrainResidencyKey } from "../../engine/terrain/terrainResidency.ts";
import { ActorMotionKey } from "../../engine/world/actorMotion.ts";
import { CrowdAgent } from "./schema.ts";

const SOURCE = "forge.crowd";
/** How far above and below the navigation mesh the real floor is looked for. */
const FLOOR_ABOVE = 1, FLOOR_BELOW = 1;

export function createWorldCrowd(world: SubsystemContext) {
  const crowd = new NavCrowd<ActorId>();
  const agentOf = ({ components }: WorldActor) =>
    Object.values(components).find(({ type }) => parseComponentTypeTag(type)?.name === CrowdAgent.name) as unknown as CrowdAgentSettings | undefined;
  const yawOf = ({ transform: { r } }: WorldActor): number => 2 * Math.atan2(r[1], r[3]) * 180 / Math.PI;
  const add = (actors: Iterable<WorldActor>): void => {
    for (const actor of actors) {
      const agent = agentOf(actor);
      if (!agent) continue;
      if (actor.parent !== null) {
        console.warn(`${actor.name}: a Crowd Agent walks in the world, so it cannot have a parent.`);
        continue;
      }
      const { radius, height, speed, acceleration, turnRate, turnInPlace } = agent;
      crowd.add(actor.id, { radius, height, speed, acceleration, turnRate, turnInPlace }, actor.transform.p, yawOf(actor));
    }
  };
  add(world.actors());
  /** The floor between `above` and `below`, for a body like theirs. */
  const floorAt = (x: number, z: number, above: number, below: number): number | undefined =>
    world.services.get(PhysicsServiceKey)?.castRay(
      { origin: [x, above, z], direction: [0, -1, 0], distance: above - below }, { physicalChannel: "pawn", fixedOnly: true })?.point[1];
  let stopGround: (() => void) | null = null, groundChanged = false;
  /** Whoever stands still goes up and down with ground the game changes under it. */
  const settle = (): void => {
    const terrain = world.services.get(TerrainResidencyKey);
    if (!terrain) return;
    if (!stopGround) {
      stopGround = terrain.ground.onChange(() => { groundChanged = true; });
      groundChanged = terrain.ground.all().length > 0;
    }
    if (!groundChanged) return;
    groundChanged = false;
    const settled = [...world.actors()].flatMap(({ id, transform }) => {
      if (!crowd.motion(id)) return [];
      const [x, y, z] = transform.p, ground = terrain.terrainHeightAt(x, z) ?? y;
      const floor = floorAt(x, z, Math.max(y, ground) + FLOOR_ABOVE, Math.min(y, ground) - FLOOR_BELOW);
      return floor === undefined || Math.abs(floor - y) < 1e-3 ? [] : [{ actor: id, transform: { ...transform, p: [x, floor, z] as Vec3 } }];
    });
    if (settled.length > 0) world.services.require(ActorMotionKey).setTransforms(settled);
  };
  world.services.provide(CrowdServiceKey, {
    moveTo(actor, goal) {
      if (!crowd.motion(actor) || !goal.every(Number.isFinite)) return false;
      crowd.moveTo(actor, goal);
      return true;
    },
    stop: (actor) => crowd.moveTo(actor, null),
    configure(actor, settings) {
      if (!crowd.motion(actor)) return false;
      crowd.configure(actor, settings);
      return true;
    },
    motion: (actor) => crowd.motion(actor),
  });
  return {
    get size() { return crowd.size; },
    invokers: (agent: NavAgent) => crowd.invokers(agent),
    step(dt: number, planner: RecastPlanner, agent: NavAgent, bounds: readonly NavAabb[]) {
      settle();
      const moved = crowd.step(dt, planner, agent, bounds);
      if (moved.length === 0) return;
      world.services.require(ActorMotionKey).setTransforms(moved.map(({ id, position: [x, y, z], yaw }) => {
        const half = yaw * Math.PI / 360;
        return { actor: id, transform: { ...world.actor(id)!.transform, p: [x, floorAt(x, z, y + FLOOR_ABOVE, y - FLOOR_BELOW) ?? y, z], r: [0, Math.sin(half), 0, Math.cos(half)] } };
      }), SOURCE);
    },
    actorsAdded: add,
    actorsRemoved(actors: readonly WorldActor[]) { for (const { id } of actors) crowd.remove(id); },
    actorsChanged(changes: readonly WorldActorChange[]) {
      for (const { actor, transformOnly, source } of changes) {
        if (source === SOURCE) continue;
        if (transformOnly) crowd.place(actor.id, actor.transform.p, yawOf(actor));
        else {
          crowd.remove(actor.id);
          add([actor]);
        }
      }
    },
    dispose() {
      stopGround?.();
      crowd.dispose();
    },
  };
}

// The crowd in the World: `forge.crowdAgent` actors in, their transforms out.
import { parseComponentTypeTag, type ActorId, type SubsystemContext, type WorldActor, type WorldActorChange } from "../../core/index.ts";
import { NavCrowd, type CrowdAgentSettings } from "../../engine/navigation/navCrowd.ts";
import type { NavAabb, NavAgent } from "../../engine/navigation/navigationTypes.ts";
import type { RecastPlanner } from "../../engine/navigation/recastPlanner.ts";
import { CrowdServiceKey } from "../../engine/navigation/worldCrowd.ts";
import { PhysicsServiceKey } from "../../engine/physics/physicsService.ts";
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
      const moved = crowd.step(dt, planner, agent, bounds);
      if (moved.length === 0) return;
      const physics = world.services.get(PhysicsServiceKey);
      world.services.require(ActorMotionKey).setTransforms(moved.map(({ id, position: [x, y, z], yaw }) => {
        const floor = physics?.castRay(
          { origin: [x, y + FLOOR_ABOVE, z], direction: [0, -1, 0], distance: FLOOR_ABOVE + FLOOR_BELOW },
          { physicalChannel: "pawn", fixedOnly: true });
        const half = yaw * Math.PI / 360;
        return { actor: id, transform: { ...world.actor(id)!.transform, p: [x, floor?.point[1] ?? y, z], r: [0, Math.sin(half), 0, Math.cos(half)] } };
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
    dispose: () => crowd.dispose(),
  };
}

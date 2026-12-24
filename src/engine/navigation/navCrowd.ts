// Many walkers on one navigation mesh: Detour's crowd (path corridors, sampled
// avoidance, bodies that push each other apart) behind goals by id. The mesh
// keeps every body off the walls; the planner answers whether there is a way
// and has the tiles of it built, so an agent never sets off toward a tile that
// is not there.
//
// Pure engine module: no DOM, Three.js or editor imports.

import type * as RecastCore from "@recast-navigation/core";
import type { Vec3 } from "../../core/index.ts";
import { rotateYawToward, shortestYawDeltaDeg } from "../movement/planarMovement.ts";
import { freshStuckState, isStuck, updateStuckState, type StuckState } from "./localAvoidance.ts";
import type { NavAabb, NavAgent } from "./navigationTypes.ts";
import type { RecastNavMesh } from "./recastNavMesh.ts";
import type { RecastInvoker, RecastPlanner } from "./recastPlanner.ts";

export interface CrowdAgentSettings {
  /** Body radius the others keep clear of, metres. */
  readonly radius: number;
  readonly height: number;
  /** Metres a second. */
  readonly speed: number;
  /** Metres a second, each second. */
  readonly acceleration: number;
  /** Degrees a second. */
  readonly turnRate: number;
  /** Comes about on the spot before it sets off (a gun, a cart). */
  readonly turnInPlace: boolean;
}

export interface CrowdStep<Id> {
  readonly id: Id;
  /** On the navigation mesh, up to a cell height off the real floor. */
  readonly position: Vec3;
  /** Degrees; 0 faces +Z. */
  readonly yaw: number;
}

interface Walker {
  settings: CrowdAgentSettings;
  position: Vec3;
  yaw: number;
  goal: Vec3 | null;
  /** Where it came to rest; pushed off it, it walks back. */
  place: Vec3 | null;
  /** Seconds it has stood off its place. */
  displaced: number;
  /** The way is not known yet, or has to be looked up again. */
  seeking: boolean;
  blocked: boolean;
  stuck: StuckState;
  /** Times in a row it got nowhere; from the first on it pushes through instead of dodging. */
  tries: number;
  /** Seconds until the tiles of its way are asked for again. */
  keep: number;
  agent: RecastCore.CrowdAgent | null;
}

/** Straight corners, avoidance, shorter ways when they open up. */
const MOVING = 1 | 2 | 8 | 16;
const PUSHING = 1 | 8 | 16;
const ARRIVED = 0.1;
/** The angle off its way at which an agent that turns in place may roll, degrees. */
const PIVOT = 30;
/** Slow enough to stand still, fast enough for Detour to keep the direction. */
const CREEP = 0.01;
const STUCK = { stuckAfterSeconds: 0.75 };
/** How far off its place, and how long, before a resting agent walks back. */
const DISPLACED = 0.3, DISPLACED_SECONDS = 0.75;
/** Below the planner's linger, so the tiles of a long way stay. */
const KEEP_SECONDS = 5;
const MAX_STEP = 0.05;

export class NavCrowd<Id> {
  private readonly walkers = new Map<Id, Walker>();
  /** Time for looking up ways in one step; the rest wait for the next. */
  private readonly searchBudgetMs: number;
  private readonly clockMs: () => number;
  private crowd: { readonly mesh: RecastNavMesh; readonly raw: RecastCore.Crowd; readonly size: number; readonly radius: number } | null = null;

  constructor(options: { readonly searchBudgetMs?: number; readonly clockMs?: () => number } = {}) {
    this.searchBudgetMs = options.searchBudgetMs ?? 2;
    this.clockMs = options.clockMs ?? (() => performance.now());
  }

  get size(): number {
    return this.walkers.size;
  }

  add(id: Id, settings: CrowdAgentSettings, position: Readonly<Vec3>, yaw: number): void {
    this.remove(id);
    this.walkers.set(id, {
      settings, position: [...position], yaw, goal: null, place: null, displaced: 0, seeking: false, blocked: false,
      stuck: freshStuckState([...position]), tries: 0, keep: 0, agent: null,
    });
  }

  remove(id: Id): void {
    const walker = this.walkers.get(id);
    if (walker) this.leave(walker);
    this.walkers.delete(id);
  }

  configure(id: Id, settings: Partial<CrowdAgentSettings>): void {
    const walker = this.walkers.get(id);
    if (!walker) return;
    walker.settings = { ...walker.settings, ...settings };
    this.apply(walker);
  }

  /** Puts an agent somewhere else; it looks for its way from there. */
  place(id: Id, position: Readonly<Vec3>, yaw: number): void {
    const walker = this.walkers.get(id);
    if (!walker) return;
    this.leave(walker);
    walker.position = [...position];
    walker.yaw = yaw;
    walker.place = null;
    walker.seeking = walker.goal !== null;
  }

  moveTo(id: Id, goal: Readonly<Vec3> | null): void {
    const walker = this.walkers.get(id);
    if (!walker) return;
    walker.blocked = false;
    if (goal) this.send(walker, goal);
    else this.rest(walker);
  }

  motion(id: Id): { readonly state: "idle" | "moving" | "blocked"; readonly goal: Vec3 | null; readonly velocity: Vec3 } | null {
    const walker = this.walkers.get(id);
    if (!walker) return null;
    const { x, y, z } = walker.agent?.velocity() ?? { x: 0, y: 0, z: 0 };
    const moving = walker.goal !== null && walker.goal !== walker.place;
    return { state: moving ? "moving" : walker.blocked ? "blocked" : "idle", goal: moving ? walker.goal : null, velocity: [x, y, z] };
  }

  /** The tiles to keep around the agents and their goals, one invoker a tile. */
  invokers(agent: NavAgent, tileSize = 32): RecastInvoker[] {
    const tiles = new Map<string, RecastInvoker>();
    for (const { position, goal } of this.walkers.values()) {
      for (const point of goal ? [position, goal] : [position]) {
        const key = `${Math.floor(point[0] / tileSize)}_${Math.floor(point[2] / tileSize)}`;
        if (!tiles.has(key)) tiles.set(key, { position: point, agent });
      }
    }
    return [...tiles.values()];
  }

  /** Walks everyone for `dt` seconds over the planner's mesh for the agent profile; returns those that moved or turned. */
  step(dt: number, planner: RecastPlanner, agent: NavAgent, bounds: readonly NavAabb[]): CrowdStep<Id>[] {
    if (dt <= 0 || this.walkers.size === 0) return [];
    const crowd = this.enter(planner.mesh(agent, bounds));
    this.seek(planner, agent, bounds, dt);
    for (const walker of this.walkers.values()) this.pivot(walker);
    const steps = Math.min(8, Math.ceil(dt / MAX_STEP));
    for (let step = 0; step < steps; step += 1) crowd.update(dt / steps);
    const moved: CrowdStep<Id>[] = [];
    for (const [id, walker] of this.walkers) if (this.follow(walker, dt)) moved.push({ id, position: walker.position, yaw: walker.yaw });
    return moved;
  }

  dispose(): void {
    this.drop();
    this.walkers.clear();
  }

  /** The crowd on this mesh with everyone in it whose ground is built. */
  private enter(mesh: RecastNavMesh): RecastCore.Crowd {
    let widest = 0.1;
    for (const { settings } of this.walkers.values()) widest = Math.max(widest, settings.radius);
    if (this.crowd?.mesh !== mesh || this.crowd.size < this.walkers.size || this.crowd.radius < widest) {
      this.drop();
      const size = Math.max(64, 2 ** Math.ceil(Math.log2(this.walkers.size)));
      this.crowd = { mesh, size, radius: widest, raw: mesh.createCrowd(size, widest) };
    }
    const { raw } = this.crowd;
    for (const walker of this.walkers.values()) {
      // Detour gives up on an agent whose ground is taken away; it joins again once there is some.
      if (walker.agent?.state() === 0) this.leave(walker);
      if (walker.agent) continue;
      const [x, y, z] = walker.position;
      const tile = mesh.tileAt(x, z);
      if (!mesh.hasTile(tile.x, tile.z)) continue;
      const { radius, height } = walker.settings;
      const agent = raw.addAgent({ x, y, z }, { radius, height, updateFlags: 0 });
      if (agent.agentIndex < 0) continue;
      walker.agent = agent;
      if (agent.state() === 0) {
        this.leave(walker);
        continue;
      }
      this.apply(walker);
      walker.seeking = walker.goal !== null;
    }
    return raw;
  }

  /** Looks up the ways that are missing, within the budget; the first come first. */
  private seek(planner: RecastPlanner, agent: NavAgent, bounds: readonly NavAabb[], dt: number): void {
    const started = this.clockMs();
    for (const [id, walker] of [...this.walkers]) {
      const { goal } = walker;
      if (!goal) continue;
      walker.keep -= dt;
      if (!walker.seeking) {
        if (walker.keep <= 0) {
          walker.keep = KEEP_SECONDS;
          planner.keepWay({ agent, bounds, start: walker.position, goal });
        }
        continue;
      }
      if (!walker.agent || this.clockMs() - started > this.searchBudgetMs) continue;
      const path = planner.findPath({ agent, bounds, start: walker.position, goal });
      // Whoever has been served goes behind the ones still waiting.
      this.walkers.delete(id);
      this.walkers.set(id, walker);
      if (path.status === "pending") continue;
      walker.seeking = false;
      walker.keep = KEEP_SECONDS;
      const end = path.points.at(-1);
      if (path.status === "failure" || !end) {
        walker.blocked = goal !== walker.place;
        this.rest(walker);
        continue;
      }
      if (goal !== walker.place) walker.goal = [...end];
      walker.agent.updateFlags = walker.tries > 0 ? PUSHING : MOVING;
      walker.agent.requestMoveTarget({ x: end[0], y: end[1], z: end[2] });
    }
  }

  /** An agent that turns in place gets its speed once it faces its way. */
  private pivot({ agent, goal, settings, yaw }: Walker): void {
    if (!agent || !goal || !settings.turnInPlace) return;
    const { x, z } = agent.desiredVelocity();
    const facing = (x === 0 && z === 0) || Math.abs(shortestYawDeltaDeg(yaw, heading(x, z))) <= PIVOT;
    agent.maxSpeed = facing ? settings.speed : CREEP;
  }

  /** Takes over where Detour put the agent; true when that shows. */
  private follow(walker: Walker, dt: number): boolean {
    const { agent, settings } = walker;
    if (!agent) return false;
    const { x, y, z } = agent.position();
    const [fromX, , fromZ] = walker.position, fromYaw = walker.yaw;
    walker.position = [x, y, z];
    if (walker.goal && !walker.seeking) {
      const way = settings.turnInPlace ? agent.desiredVelocity() : agent.velocity();
      const least = settings.turnInPlace ? 0 : settings.speed * 0.1;
      if (Math.hypot(way.x, way.z) > least) walker.yaw = rotateYawToward(walker.yaw, heading(way.x, way.z), settings.turnRate * dt);
      const left = Math.hypot(walker.goal[0] - x, walker.goal[2] - z);
      const turning = walker.yaw !== fromYaw && settings.turnInPlace;
      walker.stuck = turning ? freshStuckState(walker.position) : updateStuckState(walker.stuck, walker.position, dt, STUCK);
      const stuck = isStuck(walker.stuck, STUCK);
      // Someone may stand on the last metre and not give way; that is near enough.
      if (left <= ARRIVED || (stuck && walker.tries > 0 && left <= settings.radius * 4)) this.rest(walker);
      else if (stuck) {
        walker.tries += 1;
        walker.seeking = true;
        walker.stuck = freshStuckState(walker.position);
      }
    } else if (!walker.goal && !walker.place) {
      const { x: vx, z: vz } = agent.velocity();
      if (Math.hypot(vx, vz) < 0.05) walker.place = [...walker.position];
    } else if (!walker.goal && walker.place) {
      const off = Math.hypot(walker.place[0] - x, walker.place[2] - z) > DISPLACED;
      walker.displaced = off ? walker.displaced + dt : 0;
      if (walker.displaced > DISPLACED_SECONDS) this.send(walker, walker.place);
    }
    return Math.hypot(x - fromX, z - fromZ) > 1e-4 || walker.yaw !== fromYaw;
  }

  /** On a new goal it keeps walking the old way until the new one is known. */
  private send(walker: Walker, goal: Readonly<Vec3>): void {
    walker.goal = goal === walker.place ? walker.place : [...goal];
    walker.seeking = true;
    walker.tries = 0;
    walker.stuck = freshStuckState(walker.position);
  }

  private rest(walker: Walker): void {
    walker.goal = null;
    walker.seeking = false;
    // Its place is where it has slowed to a stand.
    walker.place = null;
    walker.displaced = 0;
    const { agent } = walker;
    if (!agent) return;
    agent.resetMoveTarget();
    // It no longer dodges, but still makes room for a body that pushes in.
    agent.updateFlags = 0;
  }

  private apply({ agent, settings }: Walker): void {
    if (!agent) return;
    agent.radius = settings.radius;
    agent.height = settings.height;
    agent.maxSpeed = settings.speed;
    agent.maxAcceleration = settings.acceleration;
    // Detour looks at no more than 32 bodies in reach, whichever its grid gives first: with a longer
    // reach (or wider cells) a tight crowd fills that up and the nearest ones walk into each other.
    agent.collisionQueryRange = settings.radius * 2 + (this.crowd?.radius ?? settings.radius);
    agent.pathOptimizationRange = settings.radius * 30;
  }

  private leave(walker: Walker): void {
    if (walker.agent) this.crowd?.raw.removeAgent(walker.agent);
    walker.agent = null;
  }

  private drop(): void {
    for (const walker of this.walkers.values()) walker.agent = null;
    this.crowd?.raw.destroy();
    this.crowd = null;
  }
}

const heading = (x: number, z: number): number => Math.atan2(x, z) * 180 / Math.PI;

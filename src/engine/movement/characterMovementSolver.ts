// Single-actor solver extracted from the Forge WebGL port (04b5fb23).
import type { ActorId, Vec3 } from "../../core/index.ts";
import type { PhysicsSurfaceTriangle } from "../physics/physicsQuery.ts";
import type { LaunchOptions } from "./movementHostTypes.ts";
import { facingYawFromMove, rotateYawToward } from "./planarMovement.ts";
import { groundedAt, stepVerticalMotion, type VerticalMotionState } from "./verticalMotion.ts";
import {
  filterWalkableBlockers,
  findGroundAt,
  findLandingGround,
  resolvePlanarMovementSubstepped,
  safeSubstepLength,
  type Aabb3,
  type GroundHit,
  type PlanarDelta,
} from "./characterCollision.ts";
import { slopeCosFromDegrees } from "./slopeSurface.ts";
import {
  UPHILL_SLOWDOWN_REST,
  updateUphillSlowdown,
  uphillSpeedScale,
  type UphillSlowdownState,
} from "./uphillSlowdown.ts";
import type { LocomotionInput } from "./locomotionAnimation.ts";

interface SolverTransform {
  position: Vec3;
  rotation: Vec3;
  scale: Vec3;
}

export interface SolverCharacter<Id extends string> {
  id: Id;
  transform: SolverTransform;
  movement: {
    jumpSpeed: number;
    gravityScale: number;
    rotationRate: Readonly<Vec3>;
    orientRotationToMovement: boolean;
    orientRotationToControl: boolean;
    movementMode: string;
    maxStepHeight?: number;
    maxStepDown?: number;
    maxSlopeAngleDeg: number;
    uphillSpeedScale: number;
    stepSmoothSpeed: number;
  };
  capsule: { readonly radius: number };
  colliderHalfExtents: Readonly<Vec3> | null;
  fallbackFloor: boolean;
}

interface CharacterGroundQuery<Id extends string> {
  staticBlockerAabbsNear(actor: Id, x: number, z: number, radius: number): readonly Aabb3[];
  staticSurfaceTrianglesNear(actor: Id, x: number, z: number): readonly PhysicsSurfaceTriangle[];
  hasStaticGround(actor: Id): boolean;
}

/** World inputs use feet as the origin and positive downward gravity. */
export interface CharacterStepInput<Id extends string = ActorId> {
  readonly actor: Id;
  readonly feet: Readonly<Vec3>;
  /** World X/Z. Magnitudes below one retain partial input. */
  readonly direction: readonly [number, number];
  readonly speed: number;
  readonly jump?: boolean;
  readonly jumpSpeed: number;
  readonly gravity: number;
  readonly capsule: { readonly radius: number; readonly height: number };
  readonly maxStepHeight?: number;
  readonly maxStepDown?: number;
  readonly maxSlopeAngleDeg?: number;
  readonly canOccupy?: (feet: Readonly<Vec3>) => boolean;
  readonly isGroundedAtStart?: () => boolean;
  /** Returns permitted upward travel in metres, or null when the path is clear. */
  readonly limitRise?: (feet: Readonly<Vec3>, rise: number) => number | null;
}

export interface CharacterStepResult {
  readonly feet: Vec3;
  readonly grounded: boolean;
  readonly hitCeiling: boolean;
  readonly velocity: Vec3;
}

const NO_ROTATION: Readonly<Vec3> = [0, 0, 0];

interface CharacterVertical {
  state: VerticalMotionState;
  floorY: number;
  /** Smoothed climb slope driving the uphill walk slowdown. */
  climb: UphillSlowdownState;
  /** Previous frame's raw ground-probe target height (null when not grounded on a probe). */
  lastGroundTargetY: number | null;
}

/** Per-frame snapshot of the moving platforms relevant to one character. */
interface PlatformContext {
  /** Current world AABBs of every live platform (blockers + ground surfaces). */
  readonly aabbs: readonly Aabb3[];
  /** Movement of the platform the character rides this frame (zero if none). */
  readonly carry: readonly [number, number, number];
}

const EMPTY_PLATFORM_CONTEXT: PlatformContext = { aabbs: [], carry: [0, 0, 0] };

const DEFAULT_MAX_STEP_HEIGHT = 0.45;
const DEFAULT_MAX_STEP_DOWN = 0.5;
/**
 * Upper bound on the slope angle used to scale the ground-follow down-probe with
 * this frame's horizontal travel. Walkable landscape surfaces only exist up to the
 * physics wall gate (~50°), so clamping here keeps `tan()` bounded and stops a huge
 * configured slope limit from snapping the pawn down a genuine ledge far below.
 */
const GROUND_SNAP_MAX_SLOPE_DEG = 55;
/** Horizontal knockback damping (per second) and the speed below which it stops. */
const LAUNCH_HORIZONTAL_DAMPING = 4;
const LAUNCH_MIN_SPEED = 0.05;
/**
 * Downhill slide (Öneri C) applied while grounded on a surface steeper than the
 * character's slope limit: gravity along the slope accelerates the pawn downhill,
 * damped toward a terminal speed. The damping also bleeds the slide away once the
 * pawn reaches walkable ground, and the pawn stops once it drops below the min.
 */
const SLIDE_DAMPING = 3;
const SLIDE_MIN_SPEED = 0.05;

export class CharacterMovementSolver<Id extends string = ActorId> {
  private readonly vertical = new Map<Id, CharacterVertical>();
  private readonly launchXZ = new Map<Id, [number, number]>();
  private readonly slideXZ = new Map<Id, [number, number]>();
  private readonly physics: CharacterGroundQuery<Id> | undefined;
  private readonly dynamicBlockers: ((id: Id, transform: Readonly<SolverTransform>) => readonly Aabb3[]) | undefined;

  constructor(
    physics?: CharacterGroundQuery<Id>,
    dynamicBlockers?: (id: Id, transform: Readonly<SolverTransform>) => readonly Aabb3[],
  ) {
    this.physics = physics;
    this.dynamicBlockers = dynamicBlockers;
  }

  /** Advances one actor by a positive, finite frame interval in seconds. */
  step(input: CharacterStepInput<Id>, dt: number): CharacterStepResult {
    const { actor, feet, direction: [x, z], capsule } = input;
    const radius = capsule.radius;
    const runtime: SolverCharacter<Id> = {
      id: actor,
      transform: { position: [...feet], rotation: [0, 0, 0], scale: [1, 1, 1] },
      movement: {
        jumpSpeed: input.jumpSpeed,
        gravityScale: 1,
        rotationRate: NO_ROTATION,
        orientRotationToMovement: false,
        orientRotationToControl: false,
        movementMode: "walking",
        maxStepHeight: input.maxStepHeight ?? DEFAULT_MAX_STEP_HEIGHT,
        maxStepDown: input.maxStepDown ?? DEFAULT_MAX_STEP_DOWN,
        maxSlopeAngleDeg: input.maxSlopeAngleDeg ?? 45,
        uphillSpeedScale: 0.65,
        stepSmoothSpeed: 6,
      },
      capsule,
      colliderHalfExtents: [radius, Math.max(radius, capsule.height / 2), radius],
      fallbackFloor: false,
    };
    const distance = input.speed * this.uphillScale(runtime) * dt / Math.max(1, Math.hypot(x, z));
    const planar = { dx: x * distance, dz: z * distance };
    const proposed: Vec3 = [feet[0] + planar.dx, feet[1], feet[2] + planar.dz];
    const stopped = (): CharacterStepResult => ({
      feet: [...feet], grounded: input.isGroundedAtStart?.() ?? false, hitCeiling: false, velocity: [0, 0, 0],
    });
    if (input.canOccupy?.(proposed) === false) return stopped();
    if (!this.vertical.has(actor) && input.isGroundedAtStart?.() === false) {
      const vertical = freshVertical(feet[1]);
      vertical.state = { ...vertical.state, grounded: false };
      this.vertical.set(actor, vertical);
    }
    const { locomotion, hitCeiling } = this.advance(runtime, dt, {
      planar,
      jump: input.jump === true,
      controlYaw: null,
    }, () => -input.gravity, input.limitRise);
    const next = runtime.transform.position;
    if (input.canOccupy && (next[0] !== proposed[0] || next[2] !== proposed[2]) && !input.canOccupy(next)) {
      this.forget(actor);
      return stopped();
    }
    return {
      feet: next,
      grounded: locomotion.grounded,
      hitCeiling,
      velocity: dt > 0 ? [(next[0] - feet[0]) / dt, (next[1] - feet[1]) / dt, (next[2] - feet[2]) / dt] : [0, 0, 0],
    };
  }

  clear(): void {
    this.vertical.clear();
    this.launchXZ.clear();
    this.slideXZ.clear();
  }

  forget(id: Id): void {
    this.vertical.delete(id);
    this.launchXZ.delete(id);
    this.slideXZ.delete(id);
  }

  reset(id: Id, feetY: number): void {
    this.forget(id);
    this.vertical.set(id, freshVertical(feetY));
  }

  launch(id: Id, feetY: number, velocity: Readonly<Vec3>, options: LaunchOptions): void {
    let vertical = this.vertical.get(id);
    if (!vertical) {
      vertical = freshVertical(feetY);
      this.vertical.set(id, vertical);
    }
    const currentVy = vertical.state.grounded ? 0 : vertical.state.velocityY;
    const nextVy = options.zOverride ? velocity[1] : currentVy + velocity[1];
    if (nextVy > 0) {
      // Go airborne with the upward launch; the existing landing logic lands it.
      vertical.state = { y: feetY, velocityY: nextVy, grounded: false };
    } else if (!vertical.state.grounded) {
      vertical.state = { ...vertical.state, velocityY: nextVy };
    }
    const prev = this.launchXZ.get(id) ?? [0, 0];
    this.launchXZ.set(
      id,
      options.xyOverride
        ? [velocity[0], velocity[2]]
        : [prev[0] + velocity[0], prev[1] + velocity[2]],
    );
  }

  advance(
    runtime: SolverCharacter<Id>,
    deltaSeconds: number,
    input: RuntimeMovementInput,
    getGravityY: () => number,
    limitRise?: CharacterStepInput<Id>["limitRise"],
  ): { locomotion: LocomotionInput; hitCeiling: boolean } {
    const movement = runtime.movement;
    const controlYaw = input.controlYaw;
    const planar = input.planar;
    // Snapshot the live platforms once so blocker/probe/carry all see the same
    // frame (the platform subsystem already ticked this frame's motion).
    const platformCtx = this.platformContext();
    // The player's own move resolves first (and drives facing); the platform then
    // carries the rider horizontally, resolved too so it can't shove through a wall.
    const { dx, dz } = this.resolvePlanarAgainstBlockers(runtime, planar, platformCtx.aabbs);
    runtime.transform.position[0] += dx;
    runtime.transform.position[2] += dz;
    if (platformCtx.carry[0] !== 0 || platformCtx.carry[2] !== 0) {
      const carried = this.resolvePlanarAgainstBlockers(
        runtime,
        { dx: platformCtx.carry[0], dz: platformCtx.carry[2] },
        platformCtx.aabbs,
      );
      runtime.transform.position[0] += carried.dx;
      runtime.transform.position[2] += carried.dz;
    }
    // Knockback (A6 LaunchCharacter): a decaying horizontal launch velocity is
    // applied on top of input/carry, resolved against blockers so it can't push
    // through a wall. Facing follows the player's own move (dx/dz), not knockback.
    this.applyLaunchHorizontal(runtime, deltaSeconds, platformCtx.aabbs);
    const yaw = facingYawFromMove(dx, dz);
    let targetYaw: number | null = null;
    if (
      movement.orientRotationToControl &&
      typeof controlYaw === "number" &&
      Number.isFinite(controlYaw)
    ) {
      targetYaw = controlYawToCharacterYaw(controlYaw);
    } else if (movement.orientRotationToMovement && yaw !== null) {
      targetYaw = yaw;
    }
    if (targetYaw !== null) {
      const yawRate = Math.max(0, movement.rotationRate[2]);
      runtime.transform.rotation[1] = rotateYawToward(
        runtime.transform.rotation[1],
        targetYaw,
        yawRate * deltaSeconds,
      );
    }

    const { state, hitCeiling } = this.updateVertical(
      runtime, deltaSeconds, Math.hypot(dx, dz), platformCtx, input.jump, getGravityY, limitRise,
    );
    return {
      locomotion: {
        planarSpeed: deltaSeconds > 0 ? Math.hypot(planar.dx, planar.dz) / deltaSeconds : 0,
        grounded: state.grounded,
        velocityY: state.velocityY,
      },
      hitCeiling,
    };
  }

  private updateVertical(
    runtime: SolverCharacter<Id>,
    deltaSeconds: number,
    planarDistance: number,
    platformCtx: PlatformContext,
    jump: boolean,
    getGravityY: () => number,
    limitRise: CharacterStepInput<Id>["limitRise"],
  ): { state: VerticalMotionState; hitCeiling: boolean } {
    const movement = runtime.movement;
    if (movement.movementMode !== "walking" && movement.movementMode !== "falling") {
      return { state: groundedAt(runtime.transform.position[1]), hitCeiling: false };
    }
    let vertical = this.vertical.get(runtime.id);
    if (!vertical) {
      vertical = freshVertical(runtime.transform.position[1]);
      this.vertical.set(runtime.id, vertical);
    }
    const previousY = vertical.state.y;
    const ground = this.groundAt(runtime, platformCtx.aabbs, planarDistance);
    // Measure the climb from the raw probe targets (not the smoothed floor), so
    // the uphill slowdown sees the true geometry. Airborne or probe-less frames
    // feed a flat sample, decaying the slowdown back toward full speed. A rising
    // platform's carry is subtracted so riding an elevator isn't read as climbing.
    const climbGround =
      vertical.state.grounded && !jump ? ground : null;
    const floorRise =
      climbGround && vertical.lastGroundTargetY !== null
        ? climbGround.floorY - vertical.lastGroundTargetY - platformCtx.carry[1]
        : 0;
    vertical.climb = updateUphillSlowdown(
      vertical.climb,
      floorRise,
      planarDistance,
      deltaSeconds,
    );
    vertical.lastGroundTargetY = climbGround ? climbGround.floorY : null;
    if (vertical.state.grounded) {
      if (jump) {
        vertical.floorY = ground?.floorY ?? vertical.floorY;
      } else if (ground) {
        // Keep authored step smoothing for flat blocker tops, but never let it
        // accumulate a gap above a walkable trimesh surface. On a fast descent,
        // a landscape can fall faster than `stepSmoothSpeed`; easing then leaves
        // the pawn suspended above the slope until the next probe misses it and
        // incorrectly starts falling. A walkable surface is continuous support,
        // so its downward height is safe to follow exactly. Steep surfaces remain
        // non-walkable and keep their slide behaviour below.
        const followsWalkableSlope =
          ground.walkable && ground.blocker === null && ground.floorY < vertical.floorY;
        vertical.floorY = followsWalkableSlope
          ? ground.floorY
          : approachHeight(
              vertical.floorY,
              ground.floorY,
              movement.stepSmoothSpeed * deltaSeconds,
            );
        vertical.state = groundedAt(vertical.floorY);
      } else if (runtime.fallbackFloor && !this.hasGroundProbe(runtime)) {
        vertical.state = groundedAt(vertical.floorY);
      } else {
        vertical.floorY = previousY;
        vertical.state = { y: previousY, velocityY: 0, grounded: false };
      }
    }
    vertical.state = stepVerticalMotion(vertical.state, {
      gravityY: getGravityY() * movement.gravityScale,
      jumpSpeed: movement.jumpSpeed,
      floorY: vertical.state.grounded ? vertical.floorY : null,
      dt: deltaSeconds,
      jump,
    });
    let hitCeiling = false;
    const rise = vertical.state.y - previousY;
    if (limitRise && !vertical.state.grounded && vertical.state.velocityY > 0 && rise > 0) {
      const [x, , z] = runtime.transform.position;
      const allowedRise = limitRise([x, previousY, z], rise);
      if (allowedRise !== null && allowedRise <= rise) {
        hitCeiling = true;
        vertical.state = { y: previousY + Math.max(0, allowedRise), velocityY: 0, grounded: false };
      }
    }
    if (!vertical.state.grounded) {
      const landing = this.landingGround(
        runtime,
        previousY,
        vertical.state.y,
        platformCtx.aabbs,
        planarDistance,
      );
      if (landing) {
        vertical.floorY = landing.floorY;
        vertical.state = groundedAt(landing.floorY);
      } else if (
        runtime.fallbackFloor && !this.hasGroundProbe(runtime) &&
        previousY >= vertical.floorY &&
        vertical.state.y <= vertical.floorY
      ) {
        vertical.state = groundedAt(vertical.floorY);
      }
    }
    runtime.transform.position[1] = vertical.state.y;
    this.applySteepSlide(runtime, deltaSeconds, ground, vertical.state.grounded, platformCtx.aabbs, getGravityY);
    return { state: vertical.state, hitCeiling };
  }

  /**
   * Downhill slide off a too-steep surface (Öneri C). While grounded on a
   * non-walkable slope, gravity along the incline accelerates the pawn downhill
   * (direction from the surface normal's horizontal component), damped toward a
   * terminal speed and resolved against walls. On walkable ground / airborne the
   * accumulated slide simply decays, so the pawn coasts to a stop once it reaches a
   * surface it can stand on.
   */
  private applySteepSlide(
    runtime: SolverCharacter<Id>,
    deltaSeconds: number,
    ground: GroundHit | null,
    grounded: boolean,
    platformAabbs: readonly Aabb3[],
    getGravityY: () => number,
  ): void {
    const dt = Math.max(0, deltaSeconds);
    const prev = this.slideXZ.get(runtime.id) ?? [0, 0];
    let sx = prev[0];
    let sz = prev[1];
    const normal = ground?.slopeNormal;
    if (grounded && ground && ground.walkable === false && normal) {
      const horiz = Math.hypot(normal[0], normal[2]);
      if (horiz > 1e-4) {
        // Horizontal projection of an up-facing normal points downhill; gravity's
        // component along the slope is `g·sinθ`, and its horizontal part `g·sinθ·cosθ`.
        const sinT = Math.min(1, horiz);
        const cosT = Math.max(0, normal[1]);
        const accel = Math.abs(getGravityY() * runtime.movement.gravityScale) * sinT * cosT;
        sx += (normal[0] / horiz) * accel * dt;
        sz += (normal[2] / horiz) * accel * dt;
      }
    }
    const damp = Math.exp(-SLIDE_DAMPING * dt);
    sx *= damp;
    sz *= damp;
    if (Math.hypot(sx, sz) < SLIDE_MIN_SPEED) {
      this.slideXZ.delete(runtime.id);
      return;
    }
    this.slideXZ.set(runtime.id, [sx, sz]);
    if (dt > 0) {
      const moved = this.resolvePlanarAgainstBlockers(runtime, { dx: sx * dt, dz: sz * dt }, platformAabbs);
      runtime.transform.position[0] += moved.dx;
      runtime.transform.position[2] += moved.dz;
    }
  }

  /** Applies + decays this frame's horizontal knockback (A6 LaunchCharacter). */
  private applyLaunchHorizontal(
    runtime: SolverCharacter<Id>,
    deltaSeconds: number,
    platformAabbs: readonly Aabb3[],
  ): void {
    const launch = this.launchXZ.get(runtime.id);
    if (!launch) return;
    const dt = Math.max(0, deltaSeconds);
    if (dt > 0) {
      const moved = this.resolvePlanarAgainstBlockers(
        runtime,
        { dx: launch[0] * dt, dz: launch[1] * dt },
        platformAabbs,
      );
      runtime.transform.position[0] += moved.dx;
      runtime.transform.position[2] += moved.dz;
    }
    const decay = Math.exp(-LAUNCH_HORIZONTAL_DAMPING * dt);
    const nx = launch[0] * decay;
    const nz = launch[1] * decay;
    if (Math.hypot(nx, nz) < LAUNCH_MIN_SPEED) this.launchXZ.delete(runtime.id);
    else this.launchXZ.set(runtime.id, [nx, nz]);
  }

  private resolvePlanarAgainstBlockers(
    runtime: SolverCharacter<Id>,
    planar: PlanarDelta,
    platformAabbs: readonly Aabb3[],
  ): PlanarDelta {
    const footY = runtime.transform.position[1];
    const stepUp = this.maxStepHeight(runtime);
    // Filter both channels: a blocker whose top is within step height (the ground
    // you stand on, including the platform under your feet) is not a wall, so
    // carry along it isn't self-blocked; a taller side is.
    const half = runtime.colliderHalfExtents;
    if (!half) return planar;
    // Cover the complete substepped sweep (input, carry, launch or slide), plus
    // the larger of the collider/capsule footprint and a millimetre of skin.
    const radius = Math.max(runtime.capsule.radius, half[0], half[2]) + Math.hypot(planar.dx, planar.dz) + 0.001;
    const staticBlockers = filterWalkableBlockers(footY, this.blockersNear(runtime, radius), stepUp);
    const dynamicBlockers = this.dynamicBlockers?.(runtime.id, runtime.transform) ?? [];
    const blockers =
      platformAabbs.length > 0 || dynamicBlockers.length > 0
        ? [
            ...staticBlockers,
            ...filterWalkableBlockers(footY, platformAabbs, stepUp),
            ...filterWalkableBlockers(footY, dynamicBlockers, stepUp),
          ]
        : staticBlockers;
    if (blockers.length === 0) return planar;
    const centerPosition: [number, number, number] = [
      runtime.transform.position[0],
      runtime.transform.position[1] + half[1],
      runtime.transform.position[2],
    ];
    // Substep the resolve so a fast move / dt spike can't tunnel a thin wall.
    return resolvePlanarMovementSubstepped(
      centerPosition,
      planar,
      half,
      blockers,
      safeSubstepLength(blockers),
    );
  }

  private groundAt(
    runtime: SolverCharacter<Id>,
    platformAabbs: readonly Aabb3[],
    planarDistance: number,
  ) {
    const blockers = this.groundBlockers(runtime, platformAabbs);
    const surfaces = this.groundSurfacesAt(runtime);
    if (blockers.length === 0 && surfaces.length === 0) return null;
    return findGroundAt(
      runtime.transform.position,
      blockers,
      this.groundOptions(runtime, surfaces, planarDistance),
    );
  }

  private landingGround(
    runtime: SolverCharacter<Id>,
    previousY: number,
    nextY: number,
    platformAabbs: readonly Aabb3[],
    planarDistance: number,
  ) {
    const blockers = this.groundBlockers(runtime, platformAabbs);
    const surfaces = this.groundSurfacesAt(runtime);
    if (blockers.length === 0 && surfaces.length === 0) return null;
    return findLandingGround(
      previousY,
      nextY,
      runtime.transform.position,
      blockers,
      this.groundOptions(runtime, surfaces, planarDistance),
    );
  }

  /** Static blockers plus the current moving-platform AABBs (both are standable tops). */
  private groundBlockers(runtime: SolverCharacter<Id>, platformAabbs: readonly Aabb3[]): readonly Aabb3[] {
    // Ground probes run at the resulting position; only footprint overlap plus skin is needed.
    const staticBlockers = this.blockersNear(runtime, runtime.capsule.radius + 0.001);
    if (platformAabbs.length === 0) return staticBlockers;
    return [...staticBlockers, ...platformAabbs];
  }

  private groundSurfacesAt(runtime: SolverCharacter<Id>) {
    const [x, , z] = runtime.transform.position;
    return this.physics?.staticSurfaceTrianglesNear(runtime.id, x, z) ?? [];
  }

  /**
   * Snapshots the live platforms for this frame. Moving platforms are not ported
   * (plan K12): the context is always empty, as in Forge without a platform host,
   * so blockers, ground probes and carry see static geometry only.
   */
  private platformContext(): PlatformContext {
    return EMPTY_PLATFORM_CONTEXT;
  }

  private groundOptions(
    runtime: SolverCharacter<Id>,
    surfaces: readonly PhysicsSurfaceTriangle[],
    planarDistance: number,
  ) {
    return {
      footprintHalf: this.footprintHalf(runtime),
      maxStepUp: this.maxStepHeight(runtime),
      maxStepDown: this.groundSnapDown(runtime, planarDistance),
      surfaces,
      maxSlopeCos: slopeCosFromDegrees(runtime.movement.maxSlopeAngleDeg),
    };
  }

  /**
   * Downward ground-follow distance for this frame. The base `maxStepDown` covers
   * standing and small steps; on a descending slope the surface drops by up to
   * `planarDistance * tan(slopeLimit)` in one frame, so a fast (running) move can
   * fall more than the fixed base below the feet and lose the floor — launching the
   * pawn off the incline. Scaling the probe by the horizontal travel keeps it glued
   * to any walkable slope at any speed; the slope angle is clamped
   * ({@link GROUND_SNAP_MAX_SLOPE_DEG}) so `tan()` stays bounded and the pawn can't
   * be snapped down a real ledge/cliff far below.
   */
  private groundSnapDown(runtime: SolverCharacter<Id>, planarDistance: number): number {
    const base = this.maxStepDown(runtime);
    if (!(planarDistance > 0)) return base;
    const slopeDeg = Math.min(Math.max(runtime.movement.maxSlopeAngleDeg, 0), GROUND_SNAP_MAX_SLOPE_DEG);
    return base + planarDistance * Math.tan((slopeDeg * Math.PI) / 180);
  }

  private blockersNear(runtime: SolverCharacter<Id>, radius: number): readonly Aabb3[] {
    const [x, , z] = runtime.transform.position;
    return this.physics?.staticBlockerAabbsNear(runtime.id, x, z, radius) ?? [];
  }

  private hasGroundProbe(runtime: SolverCharacter<Id>): boolean {
    if (this.blockersNear(runtime, runtime.capsule.radius + 0.001).length > 0) return true;
    if (this.groundSurfacesAt(runtime).length > 0) return true;
    // Distinguish a ledge in a world with ground from a scene with no ground geometry.
    return this.physics?.hasStaticGround(runtime.id) ?? false;
  }

  private footprintHalf(runtime: SolverCharacter<Id>): [number, number] {
    const radius = Math.max(runtime.capsule.radius, 0.001);
    return [radius, radius];
  }

  private maxStepHeight(runtime: SolverCharacter<Id>): number {
    return Math.max(runtime.movement.maxStepHeight ?? DEFAULT_MAX_STEP_HEIGHT, 0);
  }

  private maxStepDown(runtime: SolverCharacter<Id>): number {
    return Math.max(runtime.movement.maxStepDown ?? DEFAULT_MAX_STEP_DOWN, 0);
  }

  uphillScale(runtime: SolverCharacter<Id>): number {
    const vertical = this.vertical.get(runtime.id);
    if (!vertical) return 1;
    return uphillSpeedScale(vertical.climb, runtime.movement.uphillSpeedScale ?? 1);
  }
}

export interface RuntimeMovementInput {
  readonly planar: PlanarDelta;
  readonly jump: boolean;
  readonly controlYaw: number | null | undefined;
}

function controlYawToCharacterYaw(yaw: number): number {
  return facingYawFromMove(-Math.sin(yaw), -Math.cos(yaw)) ?? 0;
}

function freshVertical(floorY: number): CharacterVertical {
  return {
    state: groundedAt(floorY),
    floorY,
    climb: UPHILL_SLOWDOWN_REST,
    lastGroundTargetY: null,
  };
}

/** Moves `current` toward `target` by at most `maxDelta`; a non-positive `maxDelta` snaps. */
function approachHeight(current: number, target: number, maxDelta: number): number {
  if (!(maxDelta > 0)) return target;
  const diff = target - current;
  if (Math.abs(diff) <= maxDelta) return target;
  return current + Math.sign(diff) * maxDelta;
}

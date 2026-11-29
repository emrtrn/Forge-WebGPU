import { createServiceKey, type ActorId, type SubsystemContext, type Vec3, type WorldActor } from "../../core/index.ts";
import { capsuleGrounded, capsuleRiseLimit } from "../../engine/movement/characterClearance.ts";
import { CharacterMovementSolver } from "../../engine/movement/characterMovementSolver.ts";
import { MovementPhysicsKey, PhysicsServiceKey } from "../../engine/physics/physicsService.ts";
import { VehicleDriverKey } from "../../engine/physics/vehicle/worldVehicle.ts";
import { TerrainResidencyKey } from "../../engine/terrain/terrainResidency.ts";
import { ActorMotionKey } from "../../engine/world/actorMotion.ts";

export interface CharacterMoveInput {
  /** Desired horizontal direction and magnitude, in world coordinates. */
  readonly x: number;
  readonly z: number;
  readonly sprint?: boolean;
  readonly jump?: boolean;
  readonly crouch?: boolean;
}

export interface CharacterMotion {
  readonly grounded: boolean;
  readonly crouched: boolean;
  readonly height: number;
}

export interface CharacterMovementService {
  move(actor: ActorId, input: CharacterMoveInput, dt: number): CharacterMotion | null;
  /** What the last `move` of this actor reported; null before one. */
  motion(actor: ActorId): CharacterMotion | null;
}

export const CharacterMovementKey = createServiceKey<CharacterMovementService>("forge.characterMovement");

interface CharacterMovementConfig {
  readonly radius: number;
  readonly standingHeight: number;
  readonly crouchedHeight: number;
  readonly walkSpeed: number;
  readonly sprintSpeed: number;
  readonly crouchSpeed: number;
  readonly jumpSpeed: number;
  readonly gravity: number;
  readonly maxStepHeight: number;
  readonly maxStepDown: number;
  readonly maxSlopeAngleDeg: number;
}

export function createCharacterMovement(
  world: SubsystemContext,
  nearbyCellsReady: (position: readonly [number, number], radius: number) => boolean,
  readConfig: (actor: WorldActor) => CharacterMovementConfig | undefined,
) {
  const heights = new Map<ActorId, number>();
  const motions = new Map<ActorId, CharacterMotion>();
  const configs = new Map<ActorId, CharacterMovementConfig>();
  let solver: CharacterMovementSolver | undefined;
  const ready = (feet: Readonly<Vec3>, radius: number): boolean => {
    const area: readonly [number, number] = [feet[0], feet[2]];
    if (!nearbyCellsReady(area, radius)) return false;
    const terrain = world.services.get(TerrainResidencyKey);
    if (!terrain) return true;
    return world.componentsOf("forge.terrain").every(({ actor, key, component }) =>
      typeof component.data !== "string" || terrain.has(actor.id, key)) && terrain.available(area, radius);
  };
  const remember = (id: ActorId, motion: CharacterMotion): CharacterMotion => {
    motions.set(id, motion);
    return motion;
  };
  return {
    motion: (id: ActorId) => motions.get(id) ?? null,
    move(id: ActorId, input: CharacterMoveInput, dt: number): CharacterMotion | null {
      const actor = world.actor(id);
      const physics = world.services.get(PhysicsServiceKey);
      const geometry = world.services.get(MovementPhysicsKey);
      if (!actor || actor.parent !== null || world.services.get(VehicleDriverKey)?.seated(id) ||
          !physics || !geometry || !Number.isFinite(dt) || dt < 0 ||
          !Number.isFinite(input.x) || !Number.isFinite(input.z)) return null;
      const data = configs.get(id) ?? readConfig(actor);
      if (!data) return null;
      configs.set(id, data);
      const radius = data.radius;
      const standing = Math.max(radius * 2, data.standingHeight);
      const crouchedHeight = Math.max(radius * 2, Math.min(standing, data.crouchedHeight));
      const feet = actor.transform.p;
      let height = heights.get(id) ?? standing;
      const desired = input.crouch ? crouchedHeight : standing;
      if (desired <= height || capsuleRiseLimit(physics, id, feet, { radius, height }, desired - height) === null) height = desired;
      heights.set(id, height);
      const crouched = height < standing;
      const capsule = { radius, height };
      const isGroundedAtStart = () => capsuleGrounded(physics, id, feet, capsule);
      if (dt === 0 || !ready(feet, radius)) return remember(id, { grounded: isGroundedAtStart(), crouched, height });
      const speed = crouched ? data.crouchSpeed : input.sprint ? data.sprintSpeed : data.walkSpeed;
      solver ??= new CharacterMovementSolver(geometry);
      const move = solver.step({
        actor: id,
        feet,
        direction: [input.x, input.z],
        speed,
        jump: input.jump === true,
        jumpSpeed: data.jumpSpeed,
        gravity: data.gravity,
        maxStepHeight: data.maxStepHeight,
        maxStepDown: data.maxStepDown,
        maxSlopeAngleDeg: data.maxSlopeAngleDeg,
        capsule,
        canOccupy: (next) => ready(next, radius),
        isGroundedAtStart,
        limitRise: (at, rise) => capsuleRiseLimit(physics, id, at, capsule, rise),
      }, dt);
      world.services.require(ActorMotionKey).setTransforms([{
        actor: id, transform: { ...actor.transform, p: move.feet },
      }], "forge.player");
      return remember(id, { grounded: move.grounded, crouched, height });
    },
    forget(id: ActorId) {
      configs.delete(id);
      heights.delete(id);
      motions.delete(id);
      solver?.forget(id);
    },
  };
}

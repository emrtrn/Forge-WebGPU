import type { ActorId, SubsystemContext, Vec3, WorldActor } from "../../core/index.ts";
import { length, rotate, sub } from "../../engine/math/affine.ts";
import { PhysicsRuntimeKey, PhysicsServiceKey } from "../../engine/physics/physicsService.ts";
import { NEUTRAL_VEHICLE_INPUT, type VehicleMotionState, type VehicleState } from "../../engine/physics/vehicle/vehicleTypes.ts";
import { VehicleServiceKey, type VehicleEntryService } from "../../engine/physics/vehicle/worldVehicle.ts";
import { TerrainResidencyKey } from "../../engine/terrain/terrainResidency.ts";
import { ActorMotionKey } from "../../engine/world/actorMotion.ts";
import { CellStreamingKey } from "../../runtime/streaming/cellStreaming.ts";
import { PlayerServiceKey } from "./playerSpawn.ts";

const ENTER_RADIUS = 3.5;
const MAX_EXIT_SPEED = 2;
export const PARKED_VEHICLE_INPUT = { ...NEUTRAL_VEHICLE_INPUT, handbrake: true };

export function createVehicleEntry(
  world: SubsystemContext,
  candidates: () => Iterable<WorldActor>,
  motionFor: (actor: ActorId) => VehicleMotionState | null,
): VehicleEntryService & {
  seated(actor: ActorId): boolean;
  update(): ActorId | null;
  release(): void;
} {
  let session: { pawn: ActorId; car: ActorId; restoreCollision: () => void; exiting: boolean } | null = null;
  const players = () => world.services.get(PlayerServiceKey);
  const vehicles = () => world.services.get(VehicleServiceKey);
  const release = () => {
    if (!session) return;
    const { car, pawn, restoreCollision } = session;
    session = null;
    restoreCollision();
    vehicles()?.input(car, PARKED_VEHICLE_INPUT);
    const player = players();
    const possessed = player?.possessed();
    if (!possessed || possessed.id === car) player?.possess(world.actor(pawn) ? pawn : null);
  };

  return {
    enter() {
      if (session) return null;
      const player = players();
      const pawn = player?.possessed();
      const physics = world.services.get(PhysicsRuntimeKey);
      const query = world.services.get(PhysicsServiceKey);
      if (!player || !pawn || pawn.parent !== null || !physics || !query ||
          !world.componentsOf("forge.characterMovement").some(({ actor }) => actor.id === pawn.id)) return null;
      let nearest: ActorId | null = null;
      let bestDistance = ENTER_RADIUS;
      const [x, y, z] = pawn.transform.p;
      const from: Vec3 = [x, y + 0.85, z];
      for (const car of candidates()) {
        if (car.id === pawn.id || car.parent !== null || !vehicles()?.state(car.id)) continue;
        const target = physics.physics.closestColliderPoint(physics.ids(car.id), from, bestDistance);
        if (!target || (target.distance === bestDistance && nearest !== null)) continue;
        const blocked = target.distance > 0 && query.castRay({
          origin: from, direction: sub(target.point, from), distance: target.distance,
        }, { physicalChannel: "pawn", ignore: [pawn.id, car.id] });
        if (blocked) continue;
        nearest = car.id;
        bestDistance = target.distance;
      }
      if (!nearest || world.services.get(CellStreamingKey)?.retainActorTrees([nearest, pawn.id]) === false) return null;
      session = { pawn: pawn.id, car: nearest, restoreCollision: physics.suspendCollision(pawn.id), exiting: false };
      player.possess(nearest);
      return nearest;
    },
    exit() { if (session) session.exiting = true; },
    mounted: () => session?.car ?? null,
    seated: (actor) => session?.pawn === actor,
    update() {
      if (!session) return null;
      const { pawn: pawnId, car: carId } = session;
      const car = world.actor(carId);
      const pawn = world.actor(pawnId);
      const service = vehicles();
      const state = service?.state(carId);
      const motion = motionFor(carId);
      if (!pawn || !car || !state || !motion || players()?.possessed()?.id !== carId) {
        release();
        return null;
      }
      if (!session.exiting) return null;
      if (length(motion.linearVelocity) > MAX_EXIT_SPEED) {
        const forward = state.forwardSpeed;
        const threshold = service?.definition(carId)?.reverseSpeedThreshold ?? 0.5;
        const braking = forward > threshold ? { brake: 1, throttle: 0 } :
          forward < -threshold ? { brake: 0, throttle: 1 } : { brake: 0, throttle: 0 };
        service?.input(carId, { ...PARKED_VEHICLE_INPUT, ...braking });
        return carId;
      }
      const foot = findExit(world, pawn, car, state);
      if (!foot) {
        // A second interaction retries after the player has repositioned the vehicle.
        session.exiting = false;
        service?.input(carId, PARKED_VEHICLE_INPUT);
        return carId;
      }
      world.services.require(ActorMotionKey).setTransforms([{
        actor: pawnId, transform: { ...pawn.transform, p: foot },
      }], "forge.vehicle.entry");
      release();
      return carId;
    },
    release,
  };
}

function findExit(world: SubsystemContext, pawn: WorldActor, car: WorldActor, state: VehicleState): Vec3 | null {
  const physics = world.services.get(PhysicsServiceKey);
  if (!physics) return null;
  const config = world.componentsOf("forge.characterMovement").find(({ actor }) => actor.id === pawn.id)?.component;
  const radius = typeof config?.radius === "number" ? config.radius : 0.32;
  const height = Math.max(radius * 2, typeof config?.standingHeight === "number" ? config.standingHeight : 1.8);
  const maxSlope = typeof config?.maxSlopeAngleDeg === "number" ? config.maxSlopeAngleDeg : 45;
  const [x, y, z] = car.transform.p;
  const forward = rotate(car.transform.r, [0, 0, 1]);
  const yaw = Math.atan2(forward[0], forward[2]);
  const sin = Math.sin(yaw), cos = Math.cos(yaw);
  const contacts = state.wheels.flatMap(({ contactPoint }) => contactPoint ? [contactPoint[1]] : []);
  if (!contacts.length) return null;
  const groundY = Math.min(...contacts);
  const side = Math.max(1.7, ...state.wheels.map((wheel) => Math.abs(wheel.position[0]) + radius + 0.45));
  const rear = Math.max(3.2, ...state.wheels.map((wheel) => -wheel.position[2] + wheel.radius + radius + 0.45));
  for (const [dx, dz] of [[cos * side, -sin * side], [-cos * side, sin * side], [-sin * rear, -cos * rear]] as const) {
    const area = [x + dx, z + dz] as const;
    if (world.services.get(CellStreamingKey)?.isAreaActive(area, radius) === false ||
        world.services.get(TerrainResidencyKey)?.available(area, radius) === false) continue;
    const ground = physics.castRay({ origin: [area[0], Math.max(y + 0.2, groundY + 0.6), area[1]],
      direction: [0, -1, 0], distance: Math.max(y + 0.2 - groundY, 0.6) + 0.8 },
    { physicalChannel: "pawn", ignore: [pawn.id, car.id] });
    if (!ground || ground.normal[1] < Math.cos(maxSlope * Math.PI / 180) || ground.point[1] > groundY + 0.45) continue;
    const foot: Vec3 = [area[0], ground.point[1] + 0.06, area[1]];
    const occupied = physics.castShape({
      origin: [foot[0], foot[1] + height / 2, foot[2]], direction: [0, 1, 0], distance: 0,
      shape: { kind: "capsule", radius, halfHeight: height / 2 - radius },
    }, { physicalChannel: "pawn", ignore: [pawn.id] });
    if (!occupied) return foot;
  }
  return null;
}

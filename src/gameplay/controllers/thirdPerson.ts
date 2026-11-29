// Third-person controller (plan S11; pilot: the Starter TPS game mode). The
// camera orbits a pivot above the feet on a spring arm; WASD walks relative to
// the camera and the character turns toward where it walks. Interact uses the
// focused interactable (`InteractionKey`), else gets into the nearest drivable
// vehicle (`VehicleEntryKey`); possession then moves to it.

import { clampPitch, lookQuaternion, planarMove } from "../../engine/camera/orbitCamera.ts";
import { springArmPosition } from "../../engine/camera/springArm.ts";
import { rotate } from "../../engine/math/affine.ts";
import { PhysicsServiceKey } from "../../engine/physics/physicsService.ts";
import { VehicleEntryKey } from "../../engine/physics/vehicle/worldVehicle.ts";
import { ActorMotionKey } from "../../engine/world/actorMotion.ts";
import { CharacterMovementKey } from "../character/characterMovement.ts";
import { InteractionKey } from "../interaction/interaction.ts";
import { DEG, type ControllerFactory, type ThirdPersonSettings } from "./controllerTypes.ts";

export const thirdPersonController: ControllerFactory<ThirdPersonSettings> = (env, pawn, settings, previous) => {
  const { world, input, camera } = env;
  const start = world.actor(pawn)?.transform.r;
  const pitchMin = settings.pitchMinDeg * DEG, pitchMax = settings.pitchMaxDeg * DEG;
  let yaw = previous?.yaw ?? (start ? 2 * Math.atan2(start[1], start[3]) : 0);
  let pitch = clampPitch(settings.startPitchDeg * DEG, pitchMin, pitchMax);
  const held = (action: string) => Number(input.get(action).held);
  return {
    pointerLock: true,
    touch: false,
    update(dt) {
      const actor = world.actor(pawn);
      if (!actor) return;
      // The prompted interactable comes first; with none, interact gets into a vehicle.
      if (input.get("interact").pressed && !world.services.get(InteractionKey)?.interact() &&
          settings.enterVehicles && world.services.get(VehicleEntryKey)?.enter()) return;
      const [lookX, lookY] = input.pointerDelta();
      yaw -= lookX * settings.lookSensitivity;
      pitch = clampPitch(pitch - lookY * settings.lookSensitivity, pitchMin, pitchMax);
      const { x, z } = planarMove(yaw, held("move-forward") - held("move-back"), held("move-right") - held("move-left"));
      const [beforeX, , beforeZ] = actor.transform.p;
      world.services.get(CharacterMovementKey)?.move(pawn, { x, z, sprint: input.get("sprint").held, jump: input.get("jump").pressed }, dt);
      const moved = world.actor(pawn);
      if (!settings.faceMovement || !moved) return;
      const dx = moved.transform.p[0] - beforeX, dz = moved.transform.p[2] - beforeZ;
      if (Math.hypot(dx, dz) <= 1e-4) return;
      const halfYaw = Math.atan2(-dx, -dz) / 2;
      world.services.get(ActorMotionKey)?.setTransforms([{
        actor: pawn, transform: { ...moved.transform, r: [0, Math.sin(halfYaw), 0, Math.cos(halfYaw)] },
      }], "forge.player");
    },
    place() {
      const actor = world.actor(pawn);
      if (!actor) return;
      const [x, y, z] = actor.transform.p;
      const quaternion = lookQuaternion({ yaw, pitch });
      const position = springArmPosition(world.services.get(PhysicsServiceKey), [x, y + settings.pivotHeight, z],
        rotate(quaternion, [0, 0, 1]), settings.cameraDistance, settings.probeRadius, [pawn]);
      camera.set({ position, quaternion, fov: env.fovOverride() ?? settings.fov });
    },
    view: () => ({ yaw, pitch }),
  };
};

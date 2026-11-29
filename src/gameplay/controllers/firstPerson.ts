// First-person controller (plan S11; pilot: FPS Sandbox M1's player). Look
// from the eye, walk, sprint, jump and crouch; the eye height eases between
// standing and crouched. The weapon, its view model pose and aiming are the
// game's: it reads the view from `PlayerViewKey` and zooms with `setFov`.

import { clampPitch, lookQuaternion, planarMove } from "../../engine/camera/orbitCamera.ts";
import { VehicleEntryKey } from "../../engine/physics/vehicle/worldVehicle.ts";
import { CharacterMovementKey } from "../character/characterMovement.ts";
import { InteractionKey } from "../interaction/interaction.ts";
import { DEG, type ControllerFactory, type FirstPersonSettings } from "./controllerTypes.ts";

function approach(current: number, target: number, step: number): number {
  const delta = target - current;
  return Math.abs(delta) <= step ? target : current + Math.sign(delta) * step;
}

/** The pilot's crouch keys; binding replaces, so a game's own binding of these codes is kept only if made later. */
export const CROUCH_CODES = ["ControlLeft", "KeyC"] as const;

export const firstPersonController: ControllerFactory<FirstPersonSettings> = (env, pawn, settings, previous) => {
  const { world, input, camera } = env;
  const start = world.actor(pawn)?.transform.r;
  const limit = settings.pitchLimitDeg * DEG;
  let yaw = previous?.yaw ?? (start ? 2 * Math.atan2(start[1], start[3]) : 0);
  let pitch = 0;
  let eyeHeight = settings.eyeHeight;
  const eyeSpeed = Math.abs(settings.eyeHeight - settings.crouchedEyeHeight) / Math.max(settings.crouchTransitionSeconds, 1e-6);
  for (const code of CROUCH_CODES) input.bind(code, "crouch");
  const held = (action: string) => Number(input.get(action).held);
  return {
    pointerLock: true,
    touch: true,
    update(dt) {
      if (!world.actor(pawn)) return;
      // The prompted interactable comes first; with none, interact gets into a vehicle.
      if (input.get("interact").pressed && !world.services.get(InteractionKey)?.interact() &&
          settings.enterVehicles && world.services.get(VehicleEntryKey)?.enter()) return;
      const [dx, dy] = input.pointerDelta();
      yaw -= dx * settings.lookSensitivity + input.axis("look-x") * settings.stickLookSpeed * dt;
      pitch = clampPitch(pitch - dy * settings.lookSensitivity - input.axis("look-y") * settings.stickLookSpeed * dt, -limit, limit);
      const { x, z } = planarMove(yaw, held("move-forward") - held("move-back"), held("move-right") - held("move-left"));
      const move = world.services.get(CharacterMovementKey)?.move(pawn, {
        x, z, sprint: input.get("sprint").held, jump: input.get("jump").pressed, crouch: input.get("crouch").held,
      }, dt);
      eyeHeight = approach(eyeHeight, move?.crouched ? settings.crouchedEyeHeight : settings.eyeHeight, eyeSpeed * dt);
    },
    place() {
      const actor = world.actor(pawn);
      if (!actor) return;
      const [x, y, z] = actor.transform.p;
      camera.set({ position: [x, y + eyeHeight, z], quaternion: lookQuaternion({ yaw, pitch }), fov: env.fovOverride() ?? settings.fov });
    },
    view: () => ({ yaw, pitch }),
  };
};

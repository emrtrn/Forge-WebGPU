// Vehicle controller (plan S11; pilot: the Starter TPS game mode's driving
// camera). The vehicle feature drives the possessed car from the keys; this is
// the camera that orbits it, turns with it, and Interact gets out (the entry
// service brakes, finds a free spot, and gives possession back to the pawn).

import { clampPitch, headingYaw, lookQuaternion, wrapAngle } from "../../engine/camera/orbitCamera.ts";
import { springArmPosition } from "../../engine/camera/springArm.ts";
import { rotate } from "../../engine/math/affine.ts";
import { PhysicsServiceKey } from "../../engine/physics/physicsService.ts";
import { VehicleEntryKey } from "../../engine/physics/vehicle/worldVehicle.ts";
import { DEG, type ControllerFactory, type VehicleCameraSettings } from "./controllerTypes.ts";

/** A vehicle's forward axis in its own space. */
const FORWARD = [0, 0, 1] as const;

export const vehicleController: ControllerFactory<VehicleCameraSettings> = (env, car, settings, previous) => {
  const { world, input, camera } = env;
  const start = world.actor(car)?.transform.r;
  const pitchMin = settings.pitchMinDeg * DEG, pitchMax = settings.pitchMaxDeg * DEG;
  let lastHeading = (start && headingYaw(start, FORWARD)) ?? previous?.yaw ?? 0;
  let yaw = lastHeading;
  let pitch = clampPitch(settings.entryPitchDeg * DEG, pitchMin, pitchMax);
  return {
    pointerLock: true,
    touch: false,
    update() {
      const actor = world.actor(car);
      if (!actor) return;
      const entry = world.services.get(VehicleEntryKey);
      if (input.get("interact").pressed && entry?.mounted() === car) entry.exit();
      if (settings.followHeading) {
        const heading = headingYaw(actor.transform.r, FORWARD);
        if (heading !== null) {
          yaw += wrapAngle(heading - lastHeading);
          lastHeading = heading;
        }
      }
      const [lookX, lookY] = input.pointerDelta();
      yaw -= lookX * settings.lookSensitivity;
      pitch = clampPitch(pitch - lookY * settings.lookSensitivity, pitchMin, pitchMax);
    },
    place() {
      const actor = world.actor(car);
      if (!actor) return;
      const [x, y, z] = actor.transform.p;
      const quaternion = lookQuaternion({ yaw, pitch });
      // The seated pawn's collision is suspended while it rides, so only the car is skipped.
      const position = springArmPosition(world.services.get(PhysicsServiceKey), [x, y + settings.pivotHeight, z],
        rotate(quaternion, [0, 0, 1]), settings.cameraDistance, settings.probeRadius, [car]);
      camera.set({ position, quaternion, fov: env.fovOverride() ?? settings.fov });
    },
    view: () => ({ yaw, pitch }),
  };
};

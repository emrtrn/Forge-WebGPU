// Vehicle controller (plan S11; pilot: the Starter TPS game mode's driving
// camera). The vehicle feature drives the possessed car from the keys; this is
// the camera. It has four views, cycled by the `switch-camera` action (C):
// a chase camera that orbits the car, a farther chase, the driver's seat and
// the front bumper. The last two ride rigidly on the car and the mouse turns
// the head within a limit. Interact gets out (the entry service brakes, finds a
// free spot, and gives possession back to the pawn).

import { clampPitch, headingYaw, lookQuaternion, wrapAngle } from "../../engine/camera/orbitCamera.ts";
import { springArmPosition } from "../../engine/camera/springArm.ts";
import { SNOW_DRIFT_DEPTH_SHARE, snowCoverDepth } from "../../engine/environment/snowSurface.ts";
import { WorldEnvironmentKey } from "../../engine/environment/worldEnvironmentRuntime.ts";
import { multiplyQuat, rotate, type Quat } from "../../engine/math/affine.ts";
import { PhysicsServiceKey } from "../../engine/physics/physicsService.ts";
import { VehicleEntryKey } from "../../engine/physics/vehicle/worldVehicle.ts";
import { DEG, type ControllerFactory, type VehicleCameraSettings } from "./controllerTypes.ts";

/** A vehicle's forward axis in its own space. */
const FORWARD = [0, 0, 1] as const;

/** The views in the order C cycles them. */
export const VEHICLE_CAMERA_VIEWS = ["chase", "farChase", "cockpit", "bumper"] as const;
export type VehicleCameraView = typeof VEHICLE_CAMERA_VIEWS[number];

/** The view that follows `view` when the camera is switched. */
export function nextVehicleCameraView(view: VehicleCameraView): VehicleCameraView {
  return VEHICLE_CAMERA_VIEWS[(VEHICLE_CAMERA_VIEWS.indexOf(view) + 1) % VEHICLE_CAMERA_VIEWS.length]!;
}

/**
 * The keys that cycle the views. A code has one action, and the first-person
 * controller binds C to crouch when it starts, so the car's controller binds
 * its own keys as it starts: C belongs to the camera while driving and goes
 * back to crouch when the player gets out and first person starts again.
 */
export const SWITCH_CAMERA_CODES = ["KeyC"] as const;

export const vehicleController: ControllerFactory<VehicleCameraSettings> = (env, car, settings, previous) => {
  const { world, input, camera } = env;
  for (const code of SWITCH_CAMERA_CODES) input.bind(code, "switch-camera");
  const start = world.actor(car)?.transform.r;
  const pitchMin = settings.pitchMinDeg * DEG, pitchMax = settings.pitchMaxDeg * DEG;
  let heading = (start && headingYaw(start, FORWARD)) ?? previous?.yaw ?? 0;
  let yaw = heading;
  let pitch = clampPitch(settings.entryPitchDeg * DEG, pitchMin, pitchMax);
  let view: VehicleCameraView = "chase";
  // The head's turn relative to the car in the attached views; 0 looks straight ahead.
  let headYaw = 0, headPitch = 0;
  const attached = () => view === "cockpit" || view === "bumper";
  return {
    pointerLock: true,
    touch: false,
    update() {
      const actor = world.actor(car);
      if (!actor) return;
      const entry = world.services.get(VehicleEntryKey);
      if (input.get("interact").pressed && entry?.mounted() === car) entry.exit();
      if (input.get("switch-camera").pressed) {
        view = nextVehicleCameraView(view);
        headYaw = 0;
        headPitch = 0;
      }
      const [lookX, lookY] = input.pointerDelta();
      if (attached()) {
        const yawLimit = settings.interiorLookYawDeg * DEG, pitchLimit = settings.interiorLookPitchDeg * DEG;
        headYaw = Math.min(yawLimit, Math.max(-yawLimit, headYaw - lookX * settings.lookSensitivity));
        headPitch = clampPitch(headPitch - lookY * settings.lookSensitivity, -pitchLimit, pitchLimit);
      } else {
        yaw -= lookX * settings.lookSensitivity;
        pitch = clampPitch(pitch - lookY * settings.lookSensitivity, pitchMin, pitchMax);
      }
    },
    place() {
      const actor = world.actor(car);
      if (!actor) return;
      // Read after physics, with the position: a heading from before it trails by one frame's turn, and that
      // gap changes with the frame time, so the car shakes on screen whenever it turns.
      const next = headingYaw(actor.transform.r, FORWARD);
      if (next !== null) {
        if (settings.followHeading) yaw += wrapAngle(next - heading);
        heading = next;
      }
      const [x, y, z] = actor.transform.p;
      if (attached()) {
        const eye = view === "cockpit" ? settings.cockpitEye : settings.bumperEye;
        const offset = rotate(actor.transform.r, eye);
        // Looking straight ahead is yaw π in the car's own space (yaw 0 looks toward -Z).
        const quaternion: Quat = multiplyQuat(actor.transform.r, lookQuaternion({ yaw: Math.PI + headYaw, pitch: headPitch }));
        camera.set({
          position: [x + offset[0], y + offset[1], z + offset[2]],
          quaternion,
          fov: env.fovOverride() ?? (view === "cockpit" ? settings.cockpitFov : settings.bumperFov),
        });
        return;
      }
      const quaternion = lookQuaternion({ yaw, pitch });
      const distance = view === "farChase" ? settings.farCameraDistance : settings.cameraDistance;
      // Colliders stay bare. Use the drift crest so the camera doesn't bob over every patch or rut.
      const weather = world.services.get(WorldEnvironmentKey);
      const surface = weather?.controller.current()?.surface;
      const snow = surface && weather?.environment
        ? snowCoverDepth(surface, weather.environment.surface.snowSpread) * (1 + SNOW_DRIFT_DEPTH_SHARE) : 0;
      // In very deep snow keep the probe's lower end above the car origin as the sweep starts.
      const pivotHeight = Math.max(settings.pivotHeight, snow + settings.pivotHeight * 0.5);
      // The seated pawn's collision is suspended while it rides, so only the car is skipped.
      const position = springArmPosition(world.services.get(PhysicsServiceKey), [x, y + pivotHeight, z],
        rotate(quaternion, [0, 0, 1]), distance, settings.probeRadius, [car], snow);
      camera.set({ position, quaternion, fov: env.fovOverride() ?? settings.fov });
    },
    // Where the driver looks, for aim and game code: the heading plus the head turn in the attached views.
    view: () => attached() ? { yaw: wrapAngle(heading + headYaw), pitch: headPitch } : { yaw, pitch },
  };
};

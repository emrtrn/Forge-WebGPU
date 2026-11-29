// Top-down / RTS camera (plan S11; pilot: samples/rts, with Forge's
// rtsCameraGameMode zoom and edge band). The possessed actor is the ground
// focus: WASD and the screen edge slide it along the fixed heading, the wheel
// zooms, and the camera sits behind and above it at the fixed tilt. Unit
// selection and commands are the game's.

import { lookQuaternion } from "../../engine/camera/orbitCamera.ts";
import {
  combinePanIntent, edgePanIntent, keyPanIntent, panSpeedForDistance, rtsCameraPosition, rtsPanStep, zoomDistance,
  type RtsCameraSettings,
} from "../../engine/camera/rtsCameraControl.ts";
import { ActorMotionKey } from "../../engine/world/actorMotion.ts";
import { DEG, type ControllerFactory, type TopDownCameraSettings } from "./controllerTypes.ts";

export const topDownCamera: ControllerFactory<TopDownCameraSettings> = (env, focusActor, settings) => {
  const { world, input, camera } = env;
  const rts: RtsCameraSettings = {
    yawDeg: settings.yawDeg, pitchDeg: settings.pitchDeg,
    minDistance: Math.min(settings.minDistance, settings.maxDistance), maxDistance: settings.maxDistance,
    zoomPerNotch: settings.zoomPerNotch, edgeMargin: settings.edgeMargin,
    panSpeedNear: settings.panSpeedNear, panSpeedFar: settings.panSpeedFar,
  };
  let distance = zoomDistance(settings.startDistance, 0, rts);
  const view = { yaw: settings.yawDeg * DEG, pitch: -settings.pitchDeg * DEG };
  return {
    pointerLock: false,
    touch: false,
    update(dt) {
      const actor = world.actor(focusActor);
      if (!actor) return;
      distance = zoomDistance(distance, input.wheel(), rts);
      const keys = keyPanIntent({
        forward: input.get("move-forward").held, back: input.get("move-back").held,
        left: input.get("move-left").held, right: input.get("move-right").held,
      });
      const pointer = input.pointerPosition();
      const intent = combinePanIntent(keys, edgePanIntent(pointer && { x: pointer[0], y: pointer[1] }, rts.edgeMargin));
      const step = rtsPanStep(intent, rts.yawDeg, panSpeedForDistance(rts, distance), dt);
      if (step.dx === 0 && step.dz === 0) return;
      const [x, y, z] = actor.transform.p;
      world.services.get(ActorMotionKey)?.setTransforms([{
        actor: focusActor, transform: { ...actor.transform, p: [x + step.dx, y, z + step.dz] },
      }], "forge.player");
    },
    place() {
      const actor = world.actor(focusActor);
      if (!actor) return;
      const [x, y, z] = actor.transform.p;
      const at = rtsCameraPosition({ x, y, z }, distance, rts);
      camera.set({ position: [at.x, at.y, at.z], quaternion: lookQuaternion(view), fov: env.fovOverride() ?? settings.fov });
    },
    view: () => view,
  };
};

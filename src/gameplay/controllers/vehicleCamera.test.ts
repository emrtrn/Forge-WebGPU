import { expect, test } from "vitest";
import type { ActorId } from "../../core/index.ts";
import type { RuntimeCameraPose } from "../../engine/camera/worldCamera.ts";
import { wrapAngle } from "../../engine/camera/orbitCamera.ts";
import { quatFromAxisAngle, rotate } from "../../engine/math/affine.ts";
import type { ControllerEnv, VehicleCameraSettings } from "./controllerTypes.ts";
import { nextVehicleCameraView, vehicleController, VEHICLE_CAMERA_VIEWS, type VehicleCameraView } from "./vehicleCamera.ts";

const settings: VehicleCameraSettings = {
  cameraDistance: 6, pivotHeight: 1, entryPitchDeg: -10, fov: 60, lookSensitivity: 0.01, pitchMinDeg: -60, pitchMaxDeg: 30,
  probeRadius: 0.1, followHeading: true, farCameraDistance: 14, cockpitEye: [0.4, 2, 0.5], cockpitFov: 75,
  bumperEye: [0, 1, 3], bumperFov: 80, interiorLookYawDeg: 100, interiorLookPitchDeg: 40,
};

function rig(turn: number) {
  const car = "car" as ActorId;
  const actor = { transform: { p: [10, 1, -4] as [number, number, number], r: quatFromAxisAngle([0, 1, 0], turn) } };
  let switchPressed = false, pointer: [number, number] = [0, 0];
  const bound: Record<string, string> = {};
  let pose: RuntimeCameraPose | null = null;
  const env = {
    world: { actor: () => actor, services: { get: () => undefined } },
    input: {
      get: (name: string) => ({ pressed: name === "switch-camera" && switchPressed }),
      pointerDelta: () => pointer,
      bind: (code: string, action: string) => { bound[code] = action; },
    },
    camera: { set: (next: RuntimeCameraPose | null) => { pose = next; } },
    fovOverride: () => null,
  } as unknown as ControllerEnv;
  const controller = vehicleController(env, car, settings, null);
  return {
    controller,
    bound,
    pose: () => pose!,
    frame(options: { switchCamera?: boolean; look?: [number, number] } = {}) {
      switchPressed = options.switchCamera ?? false;
      pointer = options.look ?? [0, 0];
      controller.update(1 / 60);
      controller.place();
    },
    actor,
  };
}

test("the camera views cycle in a fixed order and wrap around", () => {
  let view: VehicleCameraView = VEHICLE_CAMERA_VIEWS[0];
  const seen: VehicleCameraView[] = [view];
  for (let i = 0; i < VEHICLE_CAMERA_VIEWS.length; i += 1) seen.push(view = nextVehicleCameraView(view));
  expect(seen).toEqual(["chase", "farChase", "cockpit", "bumper", "chase"]);
});

test("C steps chase, far chase, cockpit and bumper; the cockpit rides on the car and looks along it", () => {
  const { frame, pose, actor, bound } = rig(Math.PI / 3);
  // Another controller (first person) may own C when this one starts; starting takes it.
  expect(bound).toEqual({ KeyC: "switch-camera" });
  frame();
  const chase = pose();
  frame({ switchCamera: true });
  const far = pose();
  const distance = (p: RuntimeCameraPose) => Math.hypot(p.position[0] - 10, p.position[1] - 2, p.position[2] + 4);
  expect(distance(far)).toBeCloseTo(14, 3);
  expect(distance(chase)).toBeCloseTo(6, 3);

  frame({ switchCamera: true });
  const cockpit = pose();
  const eye = rotate(actor.transform.r, [0.4, 2, 0.5]);
  expect(cockpit.position[0]).toBeCloseTo(10 + eye[0], 5);
  expect(cockpit.position[1]).toBeCloseTo(1 + eye[1], 5);
  expect(cockpit.position[2]).toBeCloseTo(-4 + eye[2], 5);
  expect(cockpit.fov).toBe(75);
  // A camera looks down its own -Z; that is the car's +Z.
  const look = rotate(cockpit.quaternion, [0, 0, -1]);
  const ahead = rotate(actor.transform.r, [0, 0, 1]);
  for (let i = 0; i < 3; i += 1) expect(look[i]).toBeCloseTo(ahead[i]!, 5);

  frame({ switchCamera: true });
  expect(pose().fov).toBe(80);
  frame({ switchCamera: true });
  expect(distance(pose())).toBeCloseTo(6, 3);
});

test("in the cockpit the mouse turns the head within its limit and leaving the view recentres it", () => {
  const { frame, pose, controller } = rig(0);
  frame({ switchCamera: true });
  frame({ switchCamera: true });
  frame({ look: [-50, 0] });
  // A negative mouse delta turns the head left, toward +X for a car facing +Z.
  expect(rotate(pose().quaternion, [0, 0, -1])[0]).toBeGreaterThan(0.3);
  frame({ look: [-100000, 0] });
  // The look angles are the world's: a car facing +Z is yaw π, and the head adds its turn.
  expect(controller.view().yaw).toBeCloseTo(wrapAngle(Math.PI + 100 * Math.PI / 180), 5);
  // The next view starts looking straight ahead again.
  frame({ switchCamera: true });
  expect(Math.cos(controller.view().yaw)).toBeCloseTo(-1, 5);
  expect(rotate(pose().quaternion, [0, 0, -1])[2]).toBeCloseTo(1, 5);
});

test("the chase camera stays square behind a turning car whatever each frame turned it by", () => {
  const { controller, pose, actor } = rig(0);
  // Physics turns the car between update and place, by more in a long frame.
  let turn = 0;
  for (const step of [0.016, 0.016, 0.033, 0.016, 0.05, 0]) {
    controller.update(step);
    turn += step;
    actor.transform.r = quatFromAxisAngle([0, 1, 0], turn);
    controller.place();
    const look = rotate(pose().quaternion, [0, 0, -1]);
    expect(wrapAngle(Math.atan2(look[0], look[2]) - turn)).toBeCloseTo(0, 6);
  }
});

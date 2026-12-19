// Shared shapes of the player controllers (plan S11). The controller feature
// reads the components and hands their values here; `gameplay` does not import
// feature schemas, so the settings are plain interfaces with the same fields.

import { createServiceKey, type ActorId, type SubsystemContext } from "../../core/index.ts";
import type { LookAngles } from "../../engine/camera/cameraControl.ts";
import type { CameraService } from "../../engine/camera/worldCamera.ts";
import type { InputService } from "../../engine/input/inputService.ts";

export interface ThirdPersonSettings {
  readonly cameraDistance: number;
  readonly pivotHeight: number;
  readonly fov: number;
  readonly lookSensitivity: number;
  readonly pitchMinDeg: number;
  readonly pitchMaxDeg: number;
  readonly startPitchDeg: number;
  readonly probeRadius: number;
  readonly faceMovement: boolean;
  readonly enterVehicles: boolean;
}

export interface FirstPersonSettings {
  readonly eyeHeight: number;
  readonly crouchedEyeHeight: number;
  readonly crouchTransitionSeconds: number;
  readonly fov: number;
  readonly lookSensitivity: number;
  readonly stickLookSpeed: number;
  readonly pitchLimitDeg: number;
  readonly enterVehicles: boolean;
}

export interface VehicleCameraSettings {
  readonly cameraDistance: number;
  readonly pivotHeight: number;
  readonly entryPitchDeg: number;
  readonly fov: number;
  readonly lookSensitivity: number;
  readonly pitchMinDeg: number;
  readonly pitchMaxDeg: number;
  readonly probeRadius: number;
  readonly followHeading: boolean;
  readonly farCameraDistance: number;
  /** Driver's eye and the front bumper camera, in the vehicle's own space. */
  readonly cockpitEye: readonly [number, number, number];
  readonly cockpitFov: number;
  readonly bumperEye: readonly [number, number, number];
  readonly bumperFov: number;
  /** How far the mouse turns the head in the attached views. */
  readonly interiorLookYawDeg: number;
  readonly interiorLookPitchDeg: number;
}

export interface TopDownCameraSettings {
  readonly yawDeg: number;
  readonly pitchDeg: number;
  readonly fov: number;
  readonly startDistance: number;
  readonly minDistance: number;
  readonly maxDistance: number;
  readonly zoomPerNotch: number;
  readonly edgeMargin: number;
  readonly panSpeedNear: number;
  readonly panSpeedFar: number;
}

/** The controller component found on an actor, with its values. */
export type ControllerComponent =
  | { readonly kind: "thirdPerson"; readonly settings: ThirdPersonSettings }
  | { readonly kind: "firstPerson"; readonly settings: FirstPersonSettings }
  | { readonly kind: "vehicle"; readonly settings: VehicleCameraSettings }
  | { readonly kind: "topDown"; readonly settings: TopDownCameraSettings };

/** What a running controller gets from the subsystem. */
export interface ControllerEnv {
  readonly world: SubsystemContext;
  readonly input: InputService;
  readonly camera: CameraService;
  /** A field of view the game set through `PlayerViewKey`; null uses the controller's. */
  fovOverride(): number | null;
}

/** One controller running on the possessed actor. */
export interface ActiveController {
  /** The pointer is captured while this controller runs. */
  readonly pointerLock: boolean;
  /** The on-screen touch controls show while this controller runs. */
  readonly touch: boolean;
  /** Input and movement, before physics. */
  update(dt: number): void;
  /** The camera, after physics. */
  place(): void;
  view(): LookAngles;
}

export type ControllerFactory<S> = (env: ControllerEnv, actor: ActorId, settings: S, previous: LookAngles | null) => ActiveController;

/** The running controller's view, for game code (aim, hitscan, a zoomed field of view). */
export interface PlayerView {
  /** The possessed actor's look angles; null when no controller runs. Yaw 0 looks toward -Z. */
  look(): LookAngles | null;
  /** Overrides the controller's field of view until set back to null. */
  setFov(fov: number | null): void;
}

export const PlayerViewKey = createServiceKey<PlayerView>("forge.playerView");

export const DEG = Math.PI / 180;

// Runs the controller on the possessed actor (plan S11). Possession is the
// hand-off: entering a vehicle possesses the car, so its controller takes over
// with the pawn's view, and getting out gives the pawn back. An actor without a
// controller component runs nothing here, so a game's own control code keeps
// the camera. The active controller is chosen once per frame, before input, so
// the key that switched it is not seen again by the next one.

import type { ActorId, SubsystemContext, WorldActor } from "../../core/index.ts";
import type { LookAngles } from "../../engine/camera/cameraControl.ts";
import { CameraServiceKey } from "../../engine/camera/worldCamera.ts";
import { InputServiceKey } from "../../engine/input/inputService.ts";
import { PlayerServiceKey } from "../player/playerSpawn.ts";
import type { ActiveController, ControllerComponent, ControllerEnv, PlayerView } from "./controllerTypes.ts";
import { firstPersonController } from "./firstPerson.ts";
import { thirdPersonController } from "./thirdPerson.ts";
import { topDownCamera } from "./topDownCamera.ts";
import { vehicleController } from "./vehicleCamera.ts";

function start(env: ControllerEnv, actor: ActorId, found: ControllerComponent, previous: LookAngles | null): ActiveController {
  switch (found.kind) {
    case "thirdPerson": return thirdPersonController(env, actor, found.settings, previous);
    case "firstPerson": return firstPersonController(env, actor, found.settings, previous);
    case "vehicle": return vehicleController(env, actor, found.settings, previous);
    case "topDown": return topDownCamera(env, actor, found.settings, previous);
  }
}

export interface ControllerRunner {
  readonly view: PlayerView;
  /** Before physics: follow possession, then input and movement. */
  update(dt: number): void;
  /** After physics: the camera. */
  place(): void;
  /** The actor's controller values changed (Details, a script): restart it on the next frame. */
  changed(actor: ActorId): void;
  stop(): void;
}

export function createControllerRunner(world: SubsystemContext, find: (actor: WorldActor) => ControllerComponent | undefined): ControllerRunner {
  let fov: number | null = null;
  let active: { actor: ActorId; found: ControllerComponent; controller: ActiveController } | null = null;
  let stale = false;
  let pointerLock = false;
  let touch = false;
  let cameraOwned = false;
  const capture = (lock: boolean, touchOn: boolean) => {
    const input = world.services.get(InputServiceKey);
    if (lock !== pointerLock) input?.setPointerLock(lock);
    if (touchOn !== touch) input?.setTouchEnabled(touchOn);
    pointerLock = lock;
    touch = touchOn;
  };
  const follow = () => {
    const pawn = world.services.get(PlayerServiceKey)?.possessed();
    const found = pawn ? find(pawn) : undefined;
    if (!stale && active && pawn?.id === active.actor && found?.kind === active.found.kind) return;
    stale = false;
    const previous = active?.controller.view() ?? null;
    active = null;
    const input = world.services.get(InputServiceKey);
    const camera = world.services.get(CameraServiceKey);
    if (!pawn || !found || !input || !camera) {
      capture(false, false);
      if (cameraOwned) camera?.set(null);
      cameraOwned = false;
      return;
    }
    const env: ControllerEnv = { world, input, camera, fovOverride: () => fov };
    active = { actor: pawn.id, found, controller: start(env, pawn.id, found, previous) };
    capture(active.controller.pointerLock, active.controller.touch);
  };
  return {
    view: {
      look: () => active?.controller.view() ?? null,
      setFov(next) { fov = next !== null && Number.isFinite(next) && next > 0 && next < 180 ? next : null; },
    },
    update(dt) {
      follow();
      active?.controller.update(dt);
    },
    place() {
      if (!active) return;
      active.controller.place();
      cameraOwned = true;
    },
    changed(actor) { if (active?.actor === actor) stale = true; },
    stop() {
      active = null;
      capture(false, false);
      if (cameraOwned) world.services.get(CameraServiceKey)?.set(null);
      cameraOwned = false;
      fov = null;
    },
  };
}

import { createServiceKey, type ActorId, type Transform, type Vec2, type Vec3, type Vec4 } from "../../core/index.ts";

export interface RuntimeCameraPose {
  readonly position: Readonly<Vec3>;
  readonly quaternion: Readonly<Vec4>;
  /** Vertical field of view (degrees). */
  readonly fov: number;
}

/** A ray into the world, as `PhysicsService.castRay` takes it. */
export interface ScreenRay {
  readonly origin: Vec3;
  /** Unit length. */
  readonly direction: Vec3;
}

export interface CameraService {
  set(pose: RuntimeCameraPose | null): void;
  /** Possesses an authored camera, optionally offset by its spring arm. */
  follow(actor: ActorId, camera: string, springArm?: string): boolean;
  current(): RuntimeCameraPose | null;
  /**
   * The ray through a point of the game view, 0..1 from its top-left as
   * `InputService.pointerPosition` gives it. Null without a camera or a view.
   */
  screenRay(point: Readonly<Vec2>): ScreenRay | null;
  /** Where a world point is in the game view; outside 0..1 when out of sight, null behind the camera. */
  screenPoint(position: Readonly<Vec3>): Vec2 | null;
  /** Selects a camera-space model with optional runtime placement and visibility. */
  setViewModel(actor: ActorId, component: string, options?: ViewModelOptions): boolean;
  setViewModel(actor: null): boolean;
  currentViewModel(): RuntimeViewModel | null;
}

export interface ViewModelOptions {
  /** Replaces the component-local placement in camera space for this selection. */
  readonly local?: Transform;
  /** Hides the selected model without releasing it. Defaults to true. */
  readonly visible?: boolean;
}

export interface RuntimeViewModel {
  readonly model: string;
  readonly fov: number;
  readonly local: Transform;
  readonly visible?: boolean;
}

/** The game view the camera draws to, from the host; none in a headless boot. */
export interface GameView {
  /** Width over height. */
  aspect(): number;
}

export const GameViewKey = createServiceKey<GameView>("forge.gameView");
export const CameraServiceKey = createServiceKey<CameraService>("forge.camera");

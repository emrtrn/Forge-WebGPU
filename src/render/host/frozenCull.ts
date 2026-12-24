// Frozen culling (debug; Unreal's FreezeRendering): the frame is drawn with
// one camera and culled with a snapshot of another, so flying away from the
// snapshot shows what was left out. The host hands the snapshot to its own
// culls (GPU-driven batches, zones, LODs) and to the bindings
// (`RenderFrame.cullCamera`); this drawing pipeline does it for three's
// per-object frustum test. Shadow, reflection and cover cameras keep theirs.

import { Matrix4, StandardDrawingPipeline, type Camera } from "three/webgpu";

type DepthCamera = Camera & { _reversedDepth: boolean };

/** `camera` as it is now: pose, lens, clip space and depth direction. */
export function snapshotCamera(camera: Camera): Camera {
  camera.updateMatrixWorld();
  const frozen = new (camera.constructor as new () => Camera)().copy(camera, false);
  // three's copy leaves the depth direction out; the renderer sets it only on cameras it draws with.
  (frozen as DepthCamera)._reversedDepth = (camera as DepthCamera)._reversedDepth;
  frozen.updateMatrixWorld();
  return frozen;
}

/** Culls what `drawn()` draws by `frozen`'s frustum; depth sorting stays the drawn camera's. */
export class FrozenCullPipeline extends StandardDrawingPipeline {
  private readonly drawn: () => Camera;
  private readonly frozen: Camera;
  private readonly frozenViewProjection = new Matrix4();

  constructor(drawn: () => Camera, frozen: Camera) {
    super();
    this.drawn = drawn;
    this.frozen = frozen;
  }

  override begin(...args: Parameters<StandardDrawingPipeline["begin"]>): void {
    super.begin(...args);
    if (args[0] !== this.drawn()) return;
    const { frozen } = this;
    this.frozenViewProjection.multiplyMatrices(frozen.projectionMatrix, frozen.matrixWorldInverse);
    this._frustum.setFromProjectionMatrix(this.frozenViewProjection, frozen.coordinateSystem, frozen.reversedDepth);
  }
}

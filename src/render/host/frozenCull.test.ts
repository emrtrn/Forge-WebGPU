import { expect, test } from "vitest";
import { BoxGeometry, Mesh, PerspectiveCamera, type Camera } from "three/webgpu";
import { FrozenCullPipeline, snapshotCamera } from "./frozenCull.ts";

test("frozen culling keeps the snapshot's frustum for the drawn camera only", () => {
  const camera = new PerspectiveCamera(60, 1, 0.1, 100);
  const ahead = new Mesh(new BoxGeometry()), behind = new Mesh(new BoxGeometry());
  ahead.position.z = -10;
  behind.position.z = 10;
  for (const mesh of [ahead, behind]) mesh.updateMatrixWorld();
  const frozen = snapshotCamera(camera);
  // The view turns round; what it now looks at was culled when it froze.
  camera.rotation.y = Math.PI;
  camera.updateMatrixWorld();
  const pipeline = new FrozenCullPipeline(() => camera, frozen);
  const culled = (by: Camera): boolean[] => {
    pipeline.begin(by, { frustumArray: null } as unknown as Parameters<FrozenCullPipeline["begin"]>[1]);
    return [ahead, behind].map((mesh) => pipeline.isCulled(mesh, by));
  };
  expect(culled(camera)).toEqual([false, true]);
  // Another camera (a shadow's, a reflection's) culls with its own frustum.
  expect(culled(camera.clone())).toEqual([true, false]);
});

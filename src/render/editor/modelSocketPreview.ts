import { AxesHelper, type Object3D, type Scene } from "three/webgpu";
import { createSocketPose, modelBones, modelSocketsOf } from "../resources/skeletalSockets.ts";

export function createModelSocketPreview(scene: Scene) {
  const axes = new AxesHelper(0.18);
  axes.matrixAutoUpdate = false;
  axes.frustumCulled = false;
  axes.renderOrder = 1000;
  for (const material of Array.isArray(axes.material) ? axes.material : [axes.material]) {
    material.depthTest = material.depthWrite = false;
  }
  axes.visible = false;
  scene.add(axes);

  let root: Object3D | null = null, index: number | null = null, settings: unknown;
  let pose: ReturnType<typeof createSocketPose> | null = null;
  const refresh = () => {
    const socket = index === null ? undefined : modelSocketsOf(settings)[index];
    const bone = root && socket ? modelBones(root).get(socket.bone) : null;
    pose = root && bone && socket ? createSocketPose(root, bone, socket) : null;
    axes.visible = pose !== null;
  };
  return {
    attach(next: Object3D, nextSettings: unknown) { root = next; settings = nextSettings; refresh(); },
    select(next: number | null) { if (index !== next) { index = next; refresh(); } },
    detach() { root = null; refresh(); },
    frame() {
      if (!pose) return;
      pose(axes.matrix);
      axes.matrixWorldNeedsUpdate = true;
    },
    dispose() { axes.removeFromParent(); axes.dispose(); },
  };
}

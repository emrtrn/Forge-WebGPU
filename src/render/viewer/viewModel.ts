import { AmbientLight, DirectionalLight, Group, PerspectiveCamera, Scene, SkinnedMesh } from "three/webgpu";
import { clone } from "three/addons/utils/SkeletonUtils.js";
import type { RuntimeViewModel } from "../../engine/camera/worldCamera.ts";
import { createCanvasLayer } from "../host/canvasLayer.ts";
import type { RenderOverlay } from "../host/renderHost.ts";
import { assignSlotMaterials, slotMaterialIds } from "../resources/modelSlots.ts";
import type { WorldResources } from "../resources/worldResources.ts";

export function createViewModelLayer(resources: WorldResources): RenderOverlay & {
  update(view: RuntimeViewModel | null): void;
  dispose(): void;
} {
  const scene = new Scene();
  const holder = new Group();
  const key = new DirectionalLight(0xffffff, 2);
  key.position.set(-1, 2, 2);
  scene.add(holder, key, new AmbientLight(0xffffff, 1));
  const camera = new PerspectiveCamera(60, 1, 0.01, 100);
  const layer = createCanvasLayer();
  let selection: { readonly model: string } | null = null;

  function clear() {
    holder.traverse((object) => {
      if (object instanceof SkinnedMesh) object.skeleton.dispose();
    });
    holder.clear();
    selection = null;
    resources.releaseAll();
  }

  return {
    update(view) {
      if ((view?.model ?? null) !== (selection?.model ?? null)) {
        clear();
        if (view) {
          const pending = { model: view.model };
          selection = pending;
          void (async () => {
            const model = await resources.model(pending.model);
            if (selection !== pending) return;
            const materials = await Promise.all(slotMaterialIds(model, []).map((guid, index) =>
              guid === null ? model.slots[index]! : resources.material(guid).catch(() => model.slots[index]!)));
            if (selection !== pending) return;
            const placement = clone(model.scene);
            assignSlotMaterials(placement, model.slots, materials);
            holder.add(placement);
          })().catch(() => {
            // The resource cache reports a failed load. The world is still drawable.
          });
        }
      }
      if (!view) return;
      holder.visible = view.visible !== false;
      holder.position.fromArray(view.local.p);
      holder.quaternion.fromArray(view.local.r);
      holder.scale.fromArray(view.local.s);
      camera.fov = view.fov;
    },
    render({ renderer }) {
      if (!holder.visible || holder.children.length === 0) return;
      layer.render(renderer, scene, camera, (width, height) => {
        camera.aspect = width / height;
        camera.updateProjectionMatrix();
      });
    },
    dispose() {
      clear();
      layer.dispose();
    },
  };
}

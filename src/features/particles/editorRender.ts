import { Box3, Color, PerspectiveCamera, Quaternion, Scene, Vector3 } from "three/webgpu";
import { normalizeJsonAsset } from "../../core/index.ts";
import { createAssetPreviewControls } from "../../render/editor/assetPreviewControls.ts";
import type { AssetPreviewContext, AssetPreviewRegistration } from "../../render/editor/assetPreview.ts";
import { resourceKey } from "../../render/resources/resourceCache.ts";
import { createParticleEmitterView } from "./render.ts";
import { ParticleEffect, type ParticleEffectData } from "./schema.ts";

function createPreview(ctx: AssetPreviewContext) {
  const scene = new Scene(), camera = new PerspectiveCamera(40, 1, 0.01, 1000);
  const origin = new Vector3(), facing = new Quaternion();
  scene.background = new Color(0x191b1f);
  const controls = createAssetPreviewControls(ctx.container, camera, { uvw: () => null, edit: () => {} });
  const resources = ctx.host.resources(`particle-preview:${ctx.guid}`);
  let view: ReturnType<typeof createParticleEmitterView> | null = null;
  let data: ParticleEffectData | null = null, currentTexture: string | null = null;
  let generation = 0, disposed = false, lastFrame = performance.now();
  let framed = false;

  const focus = () => {
    if (!data) return;
    const { lifetime, spread, gravity, size, endSize, velocity } = data;
    const end = new Vector3(...velocity).multiplyScalar(lifetime);
    const bounds = new Box3().setFromPoints([origin, end, end.clone().add(new Vector3(0, -0.5 * gravity * lifetime ** 2, 0))]);
    bounds.expandByScalar(Math.max(size, endSize) + 0.5 * spread * lifetime);
    controls.frameBounds(bounds, true);
  };

  const restore = ctx.host.preview(ctx.container, (renderer, width, height) => {
    const now = performance.now();
    const dt = Math.min(0.05, (now - lastFrame) / 1000);
    lastFrame = now;
    camera.aspect = width / Math.max(height, 1);
    camera.updateProjectionMatrix();
    if (!framed && view) { focus(); framed = true; }
    camera.getWorldQuaternion(facing);
    view?.advance(dt, origin, facing, 1);
    renderer.render(scene, camera);
    if (view) ctx.container.dataset.previewReady = "1";
  });
  return {
    async update(document: Readonly<Record<string, unknown>>) {
      const ticket = ++generation;
      ctx.container.dataset.previewReady = "0";
      const next = normalizeJsonAsset(ParticleEffect, document, { strict: true }).value;
      if (!next) { ctx.status("The particle effect draft cannot be previewed."); return; }
      view?.dispose(); view = null;
      const texture = next.texture;
      const image = texture ? await resources.texture(texture, "srgb").catch(() => null) : null;
      if (disposed) return;
      if (ticket !== generation) {
        if (texture) resources.release(resourceKey.texture(texture, "srgb"));
        return;
      }
      if (currentTexture) resources.release(resourceKey.texture(currentTexture, "srgb"));
      currentTexture = texture;
      data = next;
      view = createParticleEmitterView(next, image);
      scene.add(view.mesh);
      if (texture && !image) ctx.status("Particle texture could not load.");
    },
    focus,
    info: () => ({ slots: [], meshes: [] }),
    setTool: controls.setTool,
    dispose() {
      disposed = true;
      view?.dispose();
      resources.releaseAll();
      controls.dispose();
      restore();
      scene.clear();
    },
  };
}

export const assetPreviews: readonly AssetPreviewRegistration[] = [{ key: ParticleEffect.name, create: createPreview }];

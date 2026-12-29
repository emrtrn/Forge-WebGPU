// A camera view's pipelines compiled off the frame (P0 LOD stutter follow-up: lake plants). A planar
// reflection draws the scene with three's reflector into a half-float target of its own, without the
// frame's MRT (ReflectorNode.updateBefore), so its pipelines are not the main pass's: three keys a
// pipeline by its program and the target's formats and samples, not by the camera. Each GPU-driven
// batch draws a reflection through its own camera-view meshes (gpuDrivenBatch.ts), and their first
// reflected frame compiled every pipeline synchronously; so did the rest of the scene on a
// reflection's first capture (sky, terrain, lake bed, clouds: ~1.4 s, measure lakeHitch). Here they
// compile in the host's warmup queue against a stand-in of the reflection's target, lit by the
// world's scene (its lights, environment and fog), in the state the reflector sets.

import type { Camera, MRTNode, Object3D, RenderTarget, Scene, WebGPURenderer } from "three/webgpu";

/** One item of the host's warmup queue (renderHost.ts). */
export interface WarmupWork {
  /** Compiled detached from the scene (staged) and left detached; null: the scene itself, where it is. */
  readonly objects: readonly Object3D[] | null;
  /** Lights, environment and fog (and with `objects: null`, what compiles). */
  readonly scene: Scene;
  /** Another camera's pass instead of the main one: its camera, its target or a stand-in of it, the layers it sees (default all) and its MRT. */
  readonly view?: { readonly camera: Camera; readonly target: RenderTarget; readonly layers?: number; readonly mrt?: MRTNode };
  /**
   * Around the compile call, which projects its objects at once (layers, visibility): what the pass would
   * hide (a reflection's water surfaces) is hidden in `before` and shown in `after`. Materials are read
   * later, item by item (three r187 queues them): never switch one here, compile a material of its own.
   */
  readonly around?: { before(): void; after(): void };
}

/**
 * Compiles `group` as `camera` draws it into `target`, lit by `scene`. The camera sees `layers`
 * (default every layer: staged camera-view meshes live on their view's layer) while compileAsync
 * takes its objects.
 */
export function compileCameraView(renderer: WebGPURenderer, group: Object3D, scene: Scene, camera: Camera, target: RenderTarget, layers?: number, mrt: MRTNode | null = null): Promise<void> {
  const previousTarget = renderer.getRenderTarget(), previousMrt = renderer.getMRT();
  const mask = camera.layers.mask;
  let compiled: Promise<void>;
  try {
    // The reflector's state: its target, no MRT.
    renderer.setRenderTarget(target);
    renderer.setMRT(mrt);
    if (layers === undefined) camera.layers.enableAll();
    else camera.layers.mask = layers;
    // compileAsync takes the objects, materials and state before its first await.
    compiled = renderer.compileAsync(group, camera, scene).then(() => {});
  } finally {
    camera.layers.mask = mask;
    renderer.setRenderTarget(previousTarget);
    renderer.setMRT(previousMrt);
  }
  // compileAsync leaves its captured target behind when it ends (renderPipeline.ts `compile`).
  return compiled.finally(() => { renderer.setRenderTarget(previousTarget); renderer.setMRT(previousMrt); });
}

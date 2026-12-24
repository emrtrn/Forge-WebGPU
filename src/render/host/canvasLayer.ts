// Draws a scene over the presented frame, through a multisampled target of its
// own. Never straight to the canvas: three writes a frame's last fullscreen
// pass without the canvas's MSAA buffer, so a multisampled draw after it
// resolves that stale buffer over the whole image.

import {
  Color, ColorManagement, HalfFloatType, NodeMaterial, NoToneMapping, QuadMesh, RenderTarget, Vector2,
  type Camera, type Node, type Scene, type WebGPURenderer,
} from "three/webgpu";
import { Fn, max, screenUV, sRGBTransferOETF, texture, vec4 } from "three/tsl";

export interface CanvasLayer {
  /** Draws `scene` over the canvas; `prepare` hears the drawing size first (a camera's aspect). */
  render(renderer: WebGPURenderer, scene: Scene, camera: Camera, prepare?: (width: number, height: number) => void): void;
  dispose(): void;
}

export function createCanvasLayer(): CanvasLayer {
  const size = new Vector2();
  const clearColor = new Color();
  const target = new RenderTarget(1, 1, { type: HalfFloatType, samples: 4 });
  const material = new NodeMaterial();
  material.transparent = true;
  material.depthTest = false;
  material.depthWrite = false;
  const layer = texture(target.texture);
  material.fragmentNode = Fn(() => {
    const sampled = layer.sample(screenUV) as unknown as Node<"vec4">;
    const alpha = sampled.a as Node<"float">;
    // Drawing over transparent black stores premultiplied RGB.
    const rgb = sampled.rgb.div(max(alpha, 1e-4)) as Node<"vec3">;
    return vec4(sRGBTransferOETF(rgb) as Node<"vec3">, alpha);
  })();
  const composite = new QuadMesh(material);

  return {
    render(renderer, scene, camera, prepare) {
      renderer.getDrawingBufferSize(size);
      if (size.x === 0 || size.y === 0) return;
      prepare?.(size.x, size.y);
      target.setSize(size.x, size.y);
      const previousTarget = renderer.getRenderTarget();
      const { autoClear, toneMapping, outputColorSpace } = renderer;
      const clearAlpha = renderer.getClearAlpha();
      renderer.getClearColor(clearColor);
      try {
        renderer.autoClear = false;
        renderer.setRenderTarget(target);
        renderer.setClearColor(0x000000, 0);
        renderer.clear();
        renderer.render(scene, camera);
        renderer.setRenderTarget(null);
        renderer.toneMapping = NoToneMapping;
        renderer.outputColorSpace = ColorManagement.workingColorSpace;
        composite.render(renderer);
      } finally {
        renderer.autoClear = autoClear;
        renderer.toneMapping = toneMapping;
        renderer.outputColorSpace = outputColorSpace;
        renderer.setClearColor(clearColor, clearAlpha);
        renderer.setRenderTarget(previousTarget);
      }
    },
    dispose() {
      material.dispose();
      target.dispose();
    },
  };
}

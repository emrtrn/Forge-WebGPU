// Occlusion queries beside materials that read the frame behind them. three r187 keeps an object's query open
// until the next object is drawn, but a framebuffer copy for that next object (`viewportTexture`: water's
// refraction) ends the render pass first: WebGPU then rejects the whole command buffer and the frame is lost.
//
// Ends the open query before the copy. The next object begins its own as usual. Only an object drawn once a pass
// may ask: three counts one query for each (not a double-sided transparent one, drawn twice). It relies on the backend's
// `getOcclusionData` and `currentPass`: check both when three is upgraded. WebGL2 has no passes to end.

import type { WebGPURenderer } from "three/webgpu";

interface OcclusionBackend {
  readonly isWebGPUBackend?: boolean;
  get(context: object): { currentPass?: { endOcclusionQuery?(): void } | null };
  getOcclusionData(context: object): { lastOcclusionObject?: { occlusionTest?: boolean } | null; occlusionQueryIndex: number };
  copyFramebufferToTexture(texture: unknown, context: object, rectangle: unknown): void;
}

/** Call once, when the renderer is made. */
export function endQueriesBeforeCopies(renderer: WebGPURenderer): void {
  const backend = renderer.backend as unknown as OcclusionBackend;
  if (!backend.isWebGPUBackend) return;
  const { copyFramebufferToTexture } = backend;
  backend.copyFramebufferToTexture = (texture, context, rectangle) => {
    const pass = backend.get(context).currentPass;
    if (pass) {
      const queries = backend.getOcclusionData(context);
      if (queries.lastOcclusionObject?.occlusionTest === true) {
        pass.endOcclusionQuery?.();
        queries.occlusionQueryIndex += 1;
        queries.lastOcclusionObject = null;
      }
    }
    copyFramebufferToTexture.call(backend, texture, context, rectangle);
  };
}

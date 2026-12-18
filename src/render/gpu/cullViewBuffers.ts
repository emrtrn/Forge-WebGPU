import { StorageBufferAttribute } from "three/webgpu";
import { storage } from "three/tsl";
import type { GpuCullView } from "./gpuDrivenBatch.ts";

// A view's layer is stable even when another camera or a cover disappears.
// Share the six planes and (origin, inverse LOD scale) across all compute
// dispatches on that layer. Each material still owns its shading uniforms.
const VECTORS = 7;

export class CullViewBuffers {
  private readonly layers = new Map<number, StorageBufferAttribute>();

  private buffer(layer: number): StorageBufferAttribute {
    let buffer = this.layers.get(layer);
    if (!buffer) {
      buffer = new StorageBufferAttribute(new Float32Array(VECTORS * 4), 4);
      this.layers.set(layer, buffer);
    }
    return buffer;
  }

  read(layer: number) {
    const data = storage(this.buffer(layer), "vec4", VECTORS).toReadOnly();
    const eye = data.element(6);
    return { planes: data, origin: eye.xyz, lodDistance: eye.w };
  }

  update(views: readonly GpuCullView[]): void {
    for (const view of views) {
      const buffer = this.buffer(view.layer);
      const values = buffer.array;
      for (let i = 0; i < 24; i += 1) values[i] = view.planes[i]!;
      values.set(view.origin, 24);
      values[27] = 1 / (view.lodScale ?? 1);
      buffer.needsUpdate = true;
    }
  }

  dispose(): void {
    for (const buffer of this.layers.values()) buffer.dispose();
    this.layers.clear();
  }
}

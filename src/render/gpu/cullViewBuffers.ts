import { StorageBufferAttribute, Vector3, type UniformNode } from "three/webgpu";
import { renderGroup, storage, uniform } from "three/tsl";
import type { GpuCullView } from "./gpuDrivenBatch.ts";

// A view's layer is stable even when another camera or a cover disappears.
// Share the six planes and (origin, inverse LOD scale) across all compute
// dispatches on that layer. Each material still owns its shading uniforms.
const VECTORS = 7;

export class CullViewBuffers {
  private readonly layers = new Map<number, { buffer: StorageBufferAttribute; renderOrigin: UniformNode<"vec3"> }>();

  private layer(layer: number) {
    let inputs = this.layers.get(layer);
    if (!inputs) {
      inputs = {
        buffer: new StorageBufferAttribute(new Float32Array(VECTORS * 4), 4),
        // The fade origin is identical for every draw of this view. Keep it
        // in three's shared render uniforms instead of every object's buffer.
        renderOrigin: uniform(new Vector3()).setGroup(renderGroup),
      };
      this.layers.set(layer, inputs);
    }
    return inputs;
  }

  read(layer: number) {
    const { buffer, renderOrigin } = this.layer(layer);
    const data = storage(buffer, "vec4", VECTORS).toReadOnly();
    const eye = data.element(6);
    return { planes: data, origin: eye.xyz, lodDistance: eye.w, renderOrigin };
  }

  update(views: readonly GpuCullView[]): void {
    for (const view of views) {
      const { buffer, renderOrigin } = this.layer(view.layer);
      const values = buffer.array;
      for (let i = 0; i < 24; i += 1) values[i] = view.planes[i]!;
      values.set(view.origin, 24);
      values[27] = 1 / (view.lodScale ?? 1);
      buffer.needsUpdate = true;
      renderOrigin.value.set(...view.origin);
    }
  }

  dispose(): void {
    for (const { buffer } of this.layers.values()) buffer.dispose();
    this.layers.clear();
  }
}

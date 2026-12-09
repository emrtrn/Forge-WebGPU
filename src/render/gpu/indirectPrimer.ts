// The first indirect draw of a session, made while the host opens (P0 LOD stutter). Dawn validates
// indirect draw arguments with a compute pass of its own, whose shader it compiles (Tint, then DXC
// on D3D12) on the GPU process's main thread the first time a command buffer holds an indirect
// draw: measured 32 ms in the frame where the first GPU-driven batch (a generated tree) came into
// view, with nothing created by the page (measure:lod-hitch, Chrome trace: ShaderModuleD3D12::Compile
// inside the frame's command flush). A few indexed indirect draws into a 1×1 target pay that once
// behind the loading screen, for both index formats and the grouped path's non-zero firstInstance.

import {
  BufferGeometry,
  Float32BufferAttribute,
  IndirectStorageBufferAttribute,
  Mesh,
  MeshBasicNodeMaterial,
  OrthographicCamera,
  RenderTarget,
  Scene,
  Uint16BufferAttribute,
  Uint32BufferAttribute,
  type WebGPURenderer,
} from "three/webgpu";
import { float, instanceIndex, positionLocal, vec3 } from "three/tsl";
import { ARGS } from "./gpuDrivenBatch.ts";

export async function primeIndirectDraws(renderer: WebGPURenderer): Promise<void> {
  const scene = new Scene();
  const camera = new OrthographicCamera(-1, 1, 1, -1, 0, 2);
  const target = new RenderTarget(1, 1);
  const material = new MeshBasicNodeMaterial();
  // Exercise the built-in that the grouped vertex shader reads.
  material.positionNode = positionLocal.add(vec3(float(instanceIndex).mul(0.01), 0, 0));
  const firstInstance = renderer.hasFeature("indirect-first-instance");
  const stride = ARGS * Uint32Array.BYTES_PER_ELEMENT;
  const geometries = [new Uint16BufferAttribute([0, 1, 2], 1), new Uint32BufferAttribute([0, 1, 2], 1)].map((index) => {
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new Float32BufferAttribute([0, 0, -1, 1, 0, -1, 0, 1, -1], 3));
    geometry.setIndex(index);
    const args = new Uint32Array([
      0, 0, 0, 0, 0,
      3, firstInstance ? 1 : 0, 0, 0, firstInstance ? 1 : 0,
      0, 0, 0, 0, 0,
    ]);
    geometry.setIndirect(new IndirectStorageBufferAttribute(args, 1), [0, stride, 2 * stride]);
    const mesh = new Mesh(geometry, material);
    mesh.frustumCulled = false;
    scene.add(mesh);
    return geometry;
  });
  const previousTarget = renderer.getRenderTarget(), previousMrt = renderer.getMRT();
  try {
    renderer.setRenderTarget(target);
    renderer.setMRT(null);
    // Its own pipelines compile off the frame; the draw then only meets Dawn's validation shader.
    await renderer.compileAsync(scene, camera);
    renderer.setRenderTarget(target);
    renderer.setMRT(null);
    renderer.render(scene, camera);
  } finally {
    renderer.setRenderTarget(previousTarget);
    renderer.setMRT(previousMrt);
    for (const geometry of geometries) {
      geometry.getIndirect()?.dispose();
      geometry.dispose();
    }
    material.dispose();
    target.dispose();
  }
}

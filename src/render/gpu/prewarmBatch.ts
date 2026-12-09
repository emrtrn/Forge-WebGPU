// A GPU-driven batch's pipelines compiled before it draws (plan 5c; the World Builder hitch report
// 2026-12-01). A batch created while the camera moves (a foliage type whose first cell arrived, a far
// billboard type) drew at once, and its first frame compiled its pipelines synchronously: frames of
// 300-700 ms with almost no script time. The batch's main and shadow views are built here, its meshes
// handed to the host's warmup queue (compileAsync against the world's scene and pass), and put back
// where they were drawn once compiled; until then they draw nothing. Every LOD compiles here, not
// only the ones the camera reaches now (P0 LOD stutter: each first LOD transition compiled on screen). The static path does the same
// (triangles/triangleDrawing.ts).

import type { Object3D } from "three/webgpu";
import { MAIN_VIEW_LAYER, shadowViewLayer, type GpuDrivenBatch } from "./gpuDrivenBatch.ts";

/** Shadow views built ahead: the sun's cascades. */
export const PREWARM_SHADOW_VIEWS = 3;

export async function prewarmGpuBatch(
  batch: GpuDrivenBatch,
  castShadow: boolean,
  prepare: (objects: readonly Object3D[]) => Promise<void>,
): Promise<void> {
  if (batch.prewarm) return batch.prewarm(castShadow, prepare);
  const planes = new Float32Array(24);
  for (let i = 3; i < 24; i += 4) planes[i] = 1;
  batch.prepare(Array.from({ length: castShadow ? 1 + PREWARM_SHADOW_VIEWS : 1 }, (_, index) => ({
    planes, origin: [0, 0, 0] as const,
    ...(index === 0 ? { role: "main" as const, layer: MAIN_VIEW_LAYER } : { role: "shadow" as const, layer: shadowViewLayer(index) }),
  })));
  // Keep where each mesh draws (its batch root or bundle) and take it out until it is compiled: the
  // batch is culled from the next frame on, and the host's queue is serial, so a mesh left in place
  // would draw (and compile on screen) before its turn. The host compiles every mesh, whatever LOD
  // this frame's cull leaves visible (renderHost.ts).
  const parents = new Map(batch.allMeshes.map((mesh) => [mesh, mesh.parent]));
  for (const mesh of parents.keys()) mesh.removeFromParent();
  try {
    // Its cull pipelines compile beside the draw pipelines; the batch dispatches once they are ready.
    // A failed compute warmup leaves the batch to compile them on its first dispatch, as before.
    const compute = batch.compileCompute?.().catch((error: unknown) => console.warn(`forge render: cull warmup failed (${batch.name})`, error));
    await prepare([...parents.keys()]);
    await compute;
  } finally {
    // A mesh the batch replaced meanwhile (its buffers grew) stays out.
    const current = new Set(batch.allMeshes);
    for (const [mesh, parent] of parents) if (current.has(mesh) && !mesh.parent) parent?.add(mesh);
  }
}

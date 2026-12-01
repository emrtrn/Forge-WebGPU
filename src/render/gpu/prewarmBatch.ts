// A GPU-driven batch's pipelines compiled before it draws (plan 5c; the World Builder hitch report
// 2026-12-01). A batch created while the camera moves (a foliage type whose first cell arrived, a far
// billboard type) drew at once, and its first frame compiled its pipelines synchronously: frames of
// 300-700 ms with almost no script time. The batch's main and shadow views are built here, its meshes
// handed to the host's warmup queue (compileAsync against the world's scene and pass), and put back
// where they were drawn once compiled; until then they draw nothing. The static path does the same
// (triangles/triangleDrawing.ts).

import type { Object3D } from "three/webgpu";
import { MAIN_VIEW_LAYER, shadowViewLayer, type GpuDrivenBatch } from "./gpuDrivenBatch.ts";

/** Shadow views built ahead: the sun's cascades. */
const SHADOW_VIEWS = 3;

export async function prewarmGpuBatch(
  batch: GpuDrivenBatch,
  castShadow: boolean,
  prepare: (objects: readonly Object3D[]) => Promise<void>,
): Promise<void> {
  const planes = new Float32Array(24);
  for (let i = 3; i < 24; i += 4) planes[i] = 1;
  batch.prepare(Array.from({ length: castShadow ? 1 + SHADOW_VIEWS : 1 }, (_, index) => ({
    planes, origin: [0, 0, 0] as const,
    ...(index === 0 ? { role: "main" as const, layer: MAIN_VIEW_LAYER } : { role: "shadow" as const, layer: shadowViewLayer(index) }),
  })));
  // The warmup stages and detaches the meshes: keep where each one draws (its batch root or bundle).
  const parents = new Map(batch.allMeshes.map((mesh) => [mesh, mesh.parent]));
  try {
    await prepare([...parents.keys()]);
  } finally {
    // A mesh the batch replaced meanwhile (its buffers grew) stays out.
    const current = new Set(batch.allMeshes);
    for (const [mesh, parent] of parents) if (current.has(mesh) && !mesh.parent) parent?.add(mesh);
  }
}

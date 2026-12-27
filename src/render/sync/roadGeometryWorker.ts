import { buildRoadGeometry, type RoadGeometryJob, type RoadGeometry } from "./roadGeometry.ts";
import { openRoadCache } from "./roadGeometryCache.ts";

const worker = globalThis as unknown as {
  onmessage: (event: MessageEvent<RoadGeometryJob>) => void;
  postMessage(value: RoadGeometry & { cacheHit: boolean }, transfer: Transferable[]): void;
};
async function prepare(data: RoadGeometryJob): Promise<void> {
  const cache = await openRoadCache(data).catch(() => null);
  const cached = await cache?.read().catch(() => null);
  const result = cached ?? buildRoadGeometry(data);
  const buffers = new Set<ArrayBufferLike>();
  for (const build of new Set([result.visible, result.collision])) {
    for (const chunk of build.chunks) {
      buffers.add(chunk.indices.buffer);
      for (const { values } of Object.values(chunk.attributes)) buffers.add(values.buffer);
    }
  }
  for (const { attributes, indices } of result.structures?.chunks ?? []) {
    buffers.add(indices.buffer);
    for (const { values } of Object.values(attributes)) buffers.add(values.buffer);
  }
  for (const { positions, indices } of result.structures?.colliders ?? []) buffers.add(positions.buffer).add(indices.buffer);
  if (cache && !cached) {
    const bytes = [...buffers].reduce((sum, buffer) => sum + buffer.byteLength, 0);
    await cache.write(result, bytes).catch(() => {});
  }
  worker.postMessage({ ...result, cacheHit: !!cached }, [...buffers]);
}

worker.onmessage = ({ data }) => {
  // Forward async failures to the owner's existing worker.onerror fallback.
  void prepare(data).catch((error) => { setTimeout(() => { throw error; }); });
};

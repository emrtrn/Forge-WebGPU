import { ClampToEdgeWrapping, DataTexture, HalfFloatType, LinearFilter, RGBAFormat, Vector4 } from "three/webgpu";
import { cameraPosition, length, smoothstep, texture, uniform } from "three/tsl";
import { packHalfFloats, riverCurrent, type RiverCurrentSource, type RiverCurrentWindow } from "../../engine/water/riverCurrent.ts";
import type { RiverObstacle, riverObstacles } from "../../engine/water/riverObstacles.ts";
import type { RiverSurfaceQuery } from "../../engine/water/riverSurface.ts";
import type { RiverCurrentRequest, RiverCurrentResponse } from "../../engine/world/workers/riverCurrentWorker.ts";

const SIZE = 640, STEP = 0.25, SPAN = SIZE * STEP, SNAP = 16;
/** Metres from the camera where the map gives way to what the river's vertices know. */
const FADE = [50, 70] as const;
/** Milliseconds between two maps of one place. Stones stream in where the map has faded out, so none is missed. */
const REST = 750;
/** Frames the first map takes to come in. */
const ARRIVE = 30;

type Field = Uint16Array<ArrayBuffer>;

/** The current and the foam round the camera (engine/water/riverCurrent.ts), made in a worker. Texels stay on the
 * world's grid, so nothing slides when the map follows the camera. */
export function createRiverCurrentMap(source: RiverCurrentSource, query: RiverSurfaceQuery, sources: ReturnType<typeof riverObstacles>) {
  const map = new DataTexture(new Uint16Array(4), 1, 1, RGBAFormat, HalfFloatType);
  map.name = "river current";
  map.minFilter = map.magFilter = LinearFilter;
  map.wrapS = map.wrapT = ClampToEdgeWrapping;
  map.needsUpdate = true;
  const bounds = uniform(new Vector4(0, 0, 1 / SPAN, 0));
  let revision = -1, asked = -Infinity, failed = false;
  /** What the last map was made of. */
  let drawn: ReadonlySet<RiverObstacle> = new Set();
  let pending: { left: number; back: number } | null = null;
  const show = (field: Field | null) => {
    const at = pending;
    pending = null;
    if (!field || !at) return;
    if (map.image.width !== SIZE) map.dispose(); // A texture keeps its first size.
    map.image = { data: field, width: SIZE, height: SIZE };
    map.needsUpdate = true;
    // The first map comes in over the vertices' foam; the next ones agree with the last wherever both can be seen.
    bounds.value.set(at.left, at.back, 1 / SPAN, bounds.value.w || 1 / ARRIVE);
  };
  const fail = (error: unknown) => {
    pending = null;
    failed = true;
    console.warn("forge render: the river's current is not drawn", error);
  };
  const worker = typeof Worker === "undefined" ? null
    : new Worker(new URL("../../engine/world/workers/riverCurrentWorker.ts", import.meta.url), { type: "module" });
  const post = (message: RiverCurrentRequest) => worker?.postMessage(message);
  if (worker) {
    worker.onmessage = ({ data }: MessageEvent<RiverCurrentResponse>) => data.field ? show(data.field) : fail(data.error);
    worker.onerror = (event) => fail(event.message);
    const { positions, bedDepths, flowDirections, indices, plunge } = source.ribbon;
    post({ source: { ...source, ribbon: { positions, bedDepths, flowDirections, indices, plunge } } });
  }
  /** The obstacles whose wake can reach the map. */
  const inside = (left: number, back: number): Set<RiverObstacle> => {
    const found = new Set<RiverObstacle>();
    for (const group of sources.groups.values()) for (const item of group) {
      const reach = Math.hypot(item.a, item.b) + 12;
      if (item.x > left - reach && item.x < left + SPAN + reach && item.z > back - reach && item.z < back + SPAN + reach) found.add(item);
    }
    return found;
  };
  return {
    map,
    update(x: number, z: number) {
      const box = bounds.value;
      if (box.w > 0 && box.w < 1) box.w = Math.min(1, box.w + 1 / ARRIVE);
      if (pending || failed) return;
      const left = Math.round(x / SNAP) * SNAP - SPAN / 2, back = Math.round(z / SNAP) * SNAP - SPAN / 2;
      const stays = box.w > 0 && left === box.x && back === box.y;
      if (stays && (revision === sources.revision || performance.now() - asked < REST)) return;
      if (left > query.max[0] + query.origin[0] || back > query.max[1] + query.origin[2]
        || left + SPAN < query.min[0] + query.origin[0] || back + SPAN < query.min[1] + query.origin[2]) return;
      // Planting and actors come and go all over the world: most of it is not on this map.
      const items = inside(left, back), window: RiverCurrentWindow = { size: SIZE, step: STEP, left, back };
      revision = sources.revision;
      if (stays && items.size === drawn.size && [...items].every((item) => drawn.has(item))) return;
      pending = { left, back };
      drawn = items;
      asked = performance.now();
      if (worker) post({ window, obstacles: [...items] });
      else show(packHalfFloats(riverCurrent(source, window, items)));
    },
    /** The current in metres a second (x, z), fresh and thin foam; `seen` is how far to trust it here. */
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    sample(xz: any) {
      const seen = smoothstep(FADE[0], FADE[1], length(xz.sub(cameraPosition.xz))).oneMinus().mul(bounds.w);
      return { field: texture(map, xz.sub(bounds.xy).mul(bounds.z)), seen };
    },
    dispose() {
      worker?.terminate();
      map.dispose();
    },
  };
}

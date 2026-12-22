import { DataTexture, LinearFilter, RGFormat, Vector4 } from "three/webgpu";
import { cameraPosition, length, smoothstep, texture, uniform } from "three/tsl";
import { stampRiverWake, type RiverObstacle } from "../../engine/water/riverFoam.ts";
import type { riverObstacles } from "../../engine/water/riverObstacles.ts";
import type { RiverSurfaceQuery } from "../../engine/water/riverSurface.ts";

const SIZE = 640, STEP = 0.25, SPAN = SIZE * STEP, SNAP = 16;
/** Milliseconds a frame may spend on the next map. */
const SLICE = 1.5;

/** The foam round what stands in a river, near the camera: red its collar, green the trail behind it. Texels stay on
 * the world's grid, so nothing slides when the map follows the camera. The next map is built over several frames
 * while the last one is drawn; the two agree wherever both can be seen. */
export function createRiverWakes(query: RiverSurfaceQuery, sources: ReturnType<typeof riverObstacles>) {
  let shown = new Uint8Array(SIZE * SIZE * 2), next = new Uint8Array(SIZE * SIZE * 2);
  const map = new DataTexture(shown, SIZE, SIZE, RGFormat);
  map.name = "river obstacle wakes";
  map.minFilter = map.magFilter = LinearFilter;
  map.needsUpdate = true;
  const bounds = uniform(new Vector4(0, 0, 1 / SPAN, 0));
  let revision = -1;
  let job: { left: number; back: number; revision: number; items: RiverObstacle[]; done: number } | null = null;
  return {
    map,
    update(x: number, z: number, slice = SLICE) {
      const box = bounds.value;
      if (!job) {
        const left = Math.round(x / SNAP) * SNAP - SPAN / 2, back = Math.round(z / SNAP) * SNAP - SPAN / 2;
        if (box.w && left === box.x && back === box.y && revision === sources.revision) return;
        if (left > query.max[0] + query.origin[0] || back > query.max[1] + query.origin[2]
          || left + SPAN < query.min[0] + query.origin[0] || back + SPAN < query.min[1] + query.origin[2]) return;
        job = { left, back, revision: sources.revision, items: [...sources.groups.values()].flat(), done: 0 };
        next.fill(0);
      }
      const until = performance.now() + slice;
      while (job.done < job.items.length) {
        stampRiverWake(next, SIZE, STEP, job.left, job.back, query, job.items[job.done++]!);
        if (job.done % 8 === 0 && performance.now() > until) return;
      }
      [shown, next] = [next, shown];
      map.image.data = shown;
      map.needsUpdate = true;
      box.set(job.left, job.back, 1 / SPAN, 1);
      revision = job.revision;
      job = null;
    },
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    sample(xz: any) {
      const fade = smoothstep(48, 66, length(xz.sub(cameraPosition.xz))).oneMinus();
      return texture(map, xz.sub(bounds.xy).mul(bounds.z)).xy.mul(fade);
    },
    dispose: () => map.dispose(),
  };
}

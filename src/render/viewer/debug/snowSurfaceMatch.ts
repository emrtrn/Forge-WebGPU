import type { WebGPURenderer } from "three/webgpu";
import type { Services } from "../../../core/index.ts";
import { COVER_ABOVE } from "../../../engine/environment/precipitationCover.ts";
import { coverReadPoint } from "../../../engine/environment/surfaceResponse.ts";
import { PhysicsRuntimeKey } from "../../../engine/physics/physicsService.ts";
import { TerrainResidencyKey } from "../../../engine/terrain/terrainResidency.ts";
import { terrainVisualSample } from "../../../engine/terrain/terrainVisualHeight.ts";
import { PuddleSurfaceLevelKey, WaterSurfaceLevelKey } from "../../../engine/water/waterSurfaceQueries.ts";
import type { RenderHost } from "../../host/renderHost.ts";
import { taggedTerrainViews } from "../../sync/debugTags.ts";
import { readTerrainHeights } from "../../sync/terrainHeightProbe.ts";

type Point = readonly [number, number];
export interface SnowSurfaceOptions {
  points: readonly Point[];
  fromY?: number;
}

function key([x, z]: Point) {
  return Math.floor(x) + "," + Math.floor(z);
}

/** Compare the wheel contact and the displaced terrain, including pixels hidden by a road mesh. */
export async function measureSnowSurfaces(host: RenderHost, services: Services, { points, fromY = 2000 }: SnowSurfaceOptions) {
  const physics = services.require(PhysicsRuntimeKey).physics;
  const residency = services.require(TerrainResidencyKey);
  const water = services.get(WaterSurfaceLevelKey);
  const puddles = services.get(PuddleSurfaceLevelKey);
  const scene = host.world?.scene;
  const tagged = scene && taggedTerrainViews(scene)[0];
  const snapped = points.map(([x, z]): Point => {
    if (!Number.isFinite(x) || !Number.isFinite(z)) throw new Error("Expected finite snow probe coordinates");
    return [Math.floor(x) + 0.5, Math.floor(z) + 0.5];
  });
  const drawnAt = new Map<string, { terrainBase: number; terrainRise: number; terrainTop: number }>();
  if (tagged) {
    const { view } = tagged;
    const [ox, oy, oz] = view.mesh.getWorldPosition(view.origin.clone()).add(view.origin).toArray();
    // Even side and integer centre put every pixel at a half metre. Bound sparse queries too.
    const pending = new Map(snapped.map(point => [key(point), point]));
    while (pending.size) {
      const [cx, cz] = pending.values().next().value!;
      const centre: Point = [Math.floor(cx), Math.floor(cz)];
      const group = new Set<string>();
      for (const [id, [x, z]] of pending) {
        if (Math.abs(x - centre[0]) < 32 && Math.abs(z - centre[1]) < 32) {
          group.add(id);
          pending.delete(id);
        }
      }
      const read = await readTerrainHeights(host.renderer as WebGPURenderer, view, host.camera, centre, 64, true);
      const { snowOffset: _offset, ...base } = read.visual.surface;
      const pixels = read.points;
      for (let i = 0; i < pixels.length; i += 3) {
        const x = pixels[i]!, terrainTop = pixels[i + 1]!, z = pixels[i + 2]!;
        const id = key([x, z]);
        if (!group.has(id)) continue;
        const sample = terrainVisualSample(base, read.visual.nodes, x - ox, z - oz);
        if (!sample) continue;
        const terrainBase = oy + sample.height;
        drawnAt.set(id, { terrainBase, terrainRise: terrainTop - terrainBase, terrainTop });
      }
    }
  }

  // Enumerate enabled static ground once. The service-level ray drops the body ID.
  const statics = new Set<string>();
  physics.hasStaticGround(id => {
    statics.add(id);
    return false;
  });
  return snapped.map(point => {
    const [x, z] = point;
    const hit = physics.casts.ray({ origin: [x, fromY, z], direction: [0, -1, 0], distance: fromY + 20000 },
      {}, id => statics.has(id));
    const id = hit?.body;
    const kind = id?.startsWith("landscape:") ? "terrain" : id?.startsWith("road:") ? "road" : "other";
    const ground = hit && id ? { id, kind, y: hit.point[1] } : null;
    const sampler = id ? residency.samplerFor(id) : undefined;
    const contact = hit && sampler?.contactAt(hit.point);
    const snowDepth = contact?.terrain?.snowDepth ?? 0;
    const drawn = drawnAt.get(key(point)) ?? null;
    const buried = drawn && ground ? Math.max(0, drawn.terrainTop - ground.y) : 0;
    const submerged = hit && Math.max(water?.(x, z) ?? -Infinity, puddles?.(x, z) ?? -Infinity) > hit.point[1];
    const sheltered = hit && physics.staticShelterAbove(coverReadPoint(hit.point, hit.normal), COVER_ABOVE);
    return {
      point, ground, physics: { hasSampler: !!sampler, snowDepth, snowShare: contact?.terrain?.snowShare ?? 0,
        materialId: contact?.materialId ?? null },
      drawn, buried, gap: buried - snowDepth,
      exclusion: submerged ? "submerged" : sheltered ? "sheltered" : null,
    };
  });
}

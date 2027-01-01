import type { Mesh, WebGPURenderer } from "three/webgpu";
import type { Services } from "../../../core/index.ts";
import { COVER_ABOVE } from "../../../engine/environment/precipitationCover.ts";
import { coverReadPoint } from "../../../engine/environment/surfaceResponse.ts";
import { PhysicsRuntimeKey } from "../../../engine/physics/physicsService.ts";
import { emptySnowUse, wheelLines } from "../../../engine/terrain/snowUse.ts";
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
  /** Preserve sub-metre cross sections. Locate only reads the road triangles. */
  mode?: "fine" | "locate";
}

/** Whether the wheel tracks around the camera are baked: strips and nearby junctions. */
export function snowTracksReady(host: RenderHost): boolean {
  const scene = host.world?.scene;
  return !!scene && taggedTerrainViews(scene).every(({ view }) => !view.roadSnow || view.snowTracksReady);
}

/** Compare the wheel contact and the displaced terrain, including pixels hidden by a road mesh. */
export async function measureSnowSurfaces(host: RenderHost, services: Services, { points, fromY = 2000, mode }: SnowSurfaceOptions) {
  const physics = services.require(PhysicsRuntimeKey).physics;
  const residency = services.require(TerrainResidencyKey);
  const water = services.get(WaterSurfaceLevelKey);
  const puddles = services.get(PuddleSurfaceLevelKey);
  const scene = host.world?.scene;
  const tagged = scene && taggedTerrainViews(scene)[0];
  const ppm = mode === "fine" ? 32 : 1;
  const size = mode === "fine" ? 16 : 64;
  const key = ([x, z]: Point) => Math.floor(x * ppm) + "," + Math.floor(z * ppm);
  const snapped = points.map(([x, z]): Point => {
    if (!Number.isFinite(x) || !Number.isFinite(z)) throw new Error("Expected finite snow probe coordinates");
    if (mode) return [x, z];
    return [Math.floor(x) + 0.5, Math.floor(z) + 0.5];
  });
  const drawnAt = new Map<string, { terrainBase: number; terrainRise: number; terrainTop: number }>();
  if (tagged && mode !== "locate") {
    const { view } = tagged;
    const [ox, oy, oz] = view.mesh.getWorldPosition(view.origin.clone()).add(view.origin).toArray();
    // Legacy measurements sample metre centres. Fine probes compare the exact
    // contact to the closest GPU pixel (at most 1/64 m per axis).
    const pending = new Map(snapped.map(point => [key(point), point]));
    const decks: Mesh[] = [];
    if (view.roadSnow?.tops.decks?.length) scene?.traverseVisible(object => {
      if (object.userData.snowDeck) decks.push(object as Mesh);
    });
    while (pending.size) {
      const [cx, cz] = pending.values().next().value!;
      const centre: Point = [Math.floor(cx), Math.floor(cz)];
      const group = new Set<string>();
      for (const [id, [x, z]] of pending) {
        if (Math.abs(x - centre[0]) < size / 2 && Math.abs(z - centre[1]) < size / 2) {
          group.add(id);
          pending.delete(id);
        }
      }
      const read = await readTerrainHeights(host.renderer as WebGPURenderer, view, host.camera, centre, size, true, ppm, decks);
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
  if (mode !== "locate") physics.hasStaticGround(id => {
    statics.add(id);
    return false;
  });
  return snapped.map(point => {
    const [x, z] = point;
    const frame = { ...emptySnowUse(), strip: false };
    const tops = mode && tagged?.view.roadSnow?.tops;
    const top = tops?.topAt(x, z, frame);
    const section = tops?.profiles[frame.profile];
    const lane = section && Math.floor((frame.across + section.half) / section.laneWidth);
    const lines = section && lane !== undefined && lane >= 0 && lane < section.lanes ? wheelLines(section, lane) : null;
    const hit = mode === "locate" ? null : physics.casts.ray({ origin: [x, fromY, z], direction: [0, -1, 0], distance: fromY + 20000 },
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
      ...(mode ? { frame: top == null || !frame.profile ? null : { ...frame, top, lines } } : {}),
      point, ground, physics: { hasSampler: !!sampler, snowDepth, snowShare: contact?.terrain?.snowShare ?? 0,
        materialId: contact?.materialId ?? null },
      drawn, buried, gap: buried - snowDepth,
      exclusion: submerged ? "submerged" : sheltered ? "sheltered" : null,
    };
  });
}

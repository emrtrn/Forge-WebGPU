import { createServiceKey, type ActorId, type Services, type Vec3 } from "../../core/index.ts";
import { COVER_ABOVE } from "../environment/precipitationCover.ts";
import { snowAmount, snowCoverDepth } from "../environment/snowSurface.ts";
import { coverReadPoint, type SurfaceWind } from "../environment/surfaceResponse.ts";
import { WORLD_ENVIRONMENT_DEFAULTS } from "../environment/worldEnvironment.ts";
import { WorldEnvironmentKey } from "../environment/worldEnvironmentRuntime.ts";
import { PhysicsRuntimeKey, StaticCollisionSourceKey } from "../physics/physicsService.ts";
import { PuddleSurfaceLevelKey, WaterSurfaceLevelKey } from "../water/waterSurfaceQueries.ts";
import type { StreamingSource } from "../world/streamingPolicy.ts";
import { createRoadTerrainCollision, type RoadTerrainPatch } from "./roadTerrainCollision.ts";
import type { SnowWear } from "../environment/snowTraffic.ts";
import { createRoadSurfaceSampler, roadSurfaceResponds, wornGroundSnow, type RoadSurface } from "./roadSurface.ts";
import { roadShoulder, type RoadSnowGround } from "./roadTops.ts";
import { createSurfaceQuery, type SurfaceRegion } from "./surfaceRegions.ts";
import { TerrainRuntimeStreaming, type TerrainColliderTile } from "./terrainRuntimeStreaming.ts";
import type { WorldTerrainDocument } from "./terrainLoader.ts";
import { mergeTerrainDirtyRects, type TerrainDirtyRect } from "./terrainEdit.ts";
import { GroundPatches, groundPatchBounds, groundTile, groundTileRect, type GroundPatch } from "./terrainGround.ts";
import { terrainHeightAt } from "./terrainHeightQuery.ts";
import { parseTileKey, tileKey as terrainTileKey, type TerrainTileData } from "./terrainTypes.ts";
import { terrainTileHeightfield, worldTerrainColliderEntityId } from "./worldTerrainActor.ts";
import { TerrainSurfaceSampler, worldTerrainSurfaceSource, type TerrainContactWeather } from "./terrainSurface.ts";

/** The active pawn or controlled vehicle can set physics residency independently of the view. */
export const TerrainPhysicsFocusKey = createServiceKey<{
  sources(): readonly StreamingSource[] | null;
}>("forge.terrain.physicsFocus");

export type HeadlessTerrainSource = (asset: string) => Promise<WorldTerrainDocument>;

interface TerrainPlacement {
  readonly actor: ActorId;
  readonly component: string;
  readonly document: WorldTerrainDocument;
  readonly readGround?: () => RoadSnowGround | null;
  readonly fetch?: (tile: string, signal: AbortSignal) => Promise<TerrainTileData>;
  readonly changed?: (tile: string) => void;
  /** The game changed the ground of these tiles inside these vertices; their tile objects are new ones. */
  readonly groundChanged?: (dirty: ReadonlyMap<string, TerrainDirtyRect>) => void;
  readonly disposeReader?: () => void;
  readonly clock?: () => number;
  readonly warn?: (message: string) => void;
}

export interface TerrainResidencyHandle {
  readonly stream: TerrainRuntimeStreaming | null;
  setRoadRegions(regions: readonly SurfaceRegion[], prepare?: PrepareRoadTerrainCollision): void;
  update(viewSources: readonly StreamingSource[], kept: readonly string[]): void;
  dispose(): void;
}

type PrepareRoadTerrainCollision = (tile: TerrainTileData, signal: AbortSignal) => Promise<readonly RoadTerrainPatch[]>;

export const TerrainResidencyKey = createServiceKey<ReturnType<typeof createTerrainResidency>>("forge.terrain.residency");

export function createTerrainResidency(services: Services, readWind: () => SurfaceWind | null = () => null) {
  const placements = new Map<string, TerrainResidencyHandle>();
  const colliderIds = new Map<string, ReadonlySet<string>>();
  const paintedSamplers = new WeakSet<TerrainSurfaceSampler>();
  const samplers = new Map<string, TerrainSurfaceSampler>();
  /** Keep hard roads out of the soil deformation and refill queries. */
  const roads = new Map<string, TerrainSurfaceSampler>();
  const hardRoads = new Map<string, TerrainSurfaceSampler>();
  const noGround = () => null;
  const roadSamplers = new WeakMap<() => RoadSnowGround | null, Map<string, TerrainSurfaceSampler>>();
  const documents = new Map<string, WorldTerrainDocument>();
  const ground = new GroundPatches();
  let generation = 0;
  const name = (actor: ActorId, component: string) => `${actor}/${component}`;
  const submerged = ([x, y, z]: Readonly<Vec3>) => {
    const water = services.get(WaterSurfaceLevelKey)?.(x, z) ?? -Infinity;
    const puddle = services.get(PuddleSurfaceLevelKey)?.(x, z) ?? -Infinity;
    return Math.max(water, puddle) > y;
  };
  const sheltered = (position: Readonly<Vec3>, normal: Readonly<Vec3>) =>
    services.get(PhysicsRuntimeKey)?.physics.staticShelterAbove(coverReadPoint(position, normal), COVER_ABOVE) ?? false;
  // The ground under water is soaked in a level without driven weather too.
  const still: TerrainContactWeather = { surface: { snowCoverage: 0, snowDepth: 0, wetness: 0, puddleFill: 0 },
    settings: WORLD_ENVIRONMENT_DEFAULTS.surface, submerged };
  const readWeather = (): TerrainContactWeather => {
    const runtime = services.get(WorldEnvironmentKey);
    if (!runtime?.controller.weatherDrivesSurface || !runtime.environment) return still;
    const current = runtime.controller.current();
    return current ? { surface: current.surface, settings: runtime.environment.surface,
      wind: current.surface.wetness > 0 ? readWind() : null, submerged, sheltered } : still;
  };
  return {
    ground,
    place(input: TerrainPlacement): TerrainResidencyHandle {
      const key = name(input.actor, input.component);
      placements.get(key)?.dispose();
      const physics = services.get(StaticCollisionSourceKey);
      const ids = new Set<string>();
      colliderIds.set(key, ids);
      const surface = worldTerrainSurfaceSource(input.document, true);
      const { document } = input;
      let paint: ReturnType<typeof createSurfaceQuery> | undefined;
      let roadGround: ReturnType<typeof createRoadTerrainCollision> | undefined;
      let prepareRoadGround: PrepareRoadTerrainCollision | undefined;
      if (surface) {
        const savedPoint = surface.weatherPointAt, readGround = input.readGround;
        if (savedPoint && readGround) {
          const wear = {
            wornSnow(this: { position: Readonly<Vec3> }, depth: number, weather: SnowWear) {
              return wornGroundSnow(readGround(), depth, this.position[0], this.position[2], weather);
            },
          };
          surface.weatherPointAt = (point, snow) => {
            const sample = savedPoint(point, snow);
            if (!snow || !sample) return sample;
            // Until the snow is whole, the shoulder follows the road's pattern as it is drawn.
            const { surface, settings } = readWeather();
            const road = snowAmount(surface.snowCoverage, settings.snowSpread) < 1 ? roadShoulder(readGround(), point[0], point[2]) : 0;
            return Object.assign(sample, wear, { road });
          };
        }
        const savedWeights = surface.weightsAt;
        surface.weightsAt = (point, out) => {
          if (!savedWeights(point, out)) return false;
          const sampled = paint?.(point[0], point[2], {
            height: point[1], weights: out, paintSpacing: document.def.spacing, geometrySpacing: 0,
          });
          if (sampled && sampled.weights !== out) {
            for (let i = 0; i < out.length; i++) out[i] = sampled.weights[i]!;
          }
          return true;
        };
      }
      const sampler = surface ? new TerrainSurfaceSampler(surface, readWeather) : null;
      const add = (id: string, { translation, primitive }: Omit<TerrainColliderTile, "id">) => {
        physics?.add(id, input.actor, input.component, translation, primitive);
        if (physics) ids.add(id);
        if (physics && sampler) samplers.set(id, sampler);
      };
      const remove = (removed: readonly string[]) => {
        if (removed.length > 0) physics?.remove(removed);
        for (const id of removed) {
          ids.delete(id);
          samplers.delete(id);
        }
      };
      documents.set(key, document);
      generation += 1;
      const collision = physics !== undefined && document.def.collision;
      const identify = (id: string, patches: readonly RoadTerrainPatch[]) =>
        patches.map(({ suffix, ...body }) => ({ id: id + suffix, ...body }));
      const saved = (id: string, tile: TerrainTileData) => [{ id, ...terrainTileHeightfield(document.def, tile) }];
      const colliders = (tileKey: string, tile: TerrainTileData, signal: AbortSignal) => {
        const id = worldTerrainColliderEntityId(key, tileKey);
        if (!roadGround?.affects(tile)) return saved(id, tile);
        return prepareRoadGround ? prepareRoadGround(tile, signal).then(patches => identify(id, patches))
          : identify(id, roadGround.patches(tile));
      };
      const addColliders = (bodies: readonly TerrainColliderTile[]) => {
        for (const body of bodies) add(body.id, body);
      };
      // The authored tile of each one that shows changed ground, and every vertex rectangle that was ever
      // changed on a tile: the far map still shows it when the tile comes back.
      const authored = new Map<string, TerrainTileData>();
      const touched = new Map<string, TerrainDirtyRect>();
      const touch = (tileKey: string, rect: TerrainDirtyRect) => {
        const before = touched.get(tileKey);
        touched.set(tileKey, before ? mergeTerrainDirtyRects(before, rect) : rect);
      };
      const known = new Set(document.def.layers.map(({ id }) => id));
      const layerKnown = (patches: readonly GroundPatch[]) => {
        for (const { layer } of patches) {
          if (layer === undefined || known.has(layer)) continue;
          known.add(layer);
          (input.warn ?? console.warn)(`ground of a game: the terrain "${document.def.name}" has no layer "${layer}"`);
        }
      };
      const worked = (tileKey: string, tile: TerrainTileData): TerrainTileData => {
        if (sampler && tile.weatherPaint) paintedSamplers.add(sampler);
        const made = groundTile(document.def, tile, ground.all());
        if (!made) {
          authored.delete(tileKey);
          return tile;
        }
        authored.set(tileKey, tile);
        touch(tileKey, made.rect);
        return made.tile;
      };
      const stream = input.fetch ? new TerrainRuntimeStreaming(document, {
        id: key, name: document.def.name, collision,
      }, {
        fetch: input.fetch,
        arrived: worked,
        changed(tile) {
          generation += 1;
          input.changed?.(tile);
          const rect = touched.get(tile);
          if (!document.tiles.has(tile)) authored.delete(tile);
          else if (rect) input.groundChanged?.(new Map([[tile, rect]]));
        },
        colliders,
        addColliders,
        removeColliders: remove,
        clock: input.clock ?? (() => performance.now()),
        warn: input.warn ?? ((message) => console.warn(message)),
      }) : null;
      const refreshColliders = (affected: (tile: TerrainTileData) => boolean) => {
        if (stream) stream.refreshColliders(affected);
        else for (const [tileKey, tile] of document.tiles) {
          if (!affected(tile)) continue;
          const base = worldTerrainColliderEntityId(key, tileKey);
          const next = roadGround?.affects(tile) ? identify(base, roadGround.patches(tile)) : saved(base, tile);
          remove([...ids].filter(id => id === base || id.startsWith(base + "@")));
          addColliders(next);
        }
      };
      const changeGround = (patches: readonly GroundPatch[]) => {
        layerKnown(patches);
        const { def, tiles } = document;
        const bounds = patches.map((patch) => groundPatchBounds(patch, def.spacing));
        const dirty = new Map<string, TerrainDirtyRect>();
        for (const { key: tileKey } of def.tiles) {
          const { x, z } = parseTileKey(tileKey)!;
          const rects = bounds.flatMap((box) => groundTileRect(def, x, z, box) ?? []);
          if (rects.length === 0) continue;
          const rect = rects.reduce(mergeTerrainDirtyRects);
          touch(tileKey, rect);
          const shown = tiles.get(tileKey);
          if (!shown || stream?.hasRead(tileKey) === false) continue;
          tiles.set(tileKey, worked(tileKey, authored.get(tileKey) ?? shown));
          dirty.set(tileKey, rect);
        }
        if (dirty.size === 0) return;
        generation += 1;
        if (collision && patches.some(({ height }) => height !== undefined)) {
          const refresh = () => refreshColliders((tile) => dirty.has(terrainTileKey(tile.x, tile.z)));
          // The triangles round the outermost changed vertices reach one vertex further.
          const s = def.spacing;
          const areas = bounds.map((box) => ({ minX: box.minX - s, minZ: box.minZ - s, maxX: box.maxX + s, maxZ: box.maxZ + s }));
          if (physics?.within) physics.within(areas, refresh);
          else refresh();
        }
        input.groundChanged?.(dirty);
      };
      if (!stream) {
        layerKnown(ground.all());
        for (const [tileKey, tile] of document.tiles) document.tiles.set(tileKey, worked(tileKey, tile));
        if (touched.size > 0) input.groundChanged?.(touched);
      }
      const stopGround = ground.onChange(changeGround);
      if (!stream && collision) {
        for (const [tileKey, tile] of document.tiles) {
          add(worldTerrainColliderEntityId(key, tileKey), terrainTileHeightfield(document.def, tile));
        }
      }
      let disposed = false;
      const handle: TerrainResidencyHandle = {
        stream,
        setRoadRegions(regions, prepare) {
          if (disposed) return;
          const painted = regions.filter(r => r.paintSpacing !== undefined && r.paintSpacing < document.def.spacing);
          paint = painted.length ? createSurfaceQuery(painted) : undefined;
          if (!collision) return;
          const previous = roadGround;
          roadGround = regions.length ? createRoadTerrainCollision(document.def, regions) : undefined;
          prepareRoadGround = prepare;
          const affected = (tile: TerrainTileData) => Boolean(previous?.affects(tile) || roadGround?.affects(tile));
          refreshColliders(affected);
          generation += 1;
        },
        update(viewSources, kept) {
          if (disposed) return;
          const focus = services.get(TerrainPhysicsFocusKey)?.sources();
          stream?.update(viewSources, 1, kept, focus ?? viewSources);
        },
        dispose() {
          if (disposed) return;
          disposed = true;
          stopGround();
          stream?.dispose();
          input.disposeReader?.();
          remove([...ids]);
          // The document may be shown again, by another World too.
          for (const [tileKey, tile] of authored) if (document.tiles.has(tileKey)) document.tiles.set(tileKey, tile);
          placements.delete(key);
          colliderIds.delete(key);
          documents.delete(key);
          generation += 1;
        },
      };
      placements.set(key, handle);
      return handle;
    },
    available(position: readonly [number, number], radius: number): boolean {
      return [...placements.values()].every(({ stream }) => stream?.canOccupy(position, radius) ?? true);
    },
    has(actor: ActorId, component: string): boolean {
      return placements.has(name(actor, component));
    },
    colliderCount(actor: ActorId, component: string): number {
      return colliderIds.get(name(actor, component))?.size ?? 0;
    },
    ownsCollider(actor: ActorId, component: string, id: string): boolean {
      return colliderIds.get(name(actor, component))?.has(id) ?? false;
    },
    height(actor: ActorId, component: string, x: number, z: number): number | null {
      const ids = colliderIds.get(name(actor, component));
      if (!ids?.size) return null;
      const physics = services.get(StaticCollisionSourceKey);
      return physics?.ray({ origin: [x, 20000, z], direction: [0, -1, 0], distance: 40000 }, (id) => ids.has(id))?.point[1] ?? null;
    },
    /** The highest placed terrain at a point, from its tiles as shown; null off them all or while the tile is not loaded. */
    terrainHeightAt(x: number, z: number): number | null {
      let height: number | null = null;
      for (const { def, tiles } of documents.values()) {
        const at = terrainHeightAt(def, { tile: (tx, tz) => tiles.get(terrainTileKey(tx, tz)) }, x, z);
        if (at !== null && (height === null || at > height)) height = at;
      }
      return height;
    },
    removeActor(actor: ActorId): void {
      for (const [id, handle] of placements) if (id.startsWith(`${actor}/`)) handle.dispose();
    },
    /** The same surface can belong to two overlapping terrains. Each placement reads its own drawn network. */
    addRoads(ids: readonly string[], surface: RoadSurface, readGround: () => RoadSnowGround | null = noGround): void {
      let cache = roadSamplers.get(readGround);
      if (!cache) roadSamplers.set(readGround, cache = new Map());
      const key = JSON.stringify([surface.material, surface.wet, surface.softDepth]);
      let sampler = cache.get(key);
      if (!sampler) cache.set(key, (sampler = createRoadSurfaceSampler(surface, readWeather, readGround)));
      const target = roadSurfaceResponds(surface) ? roads : hardRoads;
      for (const id of ids) target.set(id, sampler);
    },
    removeRoads(ids: readonly string[]): void {
      for (const id of ids) { roads.delete(id); hardRoads.delete(id); }
    },
    samplerFor(id: string) {
      const road = roads.get(id);
      if (road) return road;
      const hard = hardRoads.get(id);
      if (hard) {
        const { surface, settings } = readWeather();
        return snowCoverDepth(surface, settings.snowSpread) > 0 ? hard : undefined;
      }
      const sampler = samplers.get(id);
      return sampler && (paintedSamplers.has(sampler) || sampler.deformable || sampler.source.physicalMaterials.some((material) => material !== null)
        || services.get(WorldEnvironmentKey)?.controller.weatherDrivesSurface) ? sampler : undefined;
    },
    hasSurfaceTerrain: () => samplers.size > 0,
    /** Some placed terrain has a paint layer that takes tracks (phase 8a). */
    deformable(): boolean {
      for (const map of [samplers, roads]) for (const sampler of map.values()) if (sampler.deformable) return true;
      return false;
    },
    /** The soft-ground profile at a world point from the first placed terrain that has one (phase 8d: a loaded track's refill rate). */
    deformationAt(point: readonly [number, number, number]) {
      for (const sampler of new Set(samplers.values())) {
        const sample = sampler.deformationAt(point);
        if (sample) return sample;
      }
      // A road answers for any point, so it only speaks where the ground beside it has nothing to say.
      for (const sampler of new Set(roads.values())) {
        const sample = sampler.deformationAt(point);
        if (sample) return sample;
      }
      return null;
    },
    /** Every placed terrain, `actor/component`, sorted: what saved tracks were made on (phase 8d). */
    placedKeys: () => [...documents.keys()].sort(),
    revision: () => generation,
    documents: () => documents.values(),
    dispose(): void {
      for (const handle of placements.values()) handle.dispose();
    },
  };
}

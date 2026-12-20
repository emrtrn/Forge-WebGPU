// Puddle: render binding (plan phase 5a step 6; Forge WebGL's
// PuddleWaterController, src/scene/puddleWaterController.ts @ forge-webgl-final).
//
// - Placement (user decisions 2026-11-15): the component's world position is
//   the seed (X / Z) and the water level (Y); the bed is the terrain whose tile
//   grid holds the seed (the first, in actor order); the working area is
//   Forge's square around the seed on that terrain's grid, its size clamped to
//   the terrain's limit (2..128 cells, 128 m).
// - The tiles under the area (at most 16, Forge's budget) are read through the
//   terrain's reader (a terrain loaded at once lends its own); the fill is
//   Forge's terrainPuddleSteps over the terrain's own surface, run in slices of
//   2 ms a frame. Editor and game fill alike; a move or an edit starts again.
// - A failed fill (open boundary, missing terrain, error) keeps the previous
//   surface, as Forge did; a dry seed clears it.
// - The water is materials/puddle.ts; its planar reflection is chosen by
//   sync/puddleReflections.ts under the quality profile's terrain water tier.
// - The outcome of each fill is published as `PuddleStatusKey` (the editor's
//   Details shows it). Readiness waits for every puddle's first outcome.
//
// - Weather fill (`followWeather`, user decision 2026-11-26): the fill above is
//   the full puddle; each frame the World Environment's live `puddleFill`
//   lowers the water by (1 - fill) x its deepest point (a uniform; the planar
//   capture's plane follows), hidden once it is empty. No refill, no rebuild.
//
// Wind uses the common WES/level resolver and simulation time (step 7).
// Grounded moving tyres emit bounded rings on the live wet footprint (F8-P).
//
// - Deformed bed (plan phase 8d, D21; Forge's live bed): where the runtime
//   track window covers the working area, the bed is the drawn surface, the
//   terrain plus the track texels' displacement (TerrainTrackTexelsKey), on a
//   grid halved by the quality's track detail levels as the terrain's is. A
//   ready puddle fills again from the tiles it holds when the tracks change
//   its ground, at most 10 times a second; a change elsewhere is passed over.

import * as THREE from "three/webgpu";
import { parseComponentTypeTag, type ActorId, type WorldActor } from "../../core/index.ts";
import { tagSceneSource } from "../../engine/perf/sceneCost.ts";
import {
  puddleBedHeight, puddleBedTileKeys, puddleMaxSize, puddleRegionAroundSeed, puddleRegionTouches, puddleRegionalLevels, puddleTrackLevels, terrainContainsSeed,
} from "../../engine/terrain/puddleBed.ts";
import { samplePuddleWater, terrainPuddleSteps, type TerrainPuddleGeometry, type TerrainPuddleRegion } from "../../engine/terrain/terrainPuddle.ts";
import { PuddleSurfaceLevelKey } from "../../engine/water/waterSurfaceQueries.ts";
import { TerrainTrackTexelsKey } from "../../engine/terrain/terrainTrackTexels.ts";
import { TerrainResidencyKey } from "../../engine/terrain/terrainResidency.ts";
import { roadRegions } from "../../engine/terrain/roadRegions.ts";
import type { RoadGround } from "../../engine/terrain/roadGround.ts";
import { terrainSurface } from "../../render/sync/terrainSurfaces.ts";
import { PUDDLE_MAX_RIPPLES, PUDDLE_MAX_WHEEL_CONTACTS, PUDDLE_TOTAL_RIPPLES, puddleWheelContact, PuddleRippleState } from "../../engine/terrain/puddleInteraction.ts";
import type { TerrainTileData } from "../../engine/terrain/terrainTypes.ts";
import { VehicleServiceKey } from "../../engine/physics/vehicle/worldVehicle.ts";
import { vehicleWheelWidth } from "../../engine/physics/surface/sinkage.ts";
import type { LakeWheelContact } from "../../engine/water/lakeInteraction.ts";
import { createPuddleMaterial, type PuddleAppearance, type PuddleMaterial } from "../../render/materials/puddle.ts";
import { resourceKey } from "../../render/resources/resourceCache.ts";
import type { TerrainData } from "../../render/resources/terrains.ts";
import { COVER_LAYER } from "../../render/gpu/gpuDrivenBatch.ts";
import { PuddleReflections, type PuddleReflectionCeiling } from "../../render/sync/puddleReflections.ts";
import { defineRenderBinding, type RenderBindingContext } from "../../render/sync/renderBinding.ts";
import { tagActorObject } from "../../render/sync/pickTags.ts";
import { componentWorldMatrix } from "../../render/sync/transforms.ts";
import { createPuddleWindNormal, puddleWindNormal } from "../../render/sync/puddleWindNormal.ts";
import { resolveWorldWind } from "../../engine/environment/worldWind.ts";
import { WorldEnvironmentKey } from "../../engine/environment/worldEnvironmentRuntime.ts";
import { Puddle, PuddleStatusKey, type PuddleData, type PuddleResult } from "./schema.ts";

/** Fill work per frame, as Forge's cooperative jobs. */
const SLICE_MS = 2;
/** A puddle fills again over changed tracks at most this often (Forge: 10 Hz per body). */
const BED_REFILL_MS = 100;

const MESSAGES = {
  loading: "Su hazırlanıyor…",
  dry: "Su seviyesi çukur tabanının altında. Aktörü Y ekseninde biraz yükseltin veya çukurun dibine taşıyın.",
  "open-boundary": "Su çalışma alanının sınırına taşıyor. Aktörü çukurun dibine taşıyın, su seviyesini düşürün veya Working Area değerini büyütün.",
  "missing-terrain": "Bağlı su alanında terrain eksik. Önceki geçerli yüzey korundu; boşluklar suyla doldurulmadı.",
  "no-terrain": "Tohum noktasının altında World Terrain yok. Aktörü arazideki bir çukurun üzerine taşıyın.",
} as const;

interface TerrainSource { readonly actor: ActorId; readonly component: string }
interface PuddlePlacement { readonly seed: [number, number]; readonly level: number }

/** The ground a fill used: the plain bed over the tiles it read, and the tracks it followed (phase 8d). */
interface Bed {
  readonly region: TerrainPuddleRegion;
  readonly terrain: TerrainSource;
  readonly height: (x: number, z: number) => number | null;
  readonly regionalLevels: number;
  readonly roadGround: RoadGround | undefined;
  /** Grid halvings it followed the tracks with; null: outside their window. */
  levels: number | null;
  /** Track bed revision it was filled at. */
  seen: number;
  builtAt: number;
}

interface Placed {
  readonly windNormal: ReturnType<typeof createPuddleWindNormal>;
  readonly id: string;
  actor: WorldActor;
  readonly key: string;
  data: PuddleData;
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshPhysicalNodeMaterial>;
  readonly snowCover: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicNodeMaterial>;
  readonly material: PuddleMaterial;
  readonly wheels: PuddleRippleState;
  result: PuddleResult;
  /** Last requested world-space fill, independent of the mutable actor transform. */
  fillPlacement: PuddlePlacement;
  /** Bumped by every change: a stale fill drops its outcome. */
  revision: number;
  job: { revision: number; level: number; terrain: TerrainSource; steps: Generator<void, TerrainPuddleGeometry> } | null;
  /** The terrain resource it holds, released on the next fill or removal. */
  terrainKey: string | null;
  /** The ground of the last fill to start; null while one reads its terrain. */
  bed: Bed | null;
  busy: (() => void) | null;
  removed: boolean;
  /** The published surface has water, and its deepest point (m): the weather's drop scales by it. */
  water: TerrainPuddleGeometry | null;
  waterTerrain: TerrainSource | null;
  maxDepth: number;
  /** The weather's drop below the filled level now (m), and the fill shown in the status (%, null: not following). */
  drop: number;
  shownFill: number | null;
}

/** The share of the full puddle the weather leaves: 1 when it does not follow, or the world has no World Environment. */
export function puddleWeatherFill(followWeather: boolean | undefined, liveFill: number | null): number {
  if (followWeather === false || liveFill === null || !Number.isFinite(liveFill)) return 1;
  return Math.min(1, Math.max(0, liveFill));
}

function readyMessage(area: number, fill: number | null, visible: boolean): string {
  if (fill !== null && !visible) {
    return `Havza hazır. Hava doluluğu %${fill} olduğu için su görünmüyor. Suyu şimdi görmek için Follow Weather'ı kapatın.`;
  }
  return `${area.toFixed(2)} m² · Hazır.${fill === null ? "" : ` Hava doluluğu %${fill}.`}`;
}

function appearanceOf(data: PuddleData): PuddleAppearance {
  return {
    color: data.color, opacity: data.opacity, roughness: data.roughness, reflectionStrength: data.reflectionStrength,
    planarReflectionStrength: data.planarReflectionStrength, mudDensity: data.mudDensity, mudColor: data.mudColor,
  };
}

/** The seed and level: the component's world position. */
function placement(ctx: RenderBindingContext, actor: WorldActor, key: string): PuddlePlacement {
  const position = new THREE.Vector3().setFromMatrixPosition(componentWorldMatrix(ctx.world, actor, key));
  return { seed: [position.x, position.z], level: position.y };
}

function ceilingOf(tier: "low" | "medium" | "high"): PuddleReflectionCeiling {
  return tier === "low" ? "off" : tier;
}

export default defineRenderBinding({
  feature: "forge.puddle",
  create(ctx) {
    let simulationSeconds = 0;
    const placed = new Map<string, Placed>();
    const reflections = ctx.planarReflections ?? new PuddleReflections(ctx.root, undefined, ctx.cameraViews);
    ctx.world.services.provide(PuddleStatusKey, {
      result: (actor: ActorId, key: string) => placed.get(`${actor}/${key}`)?.result,
    });
    const puddlesOf = (actor: WorldActor) =>
      Object.entries(actor.components).filter(([, component]) => parseComponentTypeTag(component.type)?.name === Puddle.name);

    const settle = (entry: Placed, result: PuddleResult): void => {
      entry.result = result;
      entry.busy?.();
      entry.busy = null;
    };

    /** The first terrain whose grid holds the seed; the others it loaded are given back. */
    const findTerrain = async (seed: readonly [number, number]): Promise<{ terrain: TerrainData; key: string; source: TerrainSource } | null> => {
      for (const { actor, key, component } of ctx.world.componentsOf("forge.terrain")) {
        const guid = (component as { data?: string | null }).data;
        if (!guid) continue;
        let terrain: TerrainData;
        try {
          terrain = await ctx.resources.terrain(guid);
        } catch {
          continue;
        }
        if (terrainContainsSeed(terrain.def, seed)) return { terrain, key: resourceKey.terrain(guid), source: { actor: actor.id, component: key } };
        ctx.resources.release(resourceKey.terrain(guid));
      }
      return null;
    };

    const readTiles = async (terrain: TerrainData, keys: readonly string[]): Promise<Map<string, TerrainTileData>> => {
      const tiles = new Map<string, TerrainTileData>();
      if (terrain.tiles) {
        for (const key of keys) {
          const tile = terrain.tiles.get(key);
          if (tile) tiles.set(key, tile);
        }
        return tiles;
      }
      const reader = terrain.openTiles();
      const abort = new AbortController();
      try {
        await Promise.all(keys.map(async (key) => tiles.set(key, await ctx.resources.track(reader.read(key, abort.signal)))));
      } finally {
        abort.abort();
        reader.dispose();
      }
      return tiles;
    };

    const trackDetail = () => ctx.quality().terrainTrackDetailLevels;

    /** Fill steps over the bed as the tracks draw it now; records what they followed. */
    const bedSteps = (bed: Bed) => {
      const drawn = ctx.world.services.get(TerrainTrackTexelsKey)?.captureBed() ?? null;
      const levels = drawn ? puddleTrackLevels(bed.region, drawn.window, trackDetail()) : null;
      bed.levels = levels;
      bed.seen = drawn?.revision ?? 0;
      bed.builtAt = performance.now();
      const region = { ...bed.region, cellSize: bed.region.cellSize / 2 ** Math.max(bed.regionalLevels, levels ?? 0) };
      if (levels === null || !drawn) return terrainPuddleSteps(region, bed.height);
      return terrainPuddleSteps(region, (x, z) => {
        const height = bed.height(x, z);
        return height === null ? null : height + drawn.offsetAt(x, z);
      });
    };

    /** A settled puddle whose ground the tracks changed fills again from the tiles it holds. */
    const followTracks = (entry: Placed): void => {
      const texels = ctx.world.services.get(TerrainTrackTexelsKey);
      const bed = entry.bed;
      if (!texels || !bed || entry.job || entry.result.status === "loading") return;
      const change = texels.bedChangesSince(bed.seen);
      const levels = puddleTrackLevels(bed.region, texels.window(), trackDetail());
      if (change === undefined && levels === bed.levels) return;
      if (change && !puddleRegionTouches(change, bed.region) && levels === bed.levels) {
        bed.seen = texels.bedRevision;
        return;
      }
      if (performance.now() - bed.builtAt < BED_REFILL_MS) return;
      entry.revision += 1;
      entry.job = { revision: entry.revision, level: bed.region.level, terrain: bed.terrain, steps: bedSteps(bed) };
    };

    /** Starts a fill for the entry as it is now. */
    const fill = (entry: Placed, location: PuddlePlacement): void => {
      entry.fillPlacement = location;
      entry.revision += 1;
      const revision = entry.revision;
      entry.job = null;
      entry.busy ??= ctx.resources.busy();
      entry.result = { status: "loading", area: entry.result.area, message: MESSAGES.loading };
      const { seed, level } = location;
      const previousTerrain = entry.terrainKey;
      entry.terrainKey = null;
      entry.bed = null;
      void (async () => {
        const found = await findTerrain(seed).finally(() => {
          if (previousTerrain) ctx.resources.release(previousTerrain);
        });
        if (entry.removed || revision !== entry.revision) {
          if (found) ctx.resources.release(found.key);
          return;
        }
        if (!found) {
          settle(entry, { status: "no-terrain", area: 0, message: MESSAGES["no-terrain"] });
          return;
        }
        entry.terrainKey = found.key;
        const { def } = found.terrain;
        const size = Math.min(Math.max(entry.data.size, 2 * def.spacing), puddleMaxSize(def));
        const region = puddleRegionAroundSeed(def, seed, size, level);
        const tiles = await readTiles(found.terrain, puddleBedTileKeys(def, region));
        if (entry.removed || revision !== entry.revision) return;
        const surface = terrainSurface(ctx.scene, found.source.actor);
        const ground = surface ? surface.roadGround() : found.terrain.roadSurface?.ground;
        const regions = roadRegions(def, ground);
        entry.bed = { region, terrain: found.source, height: puddleBedHeight(def, tiles, regions), roadGround: ground,
          regionalLevels: puddleRegionalLevels(region, regions), levels: null, seen: 0, builtAt: 0 };
        entry.job = { revision, level, terrain: found.source, steps: bedSteps(entry.bed) };
      })().catch((error: unknown) => {
        if (entry.removed || revision !== entry.revision) return;
        settle(entry, { status: "error", area: 0, message: error instanceof Error ? error.message : String(error) });
      });
    };

    /** The live standing water (0..1) of the World Environment; null without one. */
    const liveFill = (): number | null => ctx.world.services.get(WorldEnvironmentKey)?.controller.current()?.surface.puddleFill ?? null;

    ctx.world.services.provide(PuddleSurfaceLevelKey, (x, z) => {
      const fill = liveFill();
      let level: number | null = null;
      for (const entry of placed.values()) {
        if (!entry.water) continue;
        const drop = (1 - puddleWeatherFill(entry.data.followWeather, fill)) * entry.maxDepth;
        if (drop >= entry.maxDepth - 1e-4) continue;
        const hit = samplePuddleWater(entry.water, x, z, drop);
        if (hit && (level === null || hit.level > level)) level = hit.level;
      }
      return level;
    });

    /** Lowers the water by the weather's fill; `force` after a new surface. Uniforms and the capture plane only. */
    const applyWeather = (entry: Placed, force = false, live = liveFill()): void => {
      const fill = puddleWeatherFill(entry.data.followWeather, live);
      const drop = (1 - fill) * entry.maxDepth;
      const moved = force || Math.abs(drop - entry.drop) > 1e-4;
      if (moved) {
        entry.drop = drop;
        entry.material.setWaterDrop(drop);
        reflections.setDrop(entry.mesh, drop);
      }
      const wasVisible = entry.mesh.visible;
      entry.mesh.visible = entry.water !== null && drop < entry.maxDepth - 1e-4;
      const coversSnow = entry.mesh.visible;
      if (coversSnow !== entry.snowCover.visible || (coversSnow && moved)) ctx.precipitationCover?.invalidate();
      entry.snowCover.visible = coversSnow;
      const shown = entry.data.followWeather === false || live === null ? null : Math.round(fill * 100);
      if (shown !== entry.shownFill || wasVisible !== entry.mesh.visible) {
        entry.shownFill = shown;
        if (entry.result.status === "ready") {
          entry.result = { ...entry.result, message: readyMessage(entry.result.area, shown, entry.mesh.visible) };
        }
      }
    };

    /** Takes a finished fill: a new surface, a cleared one, or the old one kept. */
    const publish = (entry: Placed, level: number, terrain: TerrainSource, data: TerrainPuddleGeometry): void => {
      if (data.status === "ready" || data.status === "dry") {
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute("position", new THREE.Float32BufferAttribute(data.positions, 3));
        geometry.setAttribute("puddleDepth", new THREE.Float32BufferAttribute(data.depths, 1));
        if (data.positions.length) {
          geometry.computeVertexNormals();
          geometry.computeBoundingSphere();
          geometry.computeBoundingBox();
        }
        entry.mesh.geometry.dispose();
        entry.mesh.geometry = geometry;
        entry.snowCover.geometry = geometry;
        entry.water = data.positions.length > 0 ? data : null;
        entry.waterTerrain = entry.water ? terrain : null;
        let deepest = 0;
        for (const depth of data.depths) deepest = Math.max(deepest, depth);
        entry.maxDepth = deepest;
        entry.drop = -1;
      }
      reflections.set(entry.mesh, entry.material, {
        level, mode: entry.data.reflectionMode, quality: entry.data.reflectionQuality, planarStrength: entry.data.planarReflectionStrength,
      });
      applyWeather(entry, true);
      const message = data.status === "ready" ? readyMessage(data.area, entry.shownFill, entry.mesh.visible) : MESSAGES[data.status];
      settle(entry, { status: data.status, area: data.area, message });
    };

    const add = (actor: WorldActor, key: string, data: PuddleData): void => {
      const cover = ctx.precipitationCover;
      const material = createPuddleMaterial(appearanceOf(data), cover ? (position) => cover.coverAt(position) : undefined);
      const mesh = new THREE.Mesh(new THREE.BufferGeometry(), material.material);
      mesh.name = `${actor.name}/${key}`;
      mesh.visible = false;
      mesh.renderOrder = 1;
      mesh.userData.framing = false;
      tagSceneSource(mesh, "water");
      tagActorObject(mesh, actor.id);
      ctx.root.add(mesh);
      const snowCover = new THREE.Mesh(mesh.geometry, material.snowCover);
      snowCover.userData.framing = false;
      snowCover.layers.set(COVER_LAYER);
      snowCover.visible = false;
      ctx.root.add(snowCover);
      const entry: Placed = {
        windNormal: createPuddleWindNormal(ctx.resources, (texture) => material.setWindNormal(texture)),
        id: `${actor.id}/${key}`, actor, key, data, mesh, material, snowCover, wheels: new PuddleRippleState(),
        result: { status: "loading", area: 0, message: MESSAGES.loading },
        fillPlacement: placement(ctx, actor, key),
        revision: 0, job: null, terrainKey: null, bed: null, busy: null, removed: false,
        water: null, waterTerrain: null, maxDepth: 0, drop: -1, shownFill: null,
      };
      placed.set(entry.id, entry);
      entry.windNormal.update(puddleWindNormal(ctx.resources, data.windRipplesEnabled, data.windNormal));
      fill(entry, entry.fillPlacement);
    };

    const remove = (id: string): void => {
      const entry = placed.get(id);
      if (!entry) return;
      placed.delete(id);
      entry.removed = true;
      entry.job = null;
      reflections.remove(entry.mesh);
      entry.mesh.removeFromParent();
      if (entry.snowCover.visible) ctx.precipitationCover?.invalidate();
      entry.snowCover.removeFromParent();
      entry.mesh.geometry.dispose();
      entry.windNormal.dispose();
      entry.material.dispose();
      if (entry.terrainKey) ctx.resources.release(entry.terrainKey);
      entry.busy?.();
      entry.busy = null;
    };

    const updateWheelRipples = (dt: number, quality: "low" | "medium" | "high"): void => {
      const vehicleService = ctx.world.services.get(VehicleServiceKey);
      const residency = ctx.world.services.get(TerrainResidencyKey);
      const active: { entry: Placed; water: TerrainPuddleGeometry; contacts: LakeWheelContact[] }[] = [];
      const enabled = [...placed.values()].filter((entry) => {
        if (entry.mesh.visible && entry.water && entry.waterTerrain && entry.data.wheelRipplesEnabled && entry.data.wheelRippleStrength > 0) return true;
        entry.wheels.clear();
        if (entry.material.wheelRippleCount > 0) entry.material.setWheelRipples([], entry.data, []);
        return false;
      });
      const vehicles = dt > 0 && vehicleService && residency && enabled.length > 0
        ? ctx.world.componentsOf("forge.vehicle").flatMap(({ actor }) => {
          const state = vehicleService.state(actor.id);
          return state ? [{ id: actor.id, state, definition: vehicleService.definition(actor.id) }] : [];
        }) : [];
      for (const entry of enabled) {
        const { water, waterTerrain, drop } = entry;
        if (!water || !waterTerrain) continue;
        const ownsGround = (id: string) => residency?.ownsCollider(waterTerrain.actor, waterTerrain.component, id) ?? false;
        const contacts: LakeWheelContact[] = [];
        for (const { id, state, definition } of vehicles) {
          for (let index = 0; index < state.wheels.length && contacts.length < PUDDLE_MAX_WHEEL_CONTACTS; index += 1) {
            const wheel = state.wheels[index]!;
            const contact = puddleWheelContact(`${id}/${index}`, wheel, vehicleWheelWidth(definition?.wheels[index] ?? wheel),
              state.forwardSpeed, water, drop, ownsGround);
            if (contact) contacts.push(contact);
          }
          if (contacts.length >= PUDDLE_MAX_WHEEL_CONTACTS) break;
        }
        if (contacts.length > 0 || entry.wheels.active) active.push({ entry, water, contacts });
        else if (dt > 0) entry.wheels.clear();
      }
      const limit = Math.min(PUDDLE_MAX_RIPPLES, quality === "low" ? 4 : quality === "medium" ? 8 : 12,
        Math.floor(PUDDLE_TOTAL_RIPPLES / Math.max(1, active.length)));
      for (const { entry, water, contacts } of active) {
        const { ripples, stops } = entry.wheels.advance(dt, contacts, entry.data, limit, water, entry.drop);
        entry.material.setWheelRipples(ripples, entry.data, stops);
      }
    };

    return {
      actorsAdded(actors) {
        for (const actor of actors) for (const [key, component] of puddlesOf(actor)) add(actor, key, component as unknown as PuddleData);
      },
      actorsRemoved(actors) {
        for (const actor of actors) for (const [key] of puddlesOf(actor)) remove(`${actor.id}/${key}`);
      },
      actorsChanged(changes) {
        for (const { actor, previous } of changes) {
          const keys = new Set(puddlesOf(actor).map(([key]) => key));
          for (const [key] of puddlesOf(previous)) if (!keys.has(key)) remove(`${actor.id}/${key}`);
          for (const [key, component] of puddlesOf(actor)) {
            const entry = placed.get(`${actor.id}/${key}`);
            const data = component as unknown as PuddleData;
            if (!entry) {
              add(actor, key, data);
              continue;
            }
            const before = entry.fillPlacement;
            entry.actor = actor;
            const after = placement(ctx, actor, key);
            const moved = before.seed[0] !== after.seed[0] || before.seed[1] !== after.seed[1] || before.level !== after.level;
            const resized = data.size !== entry.data.size;
            entry.data = data;
            entry.material.setAppearance(appearanceOf(data));
            entry.windNormal.update(puddleWindNormal(ctx.resources, data.windRipplesEnabled, data.windNormal));
            if (moved || resized) {
              entry.wheels.clear();
              entry.material.setWheelRipples([], data, []);
              fill(entry, after);
            } else if (entry.result.status === "ready") {
              reflections.set(entry.mesh, entry.material, {
                level: after.level, mode: data.reflectionMode, quality: data.reflectionQuality, planarStrength: data.planarReflectionStrength,
              });
            }
          }
        }
      },
      sync(frame) {
        const dt = Number.isFinite(frame.dt) && frame.dt > 0 ? frame.dt : 0;
        simulationSeconds += dt;
        const wind = resolveWorldWind(ctx.world);
        const live = liveFill();
        // Rain rings (plan phase W6): the world's surface input (rain, clock, settings); none without a World Environment.
        const surface = ctx.surfaceWeather?.input ?? null;
        const ripples = surface ? { rain: surface.rain ?? 0, seconds: surface.seconds ?? 0, settings: surface.settings } : null;
        for (const entry of placed.values()) {
          const bed = entry.bed;
          const terrain = bed && terrainSurface(ctx.scene, bed.terrain.actor);
          if (bed && terrain && terrain.roadGround() !== bed.roadGround) fill(entry, entry.fillPlacement);
          followTracks(entry);
          applyWeather(entry, false, live);
          entry.material.updateRipples(ripples);
          const { seed } = placement(ctx, entry.actor, entry.key);
          entry.material.updateWind(wind, simulationSeconds, entry.data, seed[0], seed[1]);
        }
        // Fills in slices: SLICE_MS a frame over every pending puddle.
        const started = performance.now();
        for (const entry of placed.values()) {
          const job = entry.job;
          if (!job) continue;
          try {
            let step = job.steps.next();
            while (!step.done && performance.now() - started < SLICE_MS) step = job.steps.next();
            if (step.done) {
              entry.job = null;
              if (job.revision === entry.revision) publish(entry, job.level, job.terrain, step.value);
            }
          } catch (error) {
            entry.job = null;
            settle(entry, { status: "error", area: entry.result.area, message: error instanceof Error ? error.message : String(error) });
          }
          if (performance.now() - started >= SLICE_MS) break;
        }
        updateWheelRipples(dt, ctx.quality().terrainWaterQuality);
        if (!ctx.planarReflections) {
          reflections.setCeiling(ceilingOf(ctx.quality().terrainWaterQuality));
          if (frame.camera) reflections.update(frame.camera);
        }
      },
      dispose() {
        for (const id of [...placed.keys()]) remove(id);
        if (!ctx.planarReflections) reflections.dispose();
      },
    };
  },
});

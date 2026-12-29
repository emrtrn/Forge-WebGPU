import { BufferAttribute, BufferGeometry, Float32BufferAttribute, Mesh, Vector3, type Node, type Texture } from "three/webgpu";
import { length, max, select, uniform } from "three/tsl";
import { NOT_FRAMED } from "../../render/viewer/levelViewer.ts";
import { normalizeJsonAsset, parseComponentTypeTag, type ActorId, type WorldActor } from "../../core/index.ts";
import { TerrainEditingKey } from "../../engine/terrain/terrainEditing.ts";
import { PhysicsRuntimeKey } from "../../engine/physics/physicsService.ts";
import { VehicleServiceKey } from "../../engine/physics/vehicle/worldVehicle.ts";
import { vehicleWheelWidth } from "../../engine/physics/surface/sinkage.ts";
import { snowCoversTerrain } from "../../engine/environment/surfaceResponse.ts";
import { LAKE_ICE_STILL, lakeIceAmount } from "../../engine/water/lakeIce.ts";
import { lakePlacement, LAKE_LIMITS } from "../../engine/water/lakePlacement.ts";
import { lakeWaveParameters, type LakeWaveParameters } from "../../engine/water/lakeWaves.ts";
import { LAKE_MAX_RIPPLES, LakeRippleState, LakeSurfaceQuery, lakeWheelContact, type LakeWheelContact } from "../../engine/water/lakeInteraction.ts";
import { waterWheelContact, WaterWheelFoamState, type WheelWaterSample } from "../../engine/water/waterWheelInteraction.ts";
import { resolveWorldWind } from "../../engine/environment/worldWind.ts";
import { WaterSurfaceLevelKey } from "../../engine/water/waterSurfaceQueries.ts";
import { OCEAN_LIMITS } from "../../engine/water/oceanBudget.ts";
import { prepareOceanCoverage, sampleOceanCoverage, type OceanCoverage, type OceanInlet } from "../../engine/water/oceanCoverage.ts";
import { oceanShoreSteps } from "../../engine/water/oceanShore.ts";
import { prepareRiverShape, riverTiles, sourceSplines } from "../../engine/water/riverShapeBuild.ts";
import { riverFoamState } from "../../engine/water/riverFoam.ts";
import { riverCalm } from "../../engine/water/riverCalm.ts";
import { riverObstacles } from "../../engine/water/riverObstacles.ts";
import { createRiverCurrentMap } from "../../render/water/riverCurrentMap.ts";
import { loadRiverFoamPattern } from "../../render/water/riverFoamNodes.ts";
import { createRiverRippleTile } from "../../render/water/riverRippleNodes.ts";
import { RiverSurfaceQuery } from "../../engine/water/riverSurface.ts";
import { buildLakeGeometry, prepareLakeSnapshot } from "../../engine/water/terrainLakeWater.ts";
import { lakeShapes, type LakeShape } from "../../engine/water/ecosystem/lakeShapes.ts";
import { riverShapes, type RiverShape } from "../../engine/water/ecosystem/riverShapes.ts";
import { RIVER_HABITAT_REACH } from "../../engine/water/ecosystem/riverHabitat.ts";
import { lakeFieldInput } from "../../engine/water/ecosystem/lakeEcosystemPlacement.ts";
import { CooperativeWork } from "../../engine/work/cooperativeWork.ts";
import { tagActorObject } from "../../render/sync/pickTags.ts";
import { resourceKey } from "../../render/resources/resourceCache.ts";
import { STARTER_ICE_DETAIL, STARTER_ICE_SURFACE, TextureNotFoundError } from "../../render/resources/textures.ts";
import { defineRenderBinding } from "../../render/sync/renderBinding.ts";
import { componentWorldMatrix } from "../../render/sync/transforms.ts";
import { createOceanDepth } from "../../render/water/oceanDepth.ts";
import { createLakeIce, type LakeIceTextures } from "../../render/water/lakeIce.ts";
import { createLakeCoverage, type LakeMaterialOptions } from "../../render/water/lakeMaterial.ts";
import { createWaterSceneColor } from "../../render/water/waterSceneColor.ts";
import { createWaterSceneDepth } from "../../render/water/waterSceneDepth.ts";
import { prepareOceanGrid } from "../../render/water/oceanGrid.ts";
import { prepareOceanSimulation } from "../../render/water/oceanSimulation.ts";
import { createReflectiveSurfaces } from "../../render/water/reflectiveSurfaces.ts";
import { prepareLakeShoreWetness, prepareRiverShoreWetness } from "../../render/water/shoreWetness.ts";
import type { RiverGround } from "../../engine/terrain/riverGround.ts";
import { terrainSurface } from "../../render/sync/terrainSurfaces.ts";
import { findWaterTerrain, readWaterBed } from "../../render/water/terrainWaterSource.ts";
import { WaterDataPool, type TerrainWaterAtlas } from "../../render/water/terrainWaterAtlas.ts";
import { prepareLocalWaterEffect, type TerrainWaterEffect } from "../../render/water/terrainWaterEffects.ts";
import { lakeSnowLine, riverSnowLine } from "../../render/materials/waterLineSnow.ts";
import { airColor } from "../../render/materials/airColor.ts";
import { createRiverFallSpray } from "../../render/water/riverFallSpray.ts";
import type { RiverMaterialOptions } from "../../render/water/riverMaterial.ts";
import { createWaterMaterial, loadWaterFoamTexture } from "../../render/water/waterMaterial.ts";
import { OCEAN_SWASH_WIDTH } from "../../engine/water/shoreSwash.ts";
import { createLakeShoreMotion, createOceanShoreMotion, swashGround, type ShoreMotion } from "../../render/water/shoreSwash.ts";
import type { UnderwaterSample } from "../../render/water/underwaterView.ts";
import {
  Lake, MirrorPlane, Ocean, ReflectiveSurface, River, RIVER_WATER_LOOKS, RiverEcosystem, RiverEcosystemProfileAssetType, WaterStatusKey,
  type LakeData, type OceanData, type RiverData, type RiverEcosystemData, type RiverWaterPreset,
} from "./schema.ts";

type AuthoredWater =
  | { readonly kind: "ocean"; readonly data: OceanData }
  | { readonly kind: "lake"; readonly data: LakeData }
  | { readonly kind: "river"; readonly data: RiverData };

interface OceanView {
  readonly coverage: OceanCoverage;
  readonly depth: ReturnType<typeof createOceanDepth>;
  simulation: Awaited<ReturnType<typeof prepareOceanSimulation>> | null;
  simulatedAt: number;
  quality: "low" | "medium" | "high" | null;
  next: { readonly quality: "low" | "medium" | "high"; readonly controller: AbortController } | null;
}

interface Surface {
  readonly mesh: Mesh<BufferGeometry, ReturnType<typeof createWaterMaterial>["material"]>;
  readonly terrain: ActorId;
  readonly authored: AuthoredWater;
  readonly ocean?: OceanView;
  readonly inlet?: { spline: string; reach: OceanInlet; endY: number };
  readonly sample: (x: number, z: number) => (WheelWaterSample & { depth: number }) | null;
  readonly wheels: WaterWheelFoamState | null;
  readonly wheelRipples: LakeRippleState | null;
  readonly lakeRipples?: { readonly query: LakeSurfaceQuery; readonly waves: LakeWaveParameters };
  readonly effect?: TerrainWaterEffect & { dispose?: () => void };
  readonly releaseTextures?: () => void;
  /** A lake's shape for its ecosystem (PLE-01); published when the surface goes live. */
  readonly lakeShape?: Omit<LakeShape, "version">;
  /** A river's shape for its ecosystem (PRE-13a); published the same way. */
  readonly riverShape?: Omit<RiverShape, "version">;
  readonly current?: ReturnType<typeof createRiverCurrentMap>;
  /** The lake's or ocean's shore motion (PLE-11), shared by its material and its terrain effect. */
  readonly shore?: ShoreMotion;
  /** Waterfalls on a river (engine/water/riverFalls.ts). */
  readonly falls?: number;
  /** Their loose water and mist, in the late layer. */
  readonly spray?: ReturnType<typeof createRiverFallSpray>;
  /** The preset a river's water took its look from. */
  readonly water?: RiverWaterPreset;
  /** The shape version this surface published; released surfaces remove only their own. */
  published?: number;
  material: ReturnType<typeof createWaterMaterial>;
}

interface Entry {
  readonly key: string;
  actor: WorldActor;
  authored: AuthoredWater;
  status: string;
  pending: AbortController | null;
  surface: Surface | null;
  revision: number | null;
  /** A river's saved bed detail its water was cut on. */
  bed?: RiverGround | undefined;
  signature: string;
}

function waterComponents(actor: WorldActor): [string, AuthoredWater][] {
  const result: [string, AuthoredWater][] = [];
  for (const [key, component] of Object.entries(actor.components)) {
    switch (parseComponentTypeTag(component.type)?.name) {
      case Ocean.name: result.push([key, { kind: "ocean", data: component as unknown as OceanData }]); break;
      case Lake.name: result.push([key, { kind: "lake", data: component as unknown as LakeData }]); break;
      case River.name: result.push([key, { kind: "river", data: component as unknown as RiverData }]); break;
    }
  }
  return result;
}

/** The profile an Auto river takes its water from: the main one, reaches do not change it. */
function ecosystemProfile(actor: WorldActor): string | null {
  for (const component of Object.values(actor.components)) {
    if (parseComponentTypeTag(component.type)?.name === RiverEcosystem.name) return (component as unknown as RiverEcosystemData).profile;
  }
  return null;
}

function surfaceGeometry(positions: ArrayLike<number>, depths: ArrayLike<number>, indices: ArrayLike<number>) {
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
  geometry.setAttribute("waterDepth", new Float32BufferAttribute(depths, 1));
  geometry.setIndex(Array.from(indices));
  geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return geometry;
}

const NO_INLET = { start: [0, 0], end: [1, 0], width: 1, active: false } satisfies OceanInlet;
const LIMIT_REACHED = "Bu su türü sahne sınırına ulaştı.";

export default defineRenderBinding({
  feature: "forge.water",
  create(ctx) {
    const entries = new Map<string, Entry>();
    // Each published body changes the terrain shader. Let Play draw the
    // assembled surface once, while simulation and streaming keep ticking.
    const building = new Set<AbortSignal>();
    let seconds = 0;
    let preview = true;
    let foamTexture: Texture | null = null;
    let rippleTile: Texture | null = null;
    let riverFoamPattern: Texture | null = null;
    let sceneColor: ReturnType<typeof createWaterSceneColor> | null = null;
    let sceneDepth: ReturnType<typeof createWaterSceneDepth> | null = null;
    const opaqueDepth = () => sceneDepth ??= createWaterSceneDepth(ctx.computeRenderer?.reversedDepthBuffer ?? true);
    // Every body's data for the terrain in one texture: one binding however many lakes, rivers and oceans.
    const pool = ctx.terrainWaterEffects?.pool ?? new WaterDataPool();
    const editing = () => ctx.world.services.get(TerrainEditingKey);
    const position = (entry: Entry) => new Vector3().setFromMatrixPosition(componentWorldMatrix(ctx.world, entry.actor, entry.key));
    const keyOf = (actor: ActorId, key: string) => `${actor}/${key}`;
    const reflections = ctx.planarReflections;
    const mirrors = createReflectiveSurfaces(ctx, MirrorPlane.name, ReflectiveSurface.name);
    const shapes = lakeShapes(ctx.world.services);
    const rivers = riverShapes(ctx.world.services);
    ctx.world.services.provide(WaterSurfaceLevelKey, (x, z) => {
      let level: number | null = null;
      for (const { surface } of entries.values()) {
        const hit = surface?.sample(x, z);
        if (hit && hit.depth > 0 && (level === null || hit.level > level)) level = hit.level;
      }
      return level;
    });
    ctx.world.services.provide(WaterStatusKey, {
      get: (actor, key) => entries.get(keyOf(actor, key))?.status,
      riverWater: (actor, key) => entries.get(keyOf(actor, key))?.surface?.water,
      ...(import.meta.env.DEV ? { preview(enabled: boolean) {
        preview = enabled;
        if (ctx.terrainWaterEffects) ctx.terrainWaterEffects.enabled.value = enabled;
      } } : {}),
    });

    function iceAmount(data: LakeData): number {
      const weather = ctx.surfaceWeather?.input;
      const depth = weather && snowCoversTerrain(weather.state.snowCoverage, weather.settings.snowSpread) ? weather.state.snowDepth : 0;
      return lakeIceAmount(data.ice.mode, depth, data.ice.fullSnowDepth);
    }

    /** The starter pack's ice textures, held once per lake; without both (no starter pack) the ice is plain. */
    async function acquireIceTextures(): Promise<{ textures: LakeIceTextures | null; release(): void }> {
      const guids = [STARTER_ICE_DETAIL, STARTER_ICE_SURFACE].filter((guid) => ctx.resources.hasTexture?.(guid) !== false);
      const release = () => { for (const guid of guids) ctx.resources.release(resourceKey.texture(guid, "linear")); };
      const [detail, surface] = await Promise.all(guids.map((guid) => ctx.resources.texture(guid, "linear").catch((error: unknown) => {
        if (!(error instanceof TextureNotFoundError)) console.warn("forge render: lake ice", error);
        return null;
      })));
      return { textures: guids.length === 2 && detail && surface ? { detail, surface } : null, release };
    }

    function makeMaterial(authored: AuthoredWater, ocean?: OceanView, inland: { lake?: LakeMaterialOptions; river?: RiverMaterialOptions } = {}, shore?: ShoreMotion, falls = 0) {
      sceneColor ??= createWaterSceneColor();
      return createWaterMaterial({
        ...(shore ? { shore } : {}),
        appearance: authored.data,
        sceneColor: sceneColor.capture,
        ...(ocean && authored.kind === "ocean" ? {
          ocean: ocean.depth, oceanWaves: authored.data.waves, oceanSun: uniform(ctx.lighting.sunDirection),
          oceanSceneDepth: opaqueDepth(), cascades: ocean.simulation?.textures ?? [],
        } : {}),
        ...inland,
        waveHeight: authored.kind === "ocean" ? Math.min(authored.data.waves.windSpeed / 22, 1) : 0,
        ...(authored.kind !== "ocean" && authored.data.reflectionMode === "ssr" ? { ssr: { sceneDepth: opaqueDepth(), quality: authored.data.reflectionQuality } } : {}),
        ...(authored.kind === "river" && falls > 0 ? { falls: authored.data.waterfalls } : {}),
        foamTexture: foamTexture ??= loadWaterFoamTexture(),
        // Not on the ocean: its fragment stage is at WebGPU's 16 sampled-texture limit, and the cover's two
        // depth cascades (rain ripples under roofs) would push it past and fail the pipeline.
        ...(ctx.precipitationCover && authored.kind !== "ocean" ? { sheltered: (point) => ctx.precipitationCover!.coverAt(point) } : {}),
      });
    }

    function registerReflection(surface: Surface) {
      if (surface.authored.kind === "river") return;
      const { data } = surface.authored;
      reflections?.set(surface.mesh, surface.material, {
        level: surface.mesh.position.y, mode: data.reflectionMode === "planar" ? "planar" : "environment",
        quality: data.reflectionQuality,
        // The ice has its own live reflection strength even when open water reflects nothing.
        planarStrength: surface.authored.kind === "lake" ? 1 : data.reflectionStrength, screenRefraction: true,
        captureIntervalMs: data.reflectionRealtime ? 0 : data.reflectionInterval,
        ...(surface.authored.kind === "lake" ? { lake: true } : {}),
        // The ocean spans terrain tiles whose skirts hang below it: clip the capture at the water plane.
        ...(surface.authored.kind === "ocean" ?{ clip: true } : {}),
      });
    }

    function createSurface(entry: Entry, terrain: ActorId, authored: AuthoredWater, geometry: BufferGeometry,
      anchor: readonly [number, number, number], sample: Surface["sample"],
      extra: Pick<Surface, "ocean" | "inlet" | "effect" | "releaseTextures" | "lakeShape" | "riverShape" | "current" | "lakeRipples" | "shore" | "falls" | "spray" | "water"> = {}, inland?: Parameters<typeof makeMaterial>[2]): Surface {
      const material = makeMaterial(authored, extra.ocean, inland, extra.shore, extra.falls);
      const mesh = new Mesh(geometry, material.material);
      mesh.name = `${authored.kind}/${entry.actor.name}`;
      mesh.position.set(...anchor);
      mesh.receiveShadow = true;
      mesh.frustumCulled = !extra.ocean;
      // The ocean's grid follows the camera and spans kilometres: it must not set the editor's first framing.
      if (extra.ocean) mesh.userData[NOT_FRAMED] = false;
      tagActorObject(mesh, entry.actor.id);
      return {
        terrain, authored, mesh, material, sample,
        wheels: authored.kind === "ocean" ? null : new WaterWheelFoamState(),
        wheelRipples: authored.kind === "river" ? null : new LakeRippleState(),
        ...extra,
      };
    }

    function releaseSurface(surface: Surface) {
      const lake = surface.lakeShape?.lake;
      if (lake && surface.published !== undefined && shapes.get(lake)?.version === surface.published) shapes.remove(lake);
      const river = surface.riverShape?.river;
      if (river && surface.published !== undefined && rivers.get(river)?.version === surface.published) rivers.remove(river);
      reflections?.remove(surface.mesh);
      surface.mesh.removeFromParent();
      surface.mesh.geometry.dispose();
      surface.material.dispose();
      surface.releaseTextures?.();
      surface.spray?.dispose();
      surface.current?.dispose();
      surface.effect?.dispose?.();
      surface.ocean?.next?.controller.abort();
      surface.ocean?.simulation?.dispose();
      surface.ocean?.depth.dispose();
    }

    /** An ocean is cut open for this spline's last reach; any other river's water runs on to its banks there too. */
    const isOceanMouth = (spline: string | null): boolean => ctx.world.componentsOf(Ocean.name).some(({ component }) => {
      const { enabled, inlets } = component as unknown as OceanData;
      return enabled && spline !== null && inlets.includes(spline);
    });

    /** Rivers whose mouth an ocean just opened or closed are built again. */
    const updateMouths = (actors: readonly WorldActor[]): void => {
      if (!actors.some((actor) => waterComponents(actor).some(([, { kind }]) => kind === "ocean"))) return;
      for (const { actor, key, authored } of entries.values()) if (authored.kind === "river") reconcile(actor, key, authored);
    };

    function updateInlets() {
      for (const { surface } of entries.values()) {
        if (!surface?.ocean || surface.authored.kind !== "ocean") continue;
        const { ocean, terrain } = surface;
        const inlets = surface.authored.data.inlets.map((spline) => {
          for (const river of entries.values()) {
            const inlet = river.surface?.inlet;
            if (river.surface?.terrain === terrain && inlet?.spline === spline
              && Math.abs(inlet.endY - ocean.coverage.body.surfaceLevel) <= 0.002) return inlet.reach;
          }
          return NO_INLET;
        });
        ocean.depth.setInlets(inlets);
      }
    }

    /** The preset a river draws with; null for Custom. A profile that cannot be read is reported by its ecosystem. */
    async function riverPreset(actor: WorldActor, { waterPreset }: RiverData): Promise<RiverWaterPreset | null> {
      if (waterPreset !== "auto") return waterPreset === "custom" ? null : waterPreset;
      const profile = ecosystemProfile(actor);
      if (!profile) return "naturalRiver";
      try {
        const read = normalizeJsonAsset(RiverEcosystemProfileAssetType, await ctx.resources.json(profile), { strict: false }).value;
        return read?.waterPreset ?? "naturalRiver";
      } catch { return "naturalRiver"; }
      finally { ctx.resources.release(resourceKey.json(profile)); }
    }

    async function warmSurface(surface: Surface, signal: AbortSignal) {
      building.delete(signal); // The host pumps its queue after the first draw.
      await ctx.prepare?.([surface.mesh], signal)
        .catch((error: unknown) => console.warn(`forge render: ${surface.authored.kind} warmup failed`, error));
    }

    async function build(entry: Entry, authored: AuthoredWater, at: Vector3, signal: AbortSignal): Promise<Surface | null> {
      const preset = authored.kind === "river" ? await riverPreset(entry.actor, authored.data) : null;
      if (authored.kind === "river" && preset) authored = { kind: "river", data: { ...authored.data, ...RIVER_WATER_LOOKS[preset] } };
      const terrain = await findWaterTerrain(ctx, authored.data.terrain, [at.x, at.z], authored.kind === "river" ? authored.data.spline : null, signal);
      const work = new CooperativeWork({ signal });
      const { def } = terrain;
      try {
        if (authored.kind === "lake") {
          const lake = lakePlacement(def, [at.x, at.z], authored.data.size, at.y);
          const snapshot = await prepareLakeSnapshot({ def, tiles: terrain.resident }, lake, terrain.read, signal);
          const shape = await buildLakeGeometry(snapshot, signal, undefined, work);
          if (shape.status === "dry-seed") return null;
          if (shape.status !== "ready" || !shape.depthSlopes || !shape.freezeOrder || !shape.coverage) throw new Error(shape.message);
          const query = await LakeSurfaceQuery.create(shape, work);
          const snowLine = await work.run("lake-snow-line", lakeSnowLine(shape.coverage, snapshot));
          const sample: Surface["sample"] = (x, z) => {
            const depth = query.depthAt(x, z);
            return depth === null ? null : { depth, level: at.y, normal: [0, 1, 0] };
          };
          const data = authored.data;
          const ice = await acquireIceTextures();
          const connected = shape.coverage;
          const coverage = createLakeCoverage(connected);
          const releaseTextures = () => { coverage.dispose(); ice.release(); };
          let effect: Awaited<ReturnType<typeof prepareLocalWaterEffect>> | undefined;
          try {
            signal.throwIfAborted();
            // The shore wave reads the same field as the wetness band it climbs.
            const wetness = data.shoreWetness && data.shoreWetnessStrength > 0;
            const shore = wetness || data.shoreWaves.enabled ? (atlas: TerrainWaterAtlas) =>
              prepareLakeShoreWetness({ ...shape, coverage: connected }, (x, z) => query.depthAt(x, z),
                { ...data, shoreWetnessStrength: wetness ? data.shoreWetnessStrength : 0 }, atlas, work) : undefined;
            effect = await prepareLocalWaterEffect([...lake.bounds.min, ...lake.bounds.max],
              Math.min(0.75, def.spacing), sample, data.caustics, work, pool, shore);
            const geometry = surfaceGeometry(shape.positions, shape.depths, shape.indices);
            geometry.setAttribute("waterFreeze", new BufferAttribute(shape.freezeOrder, 1));
            geometry.setAttribute("waterDepthSlope", new Float32BufferAttribute(shape.depthSlopes, 2));
            const waves = lakeWaveParameters({
              surfaceWavesEnabled: data.waveHeight > 0, surfaceWaveHeight: data.waveHeight, surfaceWaveLength: data.waveLength,
              surfaceWavePeriod: data.wavePeriod, surfaceWaveDirection: data.waveDirection, surfaceWaveShoreDepth: data.waveShoreDepth,
            }, shape.position[0], shape.position[2]);
            const motion = createLakeShoreMotion(waves, [shape.position[0], shape.position[2]], data.shoreWaves, data.causticSway);
            const iceState = createLakeIce(data.ice);
            effect = {
              ...effect, snowLine, calm: iceState.calm,
              ...(data.caustics ? { sway: (xz: Node<"vec2">) => motion.sway(xz) } : {}),
              ...(data.shoreWaves.enabled ? { swash: (point: Node<"vec3">, band: Node<"float">) => swashGround(motion, point.xz, band) } : {}),
            };
            const lakeShape: Omit<LakeShape, "version"> = {
              lake: entry.actor.id, terrain: terrain.actor,
              input: lakeFieldInput(connected, shape, snapshot),
              // Floating plants (PLE-04) ride the same waves, anchored where the surface mesh is.
              ...(waves.height > 0 ? { waves: { parameters: waves, origin: [shape.position[0], shape.position[2]] as const } } : {}),
              // Submerged plants (PLE-05) grow no deeper than the bed shows through this water.
              clarity: { absorptionDistance: data.absorptionDistance, bedVisibility: data.bedVisibility },
            };
            const surface = createSurface(entry, terrain.actor, authored, geometry, shape.position, sample,
              { effect, releaseTextures, lakeShape, lakeRipples: { query, waves }, shore: motion },
              { lake: { ...data, iceState, iceTextures: ice.textures, waves, ripples: rippleTile ??= createRiverRippleTile(), coverage, sceneDepth: opaqueDepth() } });
            // A lake outside the initial frustum first draws this base material while the planar variant warms.
            await warmSurface(surface, signal);
            return surface;
          } catch (error) {
            effect?.dispose();
            releaseTextures();
            throw error;
          }
        }

        if (authored.kind === "river") {
          const worldSpline = sourceSplines(def).find((spline) => spline.id === authored.data.spline)!;
          const buildShape = prepareRiverShape(def, worldSpline, authored.data);
          const heightAt = await readWaterBed(terrain, riverTiles(def, worldSpline, authored.data.widthScale), signal, true);
          entry.bed = terrain.ground()?.river;
          const shape = buildShape(isOceanMouth(worldSpline.id), heightAt);
          if (!shape) return null;
          const { ribbon, origin: anchor, inlet } = shape;
          const query = new RiverSurfaceQuery(ribbon.surface, anchor);
          const snowLine = await work.run("river-snow-line", riverSnowLine(query));
          const sample = (x: number, z: number) => query.sampleAt(x, z);
          const geometry = surfaceGeometry(ribbon.positions, ribbon.bedDepths, ribbon.indices);
          const flow = new Float32Array(ribbon.travel.length * 4);
          for (const [i, travel] of ribbon.travel.entries()) {
            flow.set([travel, ribbon.lateralOffsets[i]!, ribbon.flowDirections[i * 2]!, ribbon.flowDirections[i * 2 + 1]!], i * 4);
          }
          geometry.setAttribute("waterFlow", new BufferAttribute(flow, 4));
          const strength = authored.data.calmPockets;
          const pockets = strength > 0 ? riverCalm(ribbon) : undefined;
          const calm = pockets?.some(value => value > 0) ? pockets : undefined;
          if (calm) {
            if (strength < 1) for (let i = 0; i < calm.length; i++) calm[i] = calm[i]! * strength;
            geometry.setAttribute("waterCalm", new BufferAttribute(calm, 1));
          }
          const state = riverFoamState(ribbon, calm);
          geometry.setAttribute("waterFoam", new BufferAttribute(state, 4));
          if (ribbon.falls.length) {
            geometry.setAttribute("waterFall", new Float32BufferAttribute(ribbon.fall, 4));
            geometry.setAttribute("waterPlunge", new Float32BufferAttribute(ribbon.plunge, 1));
          }
          const extra = inlet ? { inlet: {
            spline: worldSpline.id, endY: inlet.b.position[1] + authored.data.surfaceOffset, reach: {
              start: [inlet.a.position[0], inlet.a.position[2]], end: [inlet.b.position[0], inlet.b.position[2]], width: inlet.b.width * authored.data.widthScale,
            } satisfies OceanInlet,
          } } : {};
          const sampleWithFlow: Surface["sample"] = (x, z) => {
            const hit = sample(x, z);
            if (!hit) return null;
            const speed = authored.data.flowSpeed * hit.multiplier;
            return { ...hit, flowX: hit.flowX * speed, flowZ: hit.flowZ * speed };
          };
          const data = authored.data;
          const riverShape: Omit<RiverShape, "version"> = {
            river: entry.actor.id, terrain: terrain.actor, ribbon, origin: anchor,
            waves: { waveHeight: data.waveHeight, flowSpeed: data.flowSpeed },
            clarity: { absorptionDistance: data.absorptionDistance, bedVisibility: data.bedVisibility },
            ...(calm ? { calm } : {}),
            async ground(reading) {
              const source = await findWaterTerrain(ctx, terrain.actor, [at.x, at.z], data.spline, reading);
              try { return await readWaterBed(source, riverTiles(source.def, worldSpline, data.widthScale, RIVER_HABITAT_REACH), reading, true); }
              finally { source.release(); }
            },
          };
          const shore = data.shoreWetness && data.shoreWetnessStrength > 0 ? (atlas: TerrainWaterAtlas) =>
            prepareRiverShoreWetness(query, data, atlas, work) : undefined;
          const current = data.flowSpeed > 0 ? createRiverCurrentMap({ ribbon, origin: anchor, state,
            flowSpeed: data.flowSpeed, bankFoam: data.bankFoam, obstacleFoam: data.obstacleFoam }, query, riverObstacles(ctx.world.services)) : null;
          let effect: Awaited<ReturnType<typeof prepareLocalWaterEffect>> | undefined;
          try {
            effect = await prepareLocalWaterEffect([query.min[0] + anchor[0], query.min[1] + anchor[2], query.max[0] + anchor[0], query.max[1] + anchor[2]],
              Math.min(0.75, def.spacing), sample, data.caustics, work, pool, shore);
            const surface = createSurface(entry, terrain.actor, authored, geometry, anchor, sampleWithFlow,
              { ...extra, effect: { ...effect, snowLine }, riverShape, ...(current ? { current } : {}), falls: ribbon.falls.length, ...(preset ? { water: preset } : {}) },
              { river: { ...data, current, foamPattern: riverFoamPattern ??= loadRiverFoamPattern(), hasFalls: !!ribbon.falls.length, hasCalm: !!calm, ripples: rippleTile ??= createRiverRippleTile(), sceneDepth: opaqueDepth() } });
            // A fall often comes into view all at once: its own shader compiles before the river is drawn.
            if (ribbon.falls.length) await warmSurface(surface, signal);
            // Last: it joins the late layer here, which prepares its shaders.
            return ribbon.falls.length && ctx.late && !signal.aborted ? { ...surface, spray: createRiverFallSpray(ribbon.falls, anchor, foamTexture!, ctx.late) } : surface;
          } catch (error) {
            effect?.dispose();
            geometry.dispose();
            current?.dispose();
            throw error;
          }
        }

        const { data } = authored;
        const nx = def.tilesX * def.tileQuads, nz = def.tilesZ * def.tileQuads;
        if (!data.openEdges.length || new Set(data.openEdges).size !== data.openEdges.length) throw new Error("Ocean requires unique open edges.");
        if (data.inlets.length > 3 || new Set(data.inlets).size !== data.inlets.length) throw new Error("Ocean supports up to three unique River mouths.");
        if (nx * nz > OCEAN_LIMITS.cells || Math.max(nx, nz) > OCEAN_LIMITS.axisCells) throw new Error("Ocean terrain exceeds the native coverage grid limit.");
        const coverage = await prepareOceanCoverage({
          bounds: { min: [def.origin[0], def.origin[2]], max: [def.origin[0] + nx * def.spacing, def.origin[2] + nz * def.spacing] },
          surfaceLevel: at.y, openEdges: data.openEdges, offshoreDepth: data.offshoreDepth, offshorePolicy: data.offshorePolicy, inlets: data.inlets,
        }, def.spacing, await readWaterBed(terrain, def.tiles.map(({ key }) => key), signal), work, data.inlets.map(() => NO_INLET));
        if (coverage.status !== "ready") throw new Error("Ocean için terrain verisi eksik.");
        const shore = await work.run("ocean-shore", oceanShoreSteps(coverage));
        const quality = ctx.computeRenderer ? ctx.quality().terrainWaterQuality : null;
        const geometry = await prepareOceanGrid(work, 64, 9, 0.75);
        const simulation = quality ? await prepareOceanSimulation(quality, data.waves, work).catch((error: unknown) => {
          geometry.dispose(); throw error;
        }) : null;
        const depth = createOceanDepth(coverage, shore, pool);
        const ocean: OceanView = { coverage, depth, simulation, simulatedAt: -1, quality, next: null };
        const motion = createOceanShoreMotion(depth.shoreTravel, data.waves, data.shoreWaves, data.causticSway);
        return createSurface(entry, terrain.actor, authored, geometry, [at.x, at.y, at.z], (x, z) => {
          const hit = sampleOceanCoverage(coverage, x, z);
          return hit.status === "wet" ? { depth: hit.depth, level: at.y, normal: [0, 1, 0] } : null;
        }, { ocean, shore: motion, effect: {
          ocean: true, caustics: data.caustics, sample: (at) => depth.depthAndWet(at),
          depthAt: (x, z) => {
            const hit = sampleOceanCoverage(coverage, x, z);
            return hit.status === "wet" ? hit.depth : 0;
          },
          ...(data.caustics ? { sway: (xz: Node<"vec2">) => motion.sway(xz) } : {}),
          // On the beach the band ends at its height or its width from the water line, as a lake's wetness band.
          ...(data.shoreWaves.enabled ? { swash: (point: Node<"vec3">, band: Node<"float">) => swashGround(motion, point.xz,
            select(band.lessThan(0), band, max(band, depth.shoreReach(point.xz).div(OCEAN_SWASH_WIDTH))),
            { grade: length(depth.bedSample(point.xz).zw), fade: depth.mouthFade(point.xz) }) } : {}),
        } });
      } finally { terrain.release(); }
    }

    function rebuild(entry: Entry) {
      entry.pending?.abort();
      if (!entry.authored.data.enabled) {
        entry.pending = null;
        if (entry.surface) {
          ctx.terrainWaterEffects?.set(entry.surface.terrain, keyOf(entry.actor.id, entry.key), null);
          releaseSurface(entry.surface);
        }
        entry.surface = null;
        entry.status = "Kapalı.";
        updateInlets();
        return;
      }
      const sameKind = [...entries.values()].filter((value) => value.authored.kind === entry.authored.kind && value.authored.data.enabled);
      const limit = entry.authored.kind === "ocean" ? OCEAN_LIMITS.bodies : entry.authored.kind === "lake" ? LAKE_LIMITS.bodies : Infinity;
      if (sameKind.indexOf(entry) >= limit) { entry.status = LIMIT_REACHED; return; }
      const controller = new AbortController();
      entry.pending = controller;
      entry.status = "Su hazırlanıyor…";
      const done = ctx.resources.busy();
      building.add(controller.signal);
      void build(entry, entry.authored, position(entry), controller.signal).then((surface) => {
        if (controller.signal.aborted) {
          if (surface) releaseSurface(surface);
          return;
        }
        const id = keyOf(entry.actor.id, entry.key);
        if (entry.surface) {
          if (entry.surface.terrain !== surface?.terrain) ctx.terrainWaterEffects?.set(entry.surface.terrain, id, null);
          releaseSurface(entry.surface);
        }
        entry.surface = surface;
        entry.status = surface ? surface.falls ? `Hazır. ${surface.falls} şelale.` : "Hazır." : "Su seviyesi kuru.";
        if (surface) {
          if (surface.lakeShape && entry.authored.kind === "lake") {
            const amount = iceAmount(entry.authored.data);
            surface.material.setIce?.(amount, entry.authored.data.ice);
            surface.published = shapes.set({ ...surface.lakeShape, iceAmount: amount }).version;
          }
          if (surface.riverShape) surface.published = rivers.set(surface.riverShape).version;
          ctx.root.add(surface.mesh);
          registerReflection(surface);
          ctx.terrainWaterEffects?.set(surface.terrain, id, surface.effect ?? null);
        }
        updateInlets();
      }).catch((error: unknown) => {
        if (controller.signal.aborted) return;
        entry.status = error instanceof Error ? error.message : String(error);
        console.warn(`forge render: ${entry.authored.kind} water is not drawn`, error);
      }).finally(() => {
        building.delete(controller.signal);
        if (entry.pending === controller) entry.pending = null;
        done();
      });
    }

    function remove(id: string, refill = true) {
      const entry = entries.get(id);
      if (!entry) return;
      entry.pending?.abort();
      if (entry.surface) {
        ctx.terrainWaterEffects?.set(entry.surface.terrain, id, null);
        releaseSurface(entry.surface);
      }
      entries.delete(id);
      updateInlets();
      if (refill) for (const waiting of entries.values()) if (waiting.status === LIMIT_REACHED && waiting.authored.kind === entry.authored.kind) rebuild(waiting);
    }

    function reconcile(actor: WorldActor, key: string, authored: AuthoredWater) {
      const id = keyOf(actor.id, key);
      const entry = entries.get(id) ?? { key, actor, authored, status: "", pending: null, surface: null, revision: null, signature: "" };
      entries.set(id, entry);
      entry.actor = actor;
      entry.authored = authored;
      const at = position(entry);
      const placement = authored.kind === "river" ? {
        // The spray's look is read every frame.
        ...authored, data: { ...authored.data, waterfalls: { ...authored.data.waterfalls, spray: 0, mist: 0, mistSize: 1, sprayBrightness: 1 } },
        mouth: isOceanMouth(authored.data.spline),
        profile: authored.data.waterPreset === "auto" ? ecosystemProfile(actor) : null,
      } : {
        ...authored, data: { ...authored.data, wheelRipples: undefined, ...(authored.kind === "lake" ? { ice: undefined } : {}) },
      };
      const signature = JSON.stringify([at.toArray(), placement]);
      if (entry.signature === signature) return;
      entry.signature = signature;
      rebuild(entry);
    }

    function updateWheelRipples(dt: number, time: number) {
      const active = [...entries.values()].filter(({ surface }) => surface?.wheelRipples);
      if (active.length === 0) return;
      const quality = ctx.quality().terrainWaterQuality;
      const limit = quality === "low" ? 8 : quality === "medium" ? 16 : LAKE_MAX_RIPPLES;
      const service = ctx.world.services.get(VehicleServiceKey);
      const vehicles = service && preview && active.some(({ authored }) => authored.kind !== "river"
        && authored.data.enabled && authored.data.wheelRipples.enabled && authored.data.wheelRipples.strength > 0)
        ? ctx.world.componentsOf("forge.vehicle").flatMap(({ actor }) => {
          const state = service.state(actor.id);
          return state ? [{ id: actor.id, state, definition: service.definition(actor.id) }] : [];
        }) : [];
      for (const { authored, surface } of active) {
        const state = surface?.wheelRipples;
        if (authored.kind === "river" || !surface || !state) continue;
        const { enabled, strength, interval, lifetime } = authored.data.wheelRipples;
        const lake = surface.lakeRipples;
        const amount = authored.kind === "lake" ? iceAmount(authored.data) : 0;
        if (!preview || !authored.data.enabled || !enabled || strength <= 0 || amount >= LAKE_ICE_STILL) { state.clear(); continue; }
        state.setSettings({ wheelRipplesEnabled: enabled, wheelRippleStrength: strength, wheelRippleInterval: interval, wheelRippleLifetime: lifetime });
        state.setLimit(limit);
        const contacts: LakeWheelContact[] = [];
        const motion = lake && lake.waves.height > 0 ? { time, parameters: lake.waves, iceAmount: amount } : undefined;
        for (const vehicle of vehicles) for (const [index, wheel] of vehicle.state.wheels.entries()) {
          const width = vehicleWheelWidth(vehicle.definition?.wheels[index] ?? wheel);
          const id = `${vehicle.id}/${index}`;
          // Ocean's connected coverage supplies the mean plane used by its water queries.
          const contact = lake
            ? lakeWheelContact(id, wheel, width, surface.mesh.position.y, lake.query, motion)
            : waterWheelContact(id, wheel, width, surface.sample);
          if (contact) contacts.push(contact);
        }
        state.advance(dt, contacts);
      }
    }

    let fixedTime = 0;
    const stopWheelRipples = ctx.world.services.get(PhysicsRuntimeKey)?.physics.onFixedStep((dt) => {
      fixedTime += dt;
      updateWheelRipples(dt, fixedTime);
    });

    return {
      actorsAdded(actors) {
        for (const actor of actors) {
          mirrors.set(actor);
          for (const [key, data] of waterComponents(actor)) reconcile(actor, key, data);
        }
        updateMouths(actors);
      },
      actorsRemoved(actors) {
        for (const actor of actors) {
          mirrors.remove(actor);
          for (const [key] of waterComponents(actor)) remove(keyOf(actor.id, key));
        }
        updateMouths(actors);
      },
      actorsChanged(changes) {
        for (const { actor, previous } of changes) {
          mirrors.set(actor, previous);
          const current = new Map(waterComponents(actor));
          for (const [key] of waterComponents(previous)) if (!current.has(key)) remove(keyOf(actor.id, key));
          for (const [key, data] of current) reconcile(actor, key, data);
        }
        updateMouths(changes.flatMap(({ actor, previous }) => [actor, previous]));
      },
      deferFirstDraw: () => building.size > 0,
      isActorReady(actor) { return [...entries.values()].every((entry) => entry.actor.id !== actor || !entry.pending); },
      sync(frame) {
        const { camera, dt } = frame;
        seconds += Math.max(0, dt);
        if (!stopWheelRipples && dt > 0) updateWheelRipples(dt, seconds);
        shapes.tick(frame, seconds);
        if (ctx.terrainWaterEffects) {
          ctx.terrainWaterEffects.time.value = seconds % 628;
          ctx.terrainWaterEffects.sun.value = Math.max(0, ctx.lighting.sunDirection.y);
        }
        const weather = ctx.surfaceWeather?.input;
        const rain = weather ? { rain: weather.rain ?? 0, seconds: weather.seconds ?? 0, settings: weather.settings } : null;
        const quality = ctx.quality().terrainWaterQuality;
        const vehicleService = ctx.world.services.get(VehicleServiceKey);
        const vehicles = vehicleService && dt > 0 && [...entries.values()].some((entry) => entry.surface?.wheels)
          ? ctx.world.componentsOf("forge.vehicle").flatMap(({ actor }) => {
            const state = vehicleService.state(actor.id), definition = vehicleService.definition(actor.id);
            return state && definition ? [{ id: actor.id, state, definition }] : [];
          }) : [];
        let underwater: UnderwaterSample | null = null;
        const eye = camera?.getWorldPosition(new Vector3());
        for (const entry of entries.values()) {
          const owner = entry.authored.data.terrain ?? entry.surface?.terrain;
          const revision = owner ? editing()?.find(owner)?.session.waterRevision ?? null : null;
          if (entry.revision !== revision) { entry.revision = revision; rebuild(entry); }
          const surface = entry.surface;
          if (!surface) continue;
          if (eye) surface.current?.update(eye.x, eye.z);
          if (surface.riverShape && !entry.pending) {
            const ground = terrainSurface(ctx.scene, surface.terrain);
            if (ground && ground.generatedGround()?.river !== entry.bed) rebuild(entry);
          }
          const { mesh, ocean } = surface;
          mesh.visible = preview;
          const amount = entry.authored.kind === "lake" ? iceAmount(entry.authored.data) : 0;
          if (entry.authored.kind === "lake" && surface.lakeRipples) {
            surface.material.setIce?.(amount, entry.authored.data.ice);
            const shape = shapes.get(entry.actor.id);
            if (shape && shape.version === surface.published) shape.iceAmount = amount;
          }
          if (entry.authored.kind !== "river" && surface.wheelRipples) {
            const settings = entry.authored.data.wheelRipples;
            if (!preview || !entry.authored.data.enabled || !settings.enabled || settings.strength <= 0 || amount >= LAKE_ICE_STILL) surface.wheelRipples.clear();
            surface.material.setWheelRipples?.(surface.wheelRipples.ripples, settings);
          }
          if (surface.spray && entry.authored.kind === "river") {
            const look = entry.authored.data.waterfalls;
            if (!preview || !camera) surface.spray.hide();
            else {
              const wind = resolveWorldWind(ctx.world);
              surface.spray.update({ camera, seconds, quality, look: { ...look, brightness: look.sprayBrightness }, air: airColor(ctx.environment),
                wind: [wind.direction[0] * wind.strength * 2, wind.direction[1] * wind.strength * 2] });
            }
          }
          if (!preview) continue;
          if (ocean && surface.authored.kind === "ocean") {
            if (camera) {
              mesh.position.x = Math.round(camera.position.x / 0.75) * 0.75;
              mesh.position.z = Math.round(camera.position.z / 0.75) * 0.75;
            }
            if (ocean.next && ocean.next.quality !== quality) {
              ocean.next.controller.abort();
              ocean.next = null;
            }
            if (ctx.computeRenderer && ocean.quality !== quality && !ocean.next) {
              const controller = new AbortController();
              ocean.next = { quality, controller };
              const renderer = ctx.computeRenderer;
              void prepareOceanSimulation(quality, surface.authored.data.waves, new CooperativeWork({ signal: controller.signal })).then(async (simulation) => {
                // The present sea is drawn until the next one's passes and material are compiled.
                const next = makeMaterial(surface.authored, { ...ocean, simulation }, {}, surface.shore);
                next.setReflection(surface.material.reflection);
                try {
                  await simulation.compile(renderer);
                  const standIn = new Mesh(mesh.geometry, next.material);
                  standIn.name = `${mesh.name} quality`;
                  standIn.position.copy(mesh.position);
                  standIn.receiveShadow = mesh.receiveShadow;
                  await ctx.prepare?.([standIn], controller.signal);
                } catch (error) {
                  if (!controller.signal.aborted) console.warn("forge render: ocean quality warmup failed", error);
                }
                if (controller.signal.aborted) { next.dispose(); simulation.dispose(); return; }
                const previousMaterial = surface.material;
                const previousSimulation = ocean.simulation;
                ocean.simulation = simulation;
                ocean.quality = quality;
                ocean.simulatedAt = -1;
                surface.material = next;
                mesh.material = surface.material.material;
                registerReflection(surface);
                previousMaterial.dispose();
                previousSimulation?.dispose();
              }).catch((error: unknown) => {
                if (!controller.signal.aborted) {
                  entry.status = error instanceof Error ? error.message : String(error);
                  ocean.quality = quality;
                }
              }).finally(() => { if (ocean.next?.controller === controller) ocean.next = null; });
            }
            if (ctx.computeRenderer && ocean.simulatedAt !== seconds) {
              ocean.simulation?.run(ctx.computeRenderer, seconds, dt);
              ocean.simulatedAt = seconds;
            }
          }
          surface.material.setScreenReflection(quality !== "low");
          surface.material.update(seconds, rain);
          if (surface.wheels && dt > 0) {
            surface.wheels.setLimit(quality === "low" ? 4 : quality === "medium" ? 8 : 12);
            const contacts = amount >= LAKE_ICE_STILL ? [] : vehicles.flatMap(({ id, state, definition }) => state.wheels.flatMap((wheel, index) => {
              const definitionWheel = definition.wheels[index];
              const contact = definitionWheel && waterWheelContact(`${id}/${index}`, wheel, vehicleWheelWidth(definitionWheel), surface.sample);
              return contact ? [contact] : [];
            }));
            surface.wheels.advance(dt, contacts);
            surface.material.setTracks(surface.wheels.puffs);
          }
          if (eye) {
            const hit = surface.sample(eye.x, eye.z);
            const immersion = hit && hit.level - eye.y;
            if (hit && immersion && immersion > 0 && immersion < hit.depth && (!underwater || immersion < underwater.immersion)) {
              underwater = { immersion, absorptionDistance: surface.authored.data.absorptionDistance, color: surface.authored.data.deepColor };
            }
          }
        }
        ctx.underwater?.set(underwater);
      },
      dispose() {
        stopWheelRipples?.();
        mirrors.dispose();
        for (const id of [...entries.keys()]) remove(id, false);
        foamTexture?.dispose();
        rippleTile?.dispose();
        riverFoamPattern?.dispose();
        sceneColor?.dispose();
        sceneDepth?.dispose();
        if (!ctx.terrainWaterEffects) pool.dispose();
      },
    };
  },
});

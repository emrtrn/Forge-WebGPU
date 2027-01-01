// A terrain's spline meshes (plan 5d step 5, INV-G21; 5d decision 5 and the
// user decision of 2026-11-25): made from the terrain's definition when it is
// drawn, in the editor and the game alike, never stored, so they are never
// stale. The geometry is bent on the CPU (engine/terrain/roadMesh.ts, Forge
// WebGL's deformSplineMeshGeometry without three) and drawn as static batches.
//
// - A bent chain becomes chunks per model part and grid cell
//   (`ROAD_CHUNK_CELL` metres, around the terrain's centre so a far terrain
//   keeps its precision), each an `InstanceBatch` with one placement. The
//   rigid mode (`mesh.deform` off) is one batch per model, one placement per
//   resolved piece, as a static mesh is drawn (detail culling included).
// - The chunks on the ground share one mesh a material (placedChunks.ts); one that leaves the ground casts a
//   shadow and stays a batch, and so does every chunk where indirect draws are missing (WebGL2).
// - Parts and materials are the model's own: the template's slot parts, its
//   default slot materials, textures shared with every other use.
// - The terrain's actor is in the persistent layer, so its roads are always
//   loaded and need no HLOD proxy (hlodInput.ts's rule for persistent actors).
// - A change (splines edited, the ground under an aligned road sculpted)
//   builds a new set; the drawn one stays until the new one is ready.
// - Not picked: a click goes through a road to its terrain (Forge).
// - The World collider comes from the same generator and follows the visible set. It carries
//   the model's `collision.physicalMaterial` (a road recipe's surface, T27 / PRI.2), so a wheel
//   on an asphalt or gravel module grips as its surface says. A soft road, or one rain turns to mud, answers
//   through the terrain's surface sampler (roadSurface.ts, PRI.8c) and draws its fresh tracks (roadTracks.ts).

import { uniform } from "three/tsl";
import { BufferAttribute, BufferGeometry, Group, Matrix4, Quaternion, Sphere, Box3, Vector3, type Camera, type Material } from "three/webgpu";
import type { ActorId, Vec3 } from "../../core/index.ts";
import { composeMat4 } from "../../engine/math/affine.ts";
import type { ColliderPrimitive } from "../../engine/physics/colliderTypes.ts";
import { WorldEnvironmentKey } from "../../engine/environment/worldEnvironmentRuntime.ts";
import { PreparedPhysicsKey, StaticCollisionSourceKey } from "../../engine/physics/physicsService.ts";
import { triangleMeshPrimitive } from "../../engine/physics/triangleMeshCollider.ts";
import { ROAD_MODULE_ROLE } from "../../engine/procgen/road/roadRecipe.ts";
import type { RoadCondition, RoadSection } from "../../engine/procgen/road/roadSection.ts";
import { ROAD_SNOW_FULL_LIFT_DEPTH, snowAmount } from "../../engine/environment/snowSurface.ts";
import { farSnowRoadSteps } from "../../engine/terrain/farSnowRoads.ts";
import { snowDecks } from "../../engine/terrain/deckSnow.ts";
import { createDeckSnow } from "./deckSnow.ts";
import { snowCorridorSteps } from "../../engine/terrain/snowCorridor.ts";
import { landscapeSplineMeshAssetIds } from "../../engine/terrain/landscape.ts";
import type { PartCollision } from "../../engine/terrain/bridgeCollision.ts";
import { ROAD_COVER_ATTRIBUTE, splitByCover } from "../../engine/terrain/roadCover.ts";
import { ROAD_JUNCTION_ROOM } from "../../engine/terrain/roadJunctions.ts";
import { ROAD_CORNER_FRAME, type RoadMeshAttribute, type RoadMeshModel, type RoadMeshPart } from "../../engine/terrain/roadMesh.ts";
import { hasRoadStructures } from "../../engine/terrain/roadStructureLines.ts";
import type { RoadSurface } from "../../engine/terrain/roadSurface.ts";
import { createRoadTops, type RoadSnowGround, type RoadTops } from "../../engine/terrain/roadTops.ts";
import { MOUTH_REACH, mouthWater } from "../../engine/terrain/roadDrainage.ts";
import { MAX_SNOW_PROFILES, SnowUseProfiles, snowUseProfile } from "../../engine/terrain/snowUse.ts";
import { TerrainResidencyKey } from "../../engine/terrain/terrainResidency.ts";
import { captureSplineTerrain, terrainSplineMeshTileKeys } from "../../engine/terrain/terrainSplineMeshes.ts";
import { terrainSplineInLocalFrame } from "../../engine/terrain/terrainSplineData.ts";
import type { TerrainTileData, WorldTerrainDef } from "../../engine/terrain/terrainTypes.ts";
import { worldTerrainActorPosition } from "../../engine/terrain/worldTerrainActor.ts";
import { liftedRoadMaterial, ROAD_WEAR } from "../materials/roadLift.ts";
import { roadSnowBindings, roadSnowMaterials } from "../materials/roadSnowFilm.ts";
import { MOUTH_WATER, roadWaterBindings, roadWaterMaterials } from "../materials/roadWater.ts";
import { roadWorldMaterial } from "../materials/roadTracks.ts";
import { vertexOnlySnow } from "../materials/terrainSnowUse.ts";
import type { TerrainTracks } from "../materials/terrainTracks.ts";
import { modelParts } from "../resources/modelParts.ts";
import { slotMaterialIds } from "../resources/modelSlots.ts";
import { resourceKey } from "../resources/resourceCache.ts";
import type { TerrainLayerInput } from "../resources/terrains.ts";
import type { ModelTemplate } from "../resources/worldResources.ts";
import { lodParts } from "../triangles/staticPath.ts";
import { createFarSnowRoads, type FarSnowView } from "./farSnowRoads.ts";
import { createInstanceBatch, type InstanceBatch, type InstancePart } from "./instanceBatches.ts";
import { createPlacedChunks, type PlacedChunk, type PlacedChunks } from "./placedChunks.ts";
import type { RenderBindingContext } from "./renderBinding.ts";
import { loadRoadBridges } from "./roadBridges.ts";
import { buildRoadGeometry, type RoadGeometry, type RoadGeometryJob } from "./roadGeometry.ts";
import { createRoadStructures, type RoadStructureDrawing } from "./roadStructures.ts";

/** Side of a road chunk's cell, metres. */
export const ROAD_CHUNK_CELL = 128;
/** A sculpted ground settles this long before aligned roads follow it, milliseconds. */
const GROUND_DELAY = 400;

export interface RoadMeshInput {
  readonly def: WorldTerrainDef;
  readonly tiles: ReadonlyMap<string, TerrainTileData>;
  /** A tile that is not resident (an aligned road reads its surface); never made resident. */
  load(key: string): Promise<TerrainTileData>;
}

export interface RoadMeshStats {
  readonly chunks: number;
  /** Rigid pieces. */
  readonly pieces: number;
  readonly triangles: number;
  readonly problems: readonly string[];
  readonly building: boolean;
}

export interface RoadMeshes {
  /** The definition's splines changed: a new set is built. */
  rebuild(): void;
  /** Tiles changed: aligned roads over them follow once the edits settle. */
  groundChanged(keys: Iterable<string>): void;
  /** Shifts the drawn set (the gizmo drags the terrain). */
  setOffset(x: number, y: number, z: number): void;
  stats(): RoadMeshStats;
  sync(camera: Camera | null): void;
  dispose(): void;
}

export interface RoadMeshesOptions {
  readonly ctx: RenderBindingContext;
  readonly actor: ActorId;
  readonly component?: string;
  readonly name: string;
  readonly input: () => RoadMeshInput;
  /** The terrain's paint layers as it draws them: the ground's colour behind a wall. */
  readonly layers?: readonly TerrainLayerInput[];
  /** The world's runtime tracks; a soft road draws them. */
  readonly tracks?: TerrainTracks;
  readonly onTops?: (tops: RoadTops | null) => void;
  readonly roadSnow?: () => RoadSnowGround | null;
  readonly farSnow?: FarSnowView;
}

interface RoadSet {
  readonly batches: InstanceBatch[];
  /** The chunks that lie on the ground, one mesh a material (WebGPU; else they are batches). */
  readonly ground: PlacedChunks | null;
  readonly geometries: BufferGeometry[];
  /** This set's own copies of road materials. */
  readonly materials: Material[];
  readonly keys: string[];
  readonly colliders: readonly RoadCollider[];
  readonly tops: RoadTops | null;
  readonly farSnow?: ReturnType<typeof createFarSnowRoads>;
  readonly deckBindings?: ReturnType<typeof roadSnowBindings>;
  deckSnow?: ReturnType<typeof createDeckSnow>;
  readonly structures?: RoadStructureDrawing;
  readonly origin: Vec3;
  readonly stats: Omit<RoadMeshStats, "building">;
}

const NO_STATS: Omit<RoadMeshStats, "building"> = { chunks: 0, pieces: 0, triangles: 0, problems: [] };

interface RoadCollider {
  readonly primitive: ColliderPrimitive;
  /** The model's `collision.physicalMaterial`; absent is the physics default. */
  readonly material?: string;
  /** A generated road's surface as wheels meet it. */
  readonly surface?: RoadSurface;
}

/** A template part in model root space, as the generator reads it. */
export function roadMeshPart(part: Pick<InstancePart, "geometry" | "local">): RoadMeshPart & { readonly indices: Uint32Array } {
  const { geometry, local } = part;
  const attributes: Record<string, RoadMeshAttribute> = {};
  for (const [name, attribute] of Object.entries(geometry.attributes)) {
    const { itemSize, count } = attribute;
    const values = new Float32Array(count * itemSize);
    for (let i = 0; i < count; i += 1) for (let axis = 0; axis < itemSize; axis += 1) values[i * itemSize + axis] = attribute.getComponent(i, axis);
    attributes[name] = { size: itemSize, values };
  }
  const position = attributes.position!.values;
  const point = new Vector3();
  for (let i = 0; i < position.length; i += 3) point.fromArray(position, i).applyMatrix4(local).toArray(position, i);
  const count = geometry.index ? geometry.index.count : position.length / 3;
  const indices = new Uint32Array(count);
  for (let i = 0; i < count; i += 1) indices[i] = geometry.index ? geometry.index.getX(i) : i;
  if (local.determinant() < 0) for (let i = 0; i + 2 < count; i += 3) [indices[i + 1], indices[i + 2]] = [indices[i + 2]!, indices[i + 1]!];
  return { attributes, indices };
}

/** A fresh worker isolates the temporary clipping and welding buffers of a road network.
 * Only the output is transferred. The live terrain and templates remain usable. */
async function prepareRoadGeometry(job: RoadGeometryJob, signal: AbortSignal): Promise<RoadGeometry> {
  signal.throwIfAborted();
  if (typeof Worker === "undefined" || ![...job.models.values()].some((model) => model.roadModule)) return buildRoadGeometry(job);
  let worker: Worker | undefined;
  let abort: (() => void) | undefined;
  try {
    const active = worker = new Worker(new URL("./roadGeometryWorker.ts", import.meta.url), { type: "module" });
    // The height queries use no paint weights or streaming metadata.
    const tiles = new Map([...job.terrain.tiles].map(([key, { x, z, size, heights }]) =>
      [key, { x, z, size, heights, weights: new Uint8Array(), layerCount: 0 }] as const));
    return await new Promise<RoadGeometry>((resolve, reject) => {
      abort = () => reject(signal.reason);
      signal.addEventListener("abort", abort, { once: true });
      active.onmessage = ({ data }: MessageEvent<RoadGeometry>) => resolve(data);
      active.onerror = (event) => reject(new Error(event.message || "Road worker failed"));
      active.onmessageerror = () => reject(new Error("Could not read road geometry"));
      active.postMessage({ ...job, terrain: { def: job.terrain.def, tiles } });
    });
  } catch (error) {
    signal.throwIfAborted();
    console.warn("forge render: building roads on the main thread", error);
    return buildRoadGeometry(job);
  } finally {
    if (abort) signal.removeEventListener("abort", abort);
    worker?.terminate();
  }
}

export function createRoadMeshes(options: RoadMeshesOptions): RoadMeshes {
  const { ctx, actor, name } = options;
  const component = options.component ?? "terrain";
  const physics = ctx.world.services.get(StaticCollisionSourceKey);
  let registered: string[] = [];
  const residency = () => ctx.world.services.get(TerrainResidencyKey);
  const soaked = uniform(0);
  const group = new Group();
  group.name = `${name}/roads`;
  let drawn: RoadSet | null = null;
  /** Built, waiting for its batches to be ready. */
  let next: RoadSet | null = null;
  let generation = 0;
  let currentBuild: AbortController | null = null;
  let building = 0;
  let rebuildAt: number | null = null;
  let disposed = false;

  /** Only publish the set whose colliders are live. The tops follow an editor drag (`setOffset`) as they are read. */
  const publish = (set: RoadSet | null) => {
    const shift = group.position, tops = set?.tops;
    options.onTops?.(!tops ? null : {
      profiles: tops.profiles, mouths: tops.mouths, chunksIn: tops.chunksIn,
      ...(tops.decks ? { decks: tops.decks } : {}),
      get originX() { return tops.originX + shift.x; },
      get originZ() { return tops.originZ + shift.z; },
      topAt(x, z, hit) {
        const top = tops.topAt(x - shift.x, z - shift.z, hit);
        return top === null ? null : top + shift.y;
      },
      edgeAt(x, z, reach, above = -Infinity, out) {
        const edge = tops.edgeAt(x - shift.x, z - shift.z, reach, above - shift.y, out);
        if (edge) {
          edge.x += shift.x;
          edge.z += shift.z;
          edge.top += shift.y;
        }
        return edge;
      },
      intersects: (minX, minZ, maxX, maxZ) => tops.intersects(minX - shift.x, minZ - shift.z, maxX - shift.x, maxZ - shift.z),
    });
    if (set?.deckBindings && tops) {
      const step = options.roadSnow?.()?.mesh?.step;
      if (step) set.deckSnow = createDeckSnow(tops, set.origin, step, group, set.deckBindings, ctx);
    }
    if (!physics) return;
    physics.remove(registered);
    residency()?.removeRoads(registered);
    registered = [];
    if (!set) return;
    registered = set.colliders.map(({ primitive, material, surface }, index) => {
      const id = `road:${actor}/${component}/${index}`;
      physics.add(id, actor, component, set.origin, primitive, material);
      if (surface) residency()?.addRoads([id], surface, options.roadSnow);
      return id;
    });
  };

  const disposeSet = (set: RoadSet | null): void => {
    if (!set) return;
    for (const batch of set.batches) batch.dispose();
    set.ground?.dispose();
    set.farSnow?.dispose();
    set.deckSnow?.dispose();
    for (const geometry of set.geometries) geometry.dispose();
    for (const material of set.materials) material.dispose();
    for (const key of set.keys) ctx.resources.release(key);
  };

  /** `automatic` false: it brings its own far model and keeps off the GPU's automatic LOD. */
  const batch = (label: string, castShadow = true, automatic = true): InstanceBatch => createInstanceBatch({
    name: `${name}/${label}`, source: "road", parent: group, castShadow, pick: false,
    // Only grounded road chunks take this path. Rigid pieces can have many placements.
    singlePlacement: !castShadow || !automatic,
    ...(ctx.prepare ? { prepare: ctx.prepare } : {}),
    ...(ctx.gpuDriven?.instancedCasters ? { shadowCasters: ctx.gpuDriven.instancedCasters } : {}),
    ...(ctx.triangles && automatic ? { triangles: ctx.triangles, ...(ctx.staticPath ? { staticPath: ctx.staticPath } : {}) } : {}),
    // Plan phase W3: a road (a bridge) blocks rain and snow.
    ...(ctx.precipitationCover ? { precipitationCover: true, coverChanged: () => ctx.precipitationCover!.invalidate() } : {}),
    // Plan phase W4: a road gets wet and snowy.
    ...(ctx.surfaceWeather ? { weather: ctx.surfaceWeather } : {}),
  });

  /** The template's slot materials; their cache uses join `keys`. */
  const materialsOf = (template: ModelTemplate, keys: string[]): Promise<Material[]> =>
    Promise.all(slotMaterialIds(template, []).map((guid, index) => {
      if (guid === null) return Promise.resolve(template.slots[index]!);
      keys.push(ctx.resources.materialKey(guid));
      return ctx.resources.material(guid).catch(() => template.slots[index]!); // counted by the cache
    }));

  /** The material of a part's slot, by the asset's own choice. */
  const slotMaterialOf = (template: ModelTemplate, part: InstancePart): string | null => slotMaterialIds(template, [])[part.slots?.[0] ?? -1] ?? null;

  /**
   * `part`'s material as the road's condition has it (`worn`, an asset; PRI.9), with the one of `over`'s part strewn
   * over it; `part`'s own when neither is an asset.
   */
  const partMaterial = (template: ModelTemplate, part: InstancePart, worn: string | null, over: readonly [ModelTemplate, InstancePart] | null, keys: string[]): Promise<InstancePart["material"]> => {
    const strewn = over && slotMaterialOf(...over), under = worn ?? (strewn ? slotMaterialOf(template, part) : null);
    if (!under) return Promise.resolve(part.material);
    const look = strewn ? { strewn } : undefined;
    keys.push(ctx.resources.materialKey(under, look));
    return ctx.resources.material(under, look).catch(() => part.material); // counted by the cache
  };

  const roadModuleRadii = new Map<string, number>();

  const build = async (signal: AbortSignal): Promise<RoadSet> => {
    const input = options.input();
    const keys: string[] = [];
    const problems: string[] = [];
    const templates = new Map<string, { template: ModelTemplate; parts: InstancePart[]; box: Box3 }>();
    const materials: Promise<void>[] = [];
    const models = new Map<string, RoadMeshModel>();
    const batches: InstanceBatch[] = [];
    let ground: PlacedChunks | null = null;
    const geometries: BufferGeometry[] = [];
    const worldMaterials = new Map<string, { source: Material; own: Material }>();
    const structureMaterials: Material[] = [];
    const prepared = ctx.world.services.get(PreparedPhysicsKey)?.model;
    const physicalMaterials = new Map<string, string | undefined>();
    const physicalMaterialOf = (assetId: string): string | undefined => {
      if (!physicalMaterials.has(assetId)) {
        const settings = prepared?.(assetId)?.settings as { physicalMaterial?: unknown } | undefined;
        const id = settings?.physicalMaterial;
        physicalMaterials.set(assetId, typeof id === "string" && id ? id : undefined);
      }
      return physicalMaterials.get(assetId);
    };
    const surfaceOf = (assetId: string): RoadSurface | null => {
      const section = models.get(assetId)?.roadModule?.section;
      return section ? { material: physicalMaterialOf(assetId) ?? null, wet: section.soil?.wet ?? null, softDepth: section.soil?.softDepth ?? 0 } : null;
    };
    /** Whether a template part is its road's carriageway. */
    const isCarriageway = (assetId: string, part: number): boolean => {
      const road = models.get(assetId)?.roadModule;
      return !!road && part === road.partOf[road.section.pieces.find(({ kind }) => kind === "carriageway")!.material];
    };
    /** A carriageway's material as this world draws it: lines and wear, fresh tracks, water in its ruts. */
    const carriagewayLook = (assetId: string, condition: RoadCondition, source: InstancePart["material"]): InstancePart["material"] => {
      const { section } = models.get(assetId)!.roadModule!, surface = surfaceOf(assetId);
      if (!surface || Array.isArray(source)) return source;
      const key = `${assetId}|${condition}|${source.uuid}`;
      let entry = worldMaterials.get(key);
      if (!entry) {
        const { carriagewayWidth, markings, slabs, crumble } = section;
        const own = roadWorldMaterial(source, options.tracks ? { tracks: options.tracks, surface, soaked } : null, !!section.relief,
          { half: carriagewayWidth / 2, condition, ...(markings ? { markings } : {}), ...(slabs ? { slabs } : {}), ...(crumble ? { crumble } : {}) }) ?? source;
        worldMaterials.set(key, (entry = { source, own }));
      }
      return entry.own;
    };
    const lifted = new Map<Material, Material>();
    const ownMaterials = (): Material[] => [...worldMaterials.values(), ...[...lifted].map(([source, own]) => ({ source, own }))]
      .flatMap(({ source, own }) => (own !== source ? [own] : [])).concat(structureMaterials);
    try {
      const visible = { splines: (input.def.splines ?? []).filter((spline) => !spline.hidden) };
      await Promise.all(landscapeSplineMeshAssetIds(visible).map(async (id) => {
        keys.push(resourceKey.model(id));
        try {
          const template = await ctx.resources.model(id);
          // Slot geometry is independent of the chosen materials. Let tile
          // reads and road fitting overlap texture decoding.
          const parts = modelParts(template, template.slots);
          const box = new Box3().setFromObject(template.scene);
          let section: RoadSection | undefined;
          template.scene.traverse(({ userData: { forgeGenerated } }) => {
            if (forgeGenerated?.role !== ROAD_MODULE_ROLE) return;
            if (forgeGenerated.section) section = forgeGenerated.section as RoadSection;
            else problems.push(`Model ${id}: made by an older road generator; generate its recipe again`);
          });
          const entry = { template, parts, box };
          templates.set(id, entry);
          materials.push(materialsOf(template, keys).then((chosen) => {
            entry.parts = modelParts(template, chosen);
          }));
          models.set(id, { parts: parts.map(roadMeshPart), ...(section ? { roadModule: {
            section, partOf: section.materials.map((_, slot) => Math.max(0, parts.findIndex((part) => part.slots?.includes(slot)))),
          } } : {}) });
          if (section) roadModuleRadii.set(id, ROAD_JUNCTION_ROOM + Math.hypot(
            Math.max(Math.abs(box.min.x), Math.abs(box.max.x)), Math.max(Math.abs(box.min.z), Math.abs(box.max.z)),
          ));
        } catch (error) {
          problems.push(`Model ${id}: ${error instanceof Error ? error.message : String(error)}`);
        }
      }));
      signal.throwIfAborted();
      const terrain = await captureSplineTerrain(
        { def: input.def, tiles: new Map(input.tiles) }, (key) => ctx.resources.track(input.load(key)), roadModuleRadii,
      );
      const splines = (terrain.def.splines ?? []).map(spline => terrainSplineInLocalFrame(terrain.def, spline));
      const [{ visible: built, collision, structures }, bridges] = await Promise.all([
        prepareRoadGeometry({ terrain, models, cellSize: ROAD_CHUNK_CELL, physics: !!physics }, signal),
        loadRoadBridges(splines, terrain.def.roadStructures, {
          model: async (id) => {
            keys.push(resourceKey.model(id));
            const template = await ctx.resources.model(id);
            return { template, materials: await materialsOf(template, keys) };
          },
          batch, cellSize: ROAD_CHUNK_CELL, problems, collisionOf: physics ? (id) => (prepared?.(id)?.settings as PartCollision | undefined) ?? null : null,
        }),
        Promise.all(materials),
      ]);
      signal.throwIfAborted();
      problems.push(...built.problems);
      const [x, y, z] = worldTerrainActorPosition(terrain.def);
      const centre = new Matrix4().makeTranslation(x, y, z);
      let triangles = 0;

      // A road module lies on the ground a few centimetres high: its shadow is not seen, but each chunk would be
      // drawn again in every cascade. One that leaves the ground (not aligned) still casts.
      const raised = new Set(visible.splines.flatMap(({ segments }) => segments.flatMap(({ mesh }) => (mesh?.enabled && !mesh.alignToTerrain ? [mesh.assetId] : []))));
      const grounded = (assetId: string): boolean => !!models.get(assetId)!.roadModule && !raised.has(assetId);

      // Leave a slot for the first path even if a terrain has dozens of road kinds.
      const profiles = new SnowUseProfiles([], MAX_SNOW_PROFILES - 1);
      const byAsset = new Map<string, number>();
      const surfaceChunks = built.chunks.filter(chunk => grounded(chunk.assetId)).map(({ assetId, attributes, indices }) => {
        let profile = byAsset.get(assetId);
        if (profile === undefined) {
          profile = profiles.add(snowUseProfile(models.get(assetId)!.roadModule!.section));
          byAsset.set(assetId, profile);
        }
        return { positions: attributes.position!.values, indices, blend: (attributes._groundblend ?? attributes._GROUNDBLEND)?.values,
          uv: attributes.uv?.values, use: attributes.roaduse?.values, profile };
      });
      const snow = surfaceChunks.length && options.farSnow && ctx.surfaceWeather && ctx.computeRenderer && !vertexOnlySnow({ renderer: ctx.computeRenderer })
        ? roadSnowBindings(options.farSnow.maps, profiles.entries) : null;
      const water = surfaceChunks.length && ctx.surfaceWeather ? roadWaterBindings(profiles.entries) : null;
      const lift = (source: Material): Material => {
        let own = lifted.get(source);
        if (!own) {
          lifted.set(source, (own = liftedRoadMaterial(source, true)!));
          if (snow) roadSnowMaterials.set(own, snow);
          if (water) roadWaterMaterials.set(own, water);
        }
        return own;
      };

      // Chunks: one batch per model and cell, one placement.
      const chunks = new Map<string, InstancePart[]>();
      for (const chunk of built.chunks) {
        const { template, parts: own } = templates.get(chunk.assetId)!, part = own[chunk.part]!;
        const over = chunk.over && templates.get(chunk.over.assetId)!;
        const section = isCarriageway(chunk.assetId, chunk.part) ? models.get(chunk.assetId)!.roadModule!.section : null;
        const condition = chunk.condition ?? section?.condition ?? "new";
        const surface = await partMaterial(template, part, section?.surfaces?.[condition] ?? null, over ? [over.template, over.parts[chunk.over!.part]!] : null, keys);
        const look = section && !over ? carriagewayLook(chunk.assetId, condition, surface) : surface;
        const material = !grounded(chunk.assetId) ? look : Array.isArray(look) ? look.map(lift) : lift(look);
        const geometry = new BufferGeometry();
        for (const [attribute, { size, values }] of Object.entries(chunk.attributes)) {
          if (attribute !== "roaduse") geometry.setAttribute(attribute, new BufferAttribute(values, size));
        }
        if (grounded(chunk.assetId)) {
          // The road frame must fit in the same vertex buffer as the signed thaw mask.
          const use = chunk.attributes.roaduse?.values, uv = chunk.attributes.uv?.values, sign = section ? 1 : -1;
          const profile = byAsset.get(chunk.assetId);
          const wear = new Float32Array(4 * geometry.attributes.position!.count);
          const at = chunk.attributes.position!.values, half = profiles.entries[profile ?? 0]?.half ?? 0;
          const mouths = built.mouths.filter(({ at: [mx, , mz] }) => Math.abs(mx - at[0]!) < MOUTH_REACH + ROAD_CHUNK_CELL && Math.abs(mz - at[2]!) < MOUTH_REACH + ROAD_CHUNK_CELL);
          if (use) for (let i = 0, j = 0; i < wear.length; i += 4, j += 2) {
            wear[i] = sign * use[j + 1]!;
            if (!uv || !profile) continue;
            const framed = use[j]! >= .5, swap = use[j] === 2;
            wear[i + 1] = framed ? uv[j + Number(swap)]! : 0;
            wear[i + 2] = framed ? uv[j + Number(!swap)]! : 0;
            const mouth = use[j] === ROAD_CORNER_FRAME ? 1 : framed && mouths.length
              ? mouthWater(mouths, [at[3 * i / 4]!, at[3 * i / 4 + 2]!], { across: wear[i + 1]!, along: wear[i + 2]!, half }) : 0;
            wear[i + 3] = profile * 2 + Number(framed) + MOUTH_WATER * mouth;
          }
          geometry.setAttribute(ROAD_WEAR, new BufferAttribute(wear, 4));
        }
        geometry.setIndex(new BufferAttribute(chunk.indices, 1));
        geometry.name = `road ${chunk.assetId} ${chunk.cell}`;
        triangles += chunk.indices.length / 3;
        const key = `${chunk.assetId}|${chunk.cell}`;
        const list = chunks.get(key);
        const entry: InstancePart = { geometry, material, local: new Matrix4(), name: part.name, ...(part.slots ? { slots: part.slots } : {}) };
        if (list) list.push(entry);
        else chunks.set(key, [entry]);
      }
      const placed: Promise<PlacedChunk>[] = [];
      for (const [key, parts] of chunks) {
        const assetId = key.slice(0, key.lastIndexOf("|"));
        if (ctx.triangles?.indirect && grounded(assetId) && parts.every(({ material }) => !Array.isArray(material))) {
          const detailed = lodParts(ctx.staticPath?.() ?? "gpu", parts);
          placed.push(...parts.map(async ({ geometry, material, name: part }, at): Promise<PlacedChunk> => ({
            geometry, material: ctx.surfaceWeather ? ctx.surfaceWeather.materials(material as Material) : material as Material,
            lods: detailed[at] ? await ctx.triangles!.lodsOf(geometry).then(({ lods }) => lods, (error: unknown) => {
              console.warn(`forge render: ${name}/${key}/${part} keeps one level`, error);
              return null;
            }) : null,
          })));
          continue;
        }
        geometries.push(...parts.map(({ geometry }) => geometry));
        const road = batch(key, !grounded(assetId));
        road.set("road", centre, null, actor);
        road.setParts(parts);
        batches.push(road);
      }

      if (placed.length > 0) {
        const pieces = await Promise.all(placed);
        signal.throwIfAborted();
        ground = createPlacedChunks(pieces, {
          name: `${name}/ground`, source: "road", parent: group, matrix: centre,
          ...(ctx.prepare ? { prepare: ctx.prepare } : {}),
          ...(ctx.precipitationCover ? { covers: () => ctx.precipitationCover!.invalidate() } : {}),
        });
      }

      // Rigid pieces: one batch per model.
      const rigid = new Map<string, InstanceBatch>();
      const matrix = new Matrix4();
      built.instances.forEach((piece, index) => {
        const { parts, box } = templates.get(piece.assetId)!;
        let pieces = rigid.get(piece.assetId);
        if (!pieces) {
          rigid.set(piece.assetId, (pieces = batch(piece.assetId)));
          batches.push(pieces);
          pieces.setParts(parts, box.getBoundingSphere(new Sphere()).radius, undefined, box);
        }
        matrix.compose(new Vector3(...piece.position), new Quaternion(...piece.orientation), new Vector3(...piece.scale)).premultiply(centre);
        pieces.set(String(index), matrix, null, actor);
        for (const part of parts) triangles += (part.geometry.index?.count ?? part.geometry.attributes.position!.count) / 3;
      });
      bridges.draw(batches, centre, actor);
      const beside = structures && await createRoadStructures(structures, terrain.def.roadStructures, {
        resources: ctx.resources, keys, centre, actor, batch: (label) => batch(label, true, false), terrain, layers: options.layers ?? [],
      });
      if (beside) {
        batches.push(...beside.batches);
        geometries.push(...beside.geometries);
        structureMaterials.push(...beside.materials);
        triangles += beside.triangles;
      }
      const colliders: RoadCollider[] = [...bridges.colliders];
      if (physics) for (const { material, positions, indices } of structures?.colliders ?? []) colliders.push({ primitive: triangleMeshPrimitive(positions, indices), material });
      if (physics) {
        const collider = (primitive: ColliderPrimitive, assetId: string): RoadCollider => {
          const material = physicalMaterialOf(assetId), surface = surfaceOf(assetId);
          return { primitive, ...(material ? { material } : {}), ...(surface ? { surface } : {}) };
        };
        const { chunks, instances } = collision;
        for (const chunk of chunks) {
          const positions = chunk.attributes.position!.values;
          // Strewn gravel grips as gravel where it lies.
          const split = chunk.over ? splitByCover(positions, chunk.attributes[ROAD_COVER_ATTRIBUTE]!.values, chunk.indices, [x, z]) : { under: chunk.indices, over: null };
          if (split.under.length) colliders.push(collider(triangleMeshPrimitive(positions, split.under), chunk.assetId));
          if (split.over?.length) colliders.push(collider(triangleMeshPrimitive(positions, split.over), chunk.over!.assetId));
        }
        for (const instance of instances) {
          const world = composeMat4(instance.position, instance.orientation, instance.scale);
          for (const part of models.get(instance.assetId)?.parts ?? []) {
            if (part.indices) colliders.push(collider(triangleMeshPrimitive(part.attributes.position!.values, part.indices, world), instance.assetId));
          }
        }
      }
      const decks = snow ? snowDecks(splines, actor + "/" + component) : [];
      const tops = surfaceChunks.length ? { ...createRoadTops(surfaceChunks, [x, y, z], profiles.entries, built.mouths),
        ...(decks.length ? { decks } : {}) } : null;
      let farSnow;
      if (tops && snow && options.farSnow && ctx.surfaceWeather
        && surfaceChunks.some(chunk => chunk.use?.some((v, i) => i % 2 === 1 && v > 0))) {
        const spread = async <T>(steps: Generator<void, T>): Promise<T> => {
          let deadline = performance.now() + 5;
          for (let step = steps.next(); ; step = steps.next()) {
            if (step.done) return step.value;
            if (performance.now() < deadline) continue;
            await new Promise(resolve => setTimeout(resolve, 0));
            signal.throwIfAborted();
            deadline = performance.now() + 5;
          }
        };
        const cells = await spread(farSnowRoadSteps(surfaceChunks, tops, profiles.entries, y));
        const corridor = cells.length ? await spread(snowCorridorSteps(surfaceChunks, tops, profiles.entries)) : null;
        if (cells.length) farSnow = createFarSnowRoads(cells, snow, [x, y, z], group, options.farSnow, ctx.surfaceWeather, ctx.prepare, corridor);
      }
      return { batches, ground, geometries, materials: ownMaterials(), keys, colliders, tops, ...(farSnow ? { farSnow } : {}),
        ...(decks.length && snow ? { deckBindings: snow } : {}),
        ...(beside ? { structures: beside } : {}), origin: [x, y, z],
        stats: { chunks: chunks.size, pieces: built.instances.length + bridges.pieces, triangles: triangles + bridges.triangles, problems } };
    } catch (error) {
      for (const one of batches) one.dispose();
      ground?.dispose();
      for (const geometry of geometries) geometry.dispose();
      for (const material of ownMaterials()) material.dispose();
      return { batches: [], ground: null, geometries: [], materials: [], keys, colliders: [], tops: null, origin: [0, 0, 0],
        stats: { ...NO_STATS, problems: [...problems, error instanceof Error ? error.message : String(error)] } };
    }
  };

  const rebuild = (): void => {
    if (disposed) return;
    rebuildAt = null;
    const ticket = ++generation;
    currentBuild?.abort();
    const { def } = options.input();
    if (!drawn && !next && landscapeSplineMeshAssetIds(def).length === 0 && !def.splines?.some(hasRoadStructures)) return;
    const free = ctx.resources.busy("Preparing roads");
    building += 1;
    const controller = currentBuild = new AbortController();
    void build(controller.signal).then((set) => {
      if (currentBuild === controller) currentBuild = null;
      building -= 1;
      free();
      if (disposed || ticket !== generation) {
        disposeSet(set);
        return;
      }
      for (const problem of set.stats.problems) console.warn(`forge render: ${name} spline mesh: ${problem}`);
      disposeSet(next);
      next = set;
      if ((set.batches.length > 0 || set.ground) && !group.parent) ctx.root.add(group);
    });
  };

  rebuild();

  return {
    rebuild,
    groundChanged(keys) {
      const { def } = options.input();
      const aligned = new Set(terrainSplineMeshTileKeys(def, roadModuleRadii));
      if (aligned.size === 0) return;
      for (const key of keys) {
        if (!aligned.has(key)) continue;
        rebuildAt = performance.now() + GROUND_DELAY;
        return;
      }
    },
    setOffset(x, y, z) {
      group.position.set(x, y, z);
    },
    stats: () => ({ ...(drawn?.stats ?? next?.stats ?? NO_STATS), building: building > 0 || next !== null || rebuildAt !== null }),
    sync(camera) {
      const weather = ctx.world.services.get(WorldEnvironmentKey)?.controller;
      soaked.value = weather?.weatherDrivesSurface ? weather.current()?.surface.wetness ?? 0 : 0;
      if (rebuildAt !== null && performance.now() >= rebuildAt) rebuild();
      const scale = ctx.quality().foliageCullDistanceScale;
      for (const set of [drawn, next]) {
        set?.structures?.updateDetail(camera, scale);
        for (const one of set?.batches ?? []) {
          one.flush();
          one.updateCulling(camera, scale);
        }
      }
      if (next && next.batches.every((one) => one.ready) && (next.ground?.ready ?? true)) {
        disposeSet(drawn);
        drawn = next;
        next = null;
        publish(drawn);
        if (drawn.batches.length === 0 && !drawn.ground) group.removeFromParent();
      }
      drawn?.farSnow?.sync();
      drawn?.deckSnow?.sync();
      // Dry, a road hides the ground under it. Under snow the ground mostly hides the road: draw it after.
      const cover = ctx.surfaceWeather?.input;
      const buried = !!cover && snowAmount(cover.state.snowCoverage, cover.settings.snowSpread) > .5 && cover.state.snowDepth > ROAD_SNOW_FULL_LIFT_DEPTH;
      for (const mesh of drawn?.ground?.meshes ?? []) mesh.renderOrder = buried ? 1 : 0;
    },
    dispose() {
      disposed = true;
      generation += 1;
      currentBuild?.abort();
      disposeSet(drawn);
      disposeSet(next);
      publish(null);
      drawn = next = null;
      group.removeFromParent();
    },
  };
}

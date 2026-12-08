// Foliage: render binding (plan 5c F1, step 6). A terrain actor's
// `forge.landscapeFoliage` rules grow around this world's camera as Forge's
// play-side ring did (engine/foliage/foliageRingHost.ts): cells of each rule,
// out to its type's cull distance × the quality's cull scale, thinning in
// bands, generated over the terrain's resident tiles and drawn GPU-driven, one
// batch per Foliage Type (render/foliage/foliageBatches.ts; the CPU twin on
// WebGL2). Nothing is saved: the same rules over the same terrain give the same
// instances on every machine. Editor and game grow alike.
//
// - The terrain is the terrain binding's (render/sync/terrainSurfaces.ts):
//   the ring waits until that actor's terrain is shown, and starts again when
//   it is shown anew (a reload after an edit).
// - Foliage Type assets are read as documents (`json:<guid>`; the editor
//   evicts the key when it saves one and reloads the actors that use it). A
//   rule without a type, or whose type fails to read, is left out with a
//   warning; a type without a model draws nothing.
// - Readiness: a placement holds the cache busy from its creation until its
//   types are loaded, its batches built, its terrain settled and no cell is
//   pending; the first fill builds every finished cell at once (Forge built
//   them behind the loading overlay), later frames a few per frame.
// - Painted foliage (F4, step 7): the level part's cells, from the world's
//   `LevelFoliageSourceKey` (the run time and the editor provide it), stream
//   around the camera (render/foliage/paintedFoliageView.ts) into the same
//   batches. The editor's revision bump streams them again.
// - Far billboards and tint (F3, with PG3): a rule whose type has a far distance past its cull distance also
//   grows impostors from the models' fade window out to it, in 512 m blocks over the terrain's far map
//   (engine/foliage/foliageFarHost.ts), drawn by render/foliage/farBillboards.ts: a generated plant's baked
//   atlas, an imported model's baked once at run time. A type with a far tint darkens its terrain toward the
//   plants' colour past the cull distance (the terrain surface's `setFarTint`).
// - Stands (PG5b): a rule with a stand's reach draws its type with that reach and far distance, unthinned.
// - Wind (PG2): a type with `sway.enabled` sways in the world's WES / level
//   wind (render/foliage/foliageWind.ts), simulation time (a paused world
//   stands still), every view and both draw paths.
// - Plants (PG2): a type with a `family` draws that family's prototype (its
//   LOD chain replaces `mesh` / `lods`) shaded by the family's response to
//   WES, through the world's shared plant drawing (render/plant/), the same
//   as a single `forge.plant` actor of that family.
// - Collision (K-PLE-4, PLE-03): a type with `collision` whose model has a convex hull blocks like a static
//   mesh of that model, for the ring's cells near the possessed pawn (the camera without one) and only where
//   the world has physics (engine/foliage/foliageCollision.ts). Painted foliage does not collide yet.
// - Water lines (PLE-03): the binding keeps the materials' lake level table (render/materials/waterLine.ts)
//   in step with the world's lakes, whatever draws the rock.
// - Lake beds (PLE-06a): an ecosystem whose profile has a bed (and whose component leaves `bed` on) gets the
//   bed surface over its lake (render/sync/lakeBeds.ts), from the same field as its plants.

import { Group, PerspectiveCamera, Vector3, type Camera, type Object3D } from "three/webgpu";
import { LevelSettingsKey, normalizeJsonAsset, parseComponentTypeTag, type ActorId, type WorldActor } from "../../core/index.ts";
import { foliageRuleParamsOf, foliageStandReach, foliageTypeParamsOf, type FoliageTypeAssetFields } from "../../engine/foliage/foliageAsset.ts";
import type { FoliageCellGenerator } from "../../engine/foliage/foliageCellGenerator.ts";
import { FoliageFar, foliageRuleHasFarBillboards, worldGlobalMap, type FoliageFarRule, type FoliageFarTerrain } from "../../engine/foliage/foliageFarHost.ts";
import { FoliageRing } from "../../engine/foliage/foliageRingHost.ts";
import { LevelFoliageSourceKey, type LevelFoliageSource } from "../../engine/foliage/levelFoliageSource.ts";
import { plantWorld } from "../../render/plant/plantDrawing.ts";
import { readFamilyPrototype, type PlantFamilyFieldsRead } from "../../render/plant/plantFamilies.ts";
import { PlantFamilyAssetType } from "../plant/schema.ts";
import { createFarBillboards, type FarBillboards, type FarBillboardType } from "../../render/foliage/farBillboards.ts";
import { createFoliageBatches, type FoliageBatches, type FoliageTypeDraw } from "../../render/foliage/foliageBatches.ts";
import { foliageTypeDraw } from "../../render/foliage/foliageTypeDraw.ts";
import { PaintedFoliageView } from "../../render/foliage/paintedFoliageView.ts";
import { createFoliageCellGenerator, foliageWorkerCount } from "../../render/resources/foliageWorkerGenerator.ts";
import { resourceKey } from "../../render/resources/resourceCache.ts";
import { tagFoliage } from "../../render/sync/debugTags.ts";
import { defineRenderBinding } from "../../render/sync/renderBinding.ts";
import { terrainSurface } from "../../render/sync/terrainSurfaces.ts";
import { FoliageTypeAssetType, LandscapeFoliage, type FoliageTypeData, type LandscapeFoliageData } from "./schema.ts";
import { LakeEcosystem, LakeEcosystemProfileAssetType, type LakeEcosystemData, type LakeEcosystemProfileData } from "../water/schema.ts";
import { lakeEcosystemRules, resolveLakeEcosystemAround, type LakeEcosystemRule } from "../../engine/water/ecosystem/lakeEcosystemRules.ts";
import { FoliageCollision } from "../../engine/foliage/foliageCollision.ts";
import { PreparedPhysicsKey, StaticCollisionSourceKey } from "../../engine/physics/physicsService.ts";
import { TerrainPhysicsFocusKey } from "../../engine/terrain/terrainResidency.ts";
import { lakeShapes } from "../../engine/water/ecosystem/lakeShapes.ts";
import { floatingSeeds } from "../../engine/water/ecosystem/lakeFloating.ts";
import { isFloatingRule, lakeFloatingCover, lakeOpenWaterScale, scaleFloatingRules } from "../../engine/water/ecosystem/lakeSurfaceCover.ts";
import { createFloatingWaves } from "../../render/foliage/floatingFoliage.ts";
import { createSubmergedFoliage } from "../../render/foliage/submergedFoliage.ts";
import { capSubmergedRules, lakeVisibleDepth, SUBMERGED_VISIBILITY, submergedSeeds } from "../../engine/water/ecosystem/lakeSubmerged.ts";
import { trackWaterLines } from "../../render/materials/waterLine.ts";
import type { LakeWaterField } from "../../engine/water/ecosystem/lakeWaterField.ts";
import { createLakeBeds, withLakeBedOverrides, type LakeBedMaterialFields, type LakeBedProfile } from "../../render/sync/lakeBeds.ts";
import { MaterialAssetType } from "../material/schema.ts";

/** Ring cells built per frame once a placement is ready (Forge: one, with a worker); more within CELLS_FRAME_MS. */
const CELLS_PER_FRAME = 2;
/** Main-thread time per frame for building more finished ring cells than CELLS_PER_FRAME, ms. */
const CELLS_FRAME_MS = 3;
/**
 * The ring is planned again when the camera moved this far (m) or the quality changed, and at least every
 * REPLAN_FRAMES frames. Forge planned every frame; planning every rule is costly (74 rules on a World
 * Builder forest: 8 % of a flight's main thread when it ran while cells were pending), and the plan barely
 * changes within a quarter of the smallest (32 m) cell. Between plans the ring keeps asking for the cells
 * the last plan queued and builds the finished ones.
 */
const REPLAN_DISTANCE = 8;
/** Far billboard blocks generated per rule per plan once ready (Forge: one per frame, on the main thread). */
const FAR_BLOCKS_PER_PLAN = 1;
const REPLAN_FRAMES = 30;

interface LoadedType {
  readonly draw: FoliageTypeDraw;
  readonly data: FoliageTypeData;
  /** Its far billboards; null without a far distance past its cull distance. */
  readonly far: FarBillboardType | null;
}

/** A rule with what it draws: its type's, or with a stand's own reach a draw of its own (the type's stays as other rules use it). */
interface RuleDraw {
  readonly source: FoliageFarRule;
  readonly draw: FoliageTypeDraw;
  readonly far: FarBillboardType | null;
}

interface Placed {
  readonly actor: ActorId;
  readonly rules: LandscapeFoliageData["rules"];
  /** A lake ecosystem's placement (PLE-01): its compiled rules once the profile is read, and its lake's field. */
  readonly lake?: LakePlacement;
  /** Types by GUID once read (null: failed or no model). */
  types: Map<string, LoadedType | null> | null;
  readonly keys: string[];
  ring: FoliageRing | null;
  /** Far billboards and tint over the same terrain; null when no rule has any. */
  far: FoliageFar | null;
  /** The terrain surface version the ring grows on. */
  surfaceVersion: number;
  /** Where and with which quality the ring was last planned, and the frames since. */
  planned: { x: number; z: number; quality: string; frames: number } | null;
  /** Until the first release: build every finished cell each frame. */
  filling: boolean;
  busy: (() => void) | null;
  removed: boolean;
}

interface LakePlacement {
  /** The component; a change of its bed fields alone replaces it in place (the plants keep growing). */
  data: LakeEcosystemData;
  /** The profile's own bed once read; null: none or unreadable. */
  profileBed: LakeBedProfile | null;
  /** Compiled from the profile; null until read (or unreadable: nothing grows). */
  rules: LakeEcosystemRule[] | null;
  /** The terrain the lake fills and the shape version whose field the generator holds; null until built. */
  terrain: ActorId | null;
  fieldVersion: number;
  /** The field being built for this shape version. */
  building: number;
  abort: AbortController | null;
  /** The bed drawn (PLE-06a): the profile's with the lake's overrides; null: none, or the component turns it off. */
  bed: LakeBedProfile | null;
  /** The profile's Open Water (PLE-04): the share of the surface its floating layers leave free. */
  openWater: number;
  /** The profile's Submerged Visibility (PLE-05): the bed's light share where the submerged zone ends. */
  submergedVisibility: number;
  /** The field version the bed was last asked for. */
  bedVersion: number;
}

interface Painted {
  readonly source: LevelFoliageSource;
  readonly revision: number | undefined;
  readonly view: PaintedFoliageView;
  readonly keys: string[];
  busy: (() => void) | null;
}

/** Development (smoke / measurement): fields laid over a Foliage Type as it is read, by GUID (`__forgeDev.foliageType`). */
const typeOverrides = new Map<string, Record<string, unknown>>();
const overrideListeners = new Set<() => void>();

/** Development: lays `patch` over Foliage Type `guid` (null removes it); every placement grows again. */
export function setFoliageTypeOverride(guid: string, patch: Record<string, unknown> | null): void {
  if (patch) typeOverrides.set(guid, patch);
  else typeOverrides.delete(guid);
  for (const listener of overrideListeners) listener();
}

const fovOf = (camera: Camera): number => (camera as PerspectiveCamera).isPerspectiveCamera ? (camera as PerspectiveCamera).fov : 60;

export default defineRenderBinding({
  feature: "forge.foliage",
  create(ctx) {
    const placed = new Map<ActorId, Placed>();
    const group = new Group();
    group.name = "foliage";
    // GPU-driven meshes sit in template space: never frame a level by them.
    group.userData.framing = false;
    // Not an occluder in the editor's depth prepass (render/editor/overlay.ts EDITOR_OCCLUDER_KEY).
    group.userData.editorOccluder = false;
    ctx.root.add(group);
    const cameraPosition = new Vector3();
    const plants = plantWorld(ctx.world);
    const readFamily = (raw: unknown): PlantFamilyFieldsRead | null =>
      (normalizeJsonAsset(PlantFamilyAssetType, raw, { strict: false }).value as unknown as PlantFamilyFieldsRead | null) ?? null;
    let batches: FoliageBatches | null = null;
    let farBillboards: FarBillboards | null = null;
    let lastQuality = "";
    let painted: Painted | null = null;
    // Materials with a water line (PLE-03) read this world's lake levels.
    const untrackWaterLines = trackWaterLines(lakeShapes(ctx.world.services));
    // Lake bed surfaces (PLE-06a); the slot materials are read here (render cannot see the material feature).
    const beds = createLakeBeds({
      parent: ctx.root, resources: ctx.resources,
      // A new bed compiles in the host's warmup queue before it draws.
      ...(ctx.prepare ? { prepare: (objects: readonly Object3D[]) => ctx.prepare!(objects) } : {}),
      ...(ctx.terrainWaterEffects ? { waterEffects: ctx.terrainWaterEffects } : {}),
      readMaterial: async (guid, keys) => {
        keys.push(resourceKey.json(guid));
        const result = normalizeJsonAsset(MaterialAssetType, await ctx.resources.json(guid), { strict: false });
        if (!result.value) throw new Error(result.issues.map((issue) => `${issue.path} ${issue.message}`).join("; ") || "unreadable");
        return result.value as unknown as LakeBedMaterialFields;
      },
    });
    // Model-space convex hulls of the colliding types, by type GUID (filled as types are read).
    const hullsByType = new Map<string, readonly ArrayLike<number>[]>();
    let collision: FoliageCollision | null = null;
    const collisionHost = (): FoliageCollision | null => {
      if (collision) return collision;
      const source = ctx.world.services.get(StaticCollisionSourceKey);
      if (!source) return null;
      return collision = new FoliageCollision({
        source, hulls: (typeId) => hullsByType.get(typeId.split("@")[0]!) ?? [],
        warn: (message) => console.warn(`forge render: ${message}`),
      });
    };
    /** The model's convex hulls from its import settings (the rock generator writes one); none when collision is off. */
    const modelHulls = (mesh: string): readonly ArrayLike<number>[] => {
      const settings = ctx.world.services.get(PreparedPhysicsKey)?.model?.(mesh)?.settings as { enabled?: boolean; convex?: { points?: number[] }[] } | undefined;
      if (!settings || settings.enabled === false) return [];
      return (settings.convex ?? []).flatMap(({ points }) => (Array.isArray(points) && points.length >= 12 ? [points] : []));
    };
    // Development measurements stop the per-frame work for a baseline (`FoliageProbe.setActive`).
    let active = true;
    // One worker pool per world: rings come and go (an edit restarts one), their terrains with them.
    let cellGenerator: FoliageCellGenerator | null = null;
    // Lake ecosystem fields by lake (PLE-01): every generator gets them, also one created after the field.
    const lakeFields = new Map<ActorId, LakeWaterField>();
    const withFields = (created: FoliageCellGenerator): FoliageCellGenerator => {
      for (const [lake, field] of lakeFields) created.setWater(lake, field);
      return created;
    };
    const setLakeField = (lake: ActorId, field: LakeWaterField | null): void => {
      if (field) lakeFields.set(lake, field);
      else lakeFields.delete(lake);
      cellGenerator?.setWater(lake, field);
      farGenerator?.setWater(lake, field);
    };
    const generator = (): FoliageCellGenerator => (cellGenerator ??= withFields(createFoliageCellGenerator(foliageWorkerCount())));
    // Far billboard blocks have their own worker: a block takes far longer than a ring cell.
    let farGenerator: FoliageCellGenerator | null = null;
    const blockGenerator = (): FoliageCellGenerator => (farGenerator ??= withFields(createFoliageCellGenerator()));
    tagFoliage(group, {
      ring() {
        let rings = 0, cells = 0, instances = 0, pending = 0;
        for (const entry of placed.values()) {
          if (!entry.ring) continue;
          const snapshot = entry.ring.snapshot();
          rings += 1; cells += snapshot.cells; instances += snapshot.instances; pending += snapshot.pending;
        }
        return { rings, cells, instances, pending };
      },
      far() {
        let blocks = 0, instances = 0;
        for (const entry of placed.values()) {
          const snapshot = entry.far?.snapshot();
          if (snapshot) { blocks += snapshot.blocks; instances += snapshot.instances; }
        }
        return { blocks, instances };
      },
      batches: () => [...(batches?.batches ?? []), ...(farBillboards?.batches ?? [])],
      painted: () => painted?.view.snapshot() ?? null,
      setActive: (next) => { active = next; },
    });

    const foliageOf = (actor: WorldActor): LandscapeFoliageData | null => {
      for (const component of Object.values(actor.components)) {
        if (parseComponentTypeTag(component.type)?.name === LandscapeFoliage.name) return component as unknown as LandscapeFoliageData;
      }
      return null;
    };

    const ecosystemOf = (actor: WorldActor): LakeEcosystemData | null => {
      for (const component of Object.values(actor.components)) {
        if (parseComponentTypeTag(component.type)?.name === LakeEcosystem.name) return component as unknown as LakeEcosystemData;
      }
      return null;
    };
    /** The bed a lake draws: its profile's, with the lake's own edge and material (PLE-06a). */
    const lakeBedOf = (lake: LakePlacement): LakeBedProfile | null => {
      const { data } = lake;
      if (!lake.profileBed || data.bed === false) return null;
      return withLakeBedOverrides(lake.profileBed, {
        edge: data.bedEdge ?? { override: false, start: 0, end: 0, noiseScale: 1 },
        material: data.bedMaterial as string | null | undefined,
      });
    };
    /** The component without its bed fields: a change outside them grows the ecosystem again. */
    const ecosystemKey = (data: LakeEcosystemData | null): string => {
      if (!data) return "null";
      const { bed: _bed, bedEdge: _edge, bedMaterial: _material, ...rest } = data;
      return JSON.stringify(rest);
    };
    const readProfile = (raw: unknown): LakeEcosystemProfileData | null =>
      (normalizeJsonAsset(LakeEcosystemProfileAssetType, raw, { strict: false }).value as unknown as LakeEcosystemProfileData | null) ?? null;
    // Lake shapes come from the water binding; a new shape rebuilds its ecosystem's field.
    const shapes = lakeShapes(ctx.world.services);
    // Floating plants (PLE-04) ride the lakes' waves: one table for every floating batch.
    const floatingWaves = createFloatingWaves(shapes);
    // Submerged plants (PLE-05) sway in the water on the same clock.
    const submergedFoliage = createSubmergedFoliage();

    /** Asks for the lake's shared field (built off the frame) and hands it to the generators; the ring restarts in `sync`. */
    const buildField = (entry: Placed, lake: LakePlacement): void => {
      const shape = shapes.get(entry.actor);
      if (!shape || shape.version === lake.fieldVersion || shape.version === lake.building) return;
      const abort = new AbortController();
      lake.abort?.abort();
      lake.abort = abort;
      lake.building = shape.version;
      void shapes.field(shape).then((field) => {
        if (abort.signal.aborted || entry.removed) return;
        setLakeField(entry.actor, field);
        lake.terrain = shape.terrain;
        lake.fieldVersion = shape.version;
      }).catch((error: unknown) => {
        // A replaced shape cancels its build: the next frame asks for the new one.
        const replaced = (error instanceof Error && error.name === "AbortError") || shapes.get(entry.actor)?.version !== shape.version;
        if (!abort.signal.aborted && !replaced) console.warn(`forge render: lake ecosystem field ${entry.actor}: ${String(error)}`);
      }).finally(() => {
        if (lake.abort === abort) { lake.abort = null; lake.building = 0; }
      });
    };

    // New batches compile in the host's warmup queue before they draw (render/gpu/prewarmBatch.ts).
    const prepare = ctx.prepare ? (objects: readonly Object3D[]) => ctx.prepare!(objects) : null;
    const ensureBatches = (camera: Camera): FoliageBatches | null => {
      if (batches || !ctx.gpuDriven) return batches;
      batches = createFoliageBatches({
        gpuDriven: ctx.gpuDriven, resources: ctx.resources, parent: group,
        quality: { cullScale: ctx.quality().foliageCullDistanceScale, verticalFov: fovOf(camera) }, wind: plants.wind, plants,
        floating: floatingWaves.shading, submerged: submergedFoliage,
        ...(ctx.surfaceWeather ? { weather: ctx.surfaceWeather } : {}),
        ...(prepare ? { prepare } : {}),
      });
      farBillboards = createFarBillboards({
        gpuDriven: ctx.gpuDriven, resources: ctx.resources, parent: group, cullScale: ctx.quality().foliageCullDistanceScale, plants,
        ...(prepare ? { prepare } : {}),
      });
      // An atlas came in: the tints use its colour (sent at the next plan).
      farBillboards.onLook(() => {
        for (const entry of placed.values()) {
          if (!entry.far) continue;
          entry.far.refreshTint();
          entry.planned = null;
        }
      });
      return batches;
    };

    /** Reads Foliage Types (their keys go to `keys`, released by the caller); null: not drawn. */
    const readTypes = async (guids: readonly string[], keys: string[]): Promise<Map<string, LoadedType | null>> => {
      const types = new Map<string, LoadedType | null>();
      await Promise.all([...new Set(guids)].map(async (guid) => {
        keys.push(resourceKey.json(guid));
        try {
          const raw = await ctx.resources.json(guid);
          const override = typeOverrides.get(guid);
          const result = normalizeJsonAsset(FoliageTypeAssetType, override ? { ...(raw as object), ...override } : raw, { strict: false });
          if (!result.value) throw new Error(result.issues.map((issue) => `${issue.path} ${issue.message}`).join("; ") || "unreadable");
          const data = result.value as unknown as FoliageTypeData;
          const family = typeof data.family === "string" && data.family.length > 0
            ? await readFamilyPrototype(ctx.resources, data.family, data.prototype, keys, readFamily) : null;
          const draw = foliageTypeDraw(guid, data, family);
          if (!draw) { types.set(guid, null); return; }
          if (data.collision && typeof data.mesh === "string" && data.mesh) hullsByType.set(guid, modelHulls(data.mesh));
          const far: FarBillboardType | null = foliageRuleHasFarBillboards({ cullEnd: data.cullEnd, farDistance: data.far.distance })
            ? { id: guid, mesh: draw.mesh, impostor: draw.impostor ?? null, plant: draw.plant ?? null, cullStart: data.cullStart, cullEnd: data.cullEnd, farDistance: data.far.distance } : null;
          types.set(guid, { data, far, draw: far ? { ...draw, fadeSpread: 0 } : draw });
        } catch (error) {
          console.warn(`forge render: foliage type ${guid} not drawn: ${String(error)}`);
          types.set(guid, null);
        }
      }));
      return types;
    };

    const loadTypes = async (entry: Placed): Promise<void> => {
      if (entry.lake) {
        const lake = entry.lake, guid = lake.data.profile as string;
        entry.keys.push(resourceKey.json(guid));
        let profile: LakeEcosystemProfileData | null = null;
        try { profile = readProfile(await ctx.resources.json(guid)); }
        catch (error) { console.warn(`forge render: lake ecosystem profile ${guid} not read: ${String(error)}`); }
        if (entry.removed) return;
        const compiled = profile ? lakeEcosystemRules(entry.actor, lake.data, profile.layers.map((layer) => ({
          ...layer, foliageType: typeof layer.foliageType === "string" && layer.foliageType ? layer.foliageType : null,
        }))) : { rules: [], skipped: [] };
        const types = await readTypes(compiled.rules.map((rule) => rule.foliageType), entry.keys);
        // Layers round a large rock (PLE-03) work its instances out from its rule and type.
        const resolved = resolveLakeEcosystemAround(compiled.rules, (guid) => {
          const type = types.get(guid);
          return type ? foliageTypeParamsOf(type.data as unknown as FoliageTypeAssetFields) : null;
        });
        for (const { layer, reason } of [...compiled.skipped, ...resolved.skipped]) console.warn(`forge render: lake ecosystem ${entry.actor} layer ${layer}: ${reason}`);
        lake.rules = resolved.rules;
        lake.openWater = profile?.openWater ?? 1;
        lake.submergedVisibility = profile?.submergedVisibility ?? SUBMERGED_VISIBILITY;
        lake.profileBed = profile?.bed?.enabled ? profile.bed as unknown as LakeBedProfile : null;
        lake.bed = lakeBedOf(lake);
        if (!entry.removed) entry.types = types;
        return;
      }
      const types = await readTypes(entry.rules.flatMap((rule) => (rule.foliageType ? [rule.foliageType as string] : [])), entry.keys);
      if (!entry.removed) entry.types = types;
    };

    const dropPainted = (): void => {
      if (!painted) return;
      painted.view.dispose();
      painted.busy?.();
      for (const key of painted.keys) ctx.resources.release(key);
      painted = null;
    };

    /** The level has painted foliage, saved or being painted (5d step 6). */
    const paintable = (source: LevelFoliageSource | undefined): boolean =>
      source !== undefined && ((source.index?.cells.length ?? 0) > 0 || [...(source.edits?.keys() ?? [])].length > 0);

    /** The level's painted foliage, (re)started when its source or revision changes. */
    const syncPainted = (target: FoliageBatches, center: readonly [number, number]): void => {
      const source = ctx.world.services.get(LevelFoliageSourceKey);
      if (painted && (painted.source !== source || painted.revision !== source?.revision)) dropPainted();
      if (!painted && source && paintable(source)) {
        const keys: string[] = [];
        painted = {
          source, revision: source.revision, keys, busy: ctx.resources.busy(),
          view: new PaintedFoliageView({
            source, batches: target,
            loadRange: ctx.world.services.get(LevelSettingsKey)?.current.loadRange ?? 384,
            loadTypes: async (guids) => new Map([...(await readTypes(guids, keys))].map(([guid, type]) => [guid, type?.draw ?? null])),
          }),
        };
      }
      if (!painted) return;
      painted.view.update(center);
      const busy = painted.view.busy();
      if (!busy && painted.busy) {
        const release = painted.busy;
        painted.busy = null;
        void target.ready().then(release);
      } else if (busy && !painted.busy) {
        painted.busy = ctx.resources.busy();
      }
    };

    const lakeRuleDraws = (rules: readonly LakeEcosystemRule[], terrain: FoliageFarTerrain, types: Map<string, LoadedType | null>): RuleDraw[] => rules.flatMap((rule): RuleDraw[] => {
      const type = types.get(rule.foliageType);
      if (!type) return [];
      const { data } = type, params = foliageTypeParamsOf(data as unknown as FoliageTypeAssetFields);
      // A colliding layer is not thinned with distance or quality: its collision does not change with them
      // (a One per Cluster layer never thins).
      const full = data.collision && !rule.rule.cluster?.centre;
      // A floating layer's instances ride the lake's waves (PLE-04): a draw of their own, no far billboards.
      const floating = rule.rule.water?.anchor === "surface";
      const draw: FoliageTypeDraw = floating ? { ...type.draw, id: `${type.draw.id}#floating`, floating: true } : type.draw;
      // A submerged type (PLE-05) has no far billboards: the water hides it long before.
      const far = floating || type.draw.underwater ? null : type.far;
      return [{ source: { id: rule.id, rule: rule.rule, terrain, typeId: draw.id, type: params, cullStart: data.cullStart, cullEnd: data.cullEnd, farDistance: far?.farDistance ?? 0, ...(full ? { full: true } : {}) }, draw, far }];
    });

    /** A lake's rules with its floating layers thinned to keep the profile's open water (PLE-04), from its field. */
    const openWaterRules = (entry: Placed, lake: LakePlacement, types: Map<string, LoadedType | null>): LakeEcosystemRule[] => {
      const field = lakeFields.get(entry.actor), shape = shapes.get(entry.actor);
      let rules = lake.rules ?? [];
      // The submerged zone grows no deeper than the bed can be seen (PLE-05).
      if (shape?.clarity) {
        const capped = capSubmergedRules(rules, lakeVisibleDepth(shape.clarity, lake.submergedVisibility));
        for (const layer of capped.dropped) console.warn(`forge render: lake ecosystem ${entry.actor} layer ${layer}: deeper than the water shows`);
        rules = capped.rules;
      }
      if (!field || !shape || !rules.some(({ rule }) => isFloatingRule(rule))) return rules;
      const cover = lakeFloatingCover(field, shape.input.heights, rules.flatMap(({ rule, foliageType }) => {
        const type = types.get(foliageType);
        if (!type || !isFloatingRule(rule)) return [];
        const params = foliageTypeParamsOf(type.data as unknown as FoliageTypeAssetFields);
        return [{ rule, radius: type.data.radius, scaleMin: params.scaleMin[0], scaleMax: params.scaleMax[0] }];
      }));
      return scaleFloatingRules(rules, lakeOpenWaterScale(cover, lake.openWater));
    };

    const ruleDraws = (entry: Placed, terrain: FoliageFarTerrain, types: Map<string, LoadedType | null>): RuleDraw[] => entry.lake ? lakeRuleDraws(openWaterRules(entry, entry.lake, types), terrain, types) : entry.rules.flatMap((rule): RuleDraw[] => {
      const type = typeof rule.foliageType === "string" ? types.get(rule.foliageType) : undefined;
      if (!type) return [];
      const { data } = type, reach = foliageStandReach(rule.stand);
      const params = foliageTypeParamsOf(data as unknown as FoliageTypeAssetFields);
      const source = { id: rule.id, rule: foliageRuleParamsOf(rule), terrain };
      if (!reach) {
        const { cullStart, cullEnd } = data;
        return [{ source: { ...source, typeId: type.draw.id, type: params, cullStart, cullEnd, farDistance: type.far?.farDistance ?? 0 }, draw: type.draw, far: type.far }];
      }
      const { cullStart, cullEnd, far: farDistance, tint } = reach;
      const id = `${type.draw.id}@${cullEnd}-${farDistance}-${reach.detail}`;
      const far: FarBillboardType | null = farDistance > 0
        ? { id, mesh: type.draw.mesh, impostor: type.draw.impostor ?? null, plant: type.draw.plant ?? null, cullStart, cullEnd, farDistance } : null;
      // The billboards take the impostor's place: the ring draws meshes to its reach.
      const draw: FoliageTypeDraw = { ...type.draw, id, cullStart, cullEnd, fadeSpread: 0, stand: { lodScale: reach.detail }, ...(far ? { impostor: null } : {}) };
      return [{ source: { ...source, typeId: id, type: { ...params, farTint: tint }, cullStart, cullEnd, farDistance, full: true }, draw, far }];
    });

    /** The far billboards and tint of a placement's rules; null when no rule has either. */
    const startFar = (entry: Placed, draws: readonly RuleDraw[], target: FarBillboards): FoliageFar | null => {
      const rules = draws.filter(({ source, far }) => far || (source.type.farTint ?? 0) > 0);
      if (rules.length === 0) return null;
      const prefix = `${entry.actor}/`;
      const types = new Map(draws.map(({ source, far }) => [source.typeId, far]));
      return new FoliageFar({
        rules: rules.map(({ source }) => source),
        generator: blockGenerator(),
        warn: (message) => console.warn(`forge render: foliage: ${message}`),
        sink: {
          set(owner, typeId, matrices, count) {
            const far = types.get(typeId);
            if (!far) return 0;
            target.set(far, prefix + owner, matrices.subarray(0, count * 16));
            return count;
          },
          remove(owner) {
            target.remove(prefix + owner);
          },
        },
        look: (typeId) => target.look(typeId),
        tint: (terrainId, tint) => terrainSurface(ctx.scene, terrainId as ActorId)?.setFarTint(tint),
      });
    };

    const startRing = (entry: Placed, draws: readonly RuleDraw[], target: FoliageBatches): FoliageRing => {
      const prefix = `${entry.actor}/`;
      const types = new Map(draws.map(({ draw }) => [draw.id, draw]));
      return new FoliageRing({
        rules: draws.map(({ source }) => source),
        generator: generator(),
        sink: {
          set(owner, typeId, matrices, count) {
            const draw = types.get(typeId);
            if (!draw) return 0;
            // A floating instance carries the water's depth under it in its seed (the waves fade in the shallows);
            // a submerged one the water over it (PLE-05: a plant taller than that is pressed under the surface).
            const shape = draw.floating || draw.underwater ? shapes.get(entry.actor) : null;
            const seeds = !shape ? undefined : draw.floating ? floatingSeeds(shape.input, matrices, count) : submergedSeeds(shape.input, matrices, count);
            target.set(draw, prefix + owner, matrices.subarray(0, count * 16), seeds);
            const host = collisionHost();
            if (host?.collides(typeId)) host.set(entry.actor, prefix + owner, typeId, matrices, count);
            return count;
          },
          remove(owner) {
            target.remove(prefix + owner);
            collision?.remove(prefix + owner);
          },
        },
        warn: (message) => console.warn(`forge render: foliage: ${message}`),
      });
    };

    // The placements' actors, so a development override can grow them again.
    const actors = new Map<ActorId, WorldActor>();
    const regrow = (): void => {
      for (const actor of [...actors.values()]) { remove(actor.id); add(actor); }
    };
    overrideListeners.add(regrow);

    const add = (actor: WorldActor): void => {
      const ecosystem = ecosystemOf(actor);
      if (ecosystem?.enabled && typeof ecosystem.profile === "string" && ecosystem.profile) {
        actors.set(actor.id, actor);
        const entry: Placed = {
          actor: actor.id, rules: [], lake: { data: ecosystem, profileBed: null, rules: null, terrain: null, fieldVersion: 0, building: 0, abort: null, bed: null, bedVersion: 0, openWater: 1, submergedVisibility: SUBMERGED_VISIBILITY },
          types: null, keys: [], ring: null, far: null, surfaceVersion: 0, planned: null, filling: true,
          busy: ctx.resources.busy(), removed: false,
        };
        placed.set(actor.id, entry);
        void loadTypes(entry);
        return;
      }
      const data = foliageOf(actor);
      if (!data || data.rules.length === 0) return;
      actors.set(actor.id, actor);
      const entry: Placed = {
        actor: actor.id, rules: data.rules, types: null, keys: [], ring: null, far: null, surfaceVersion: 0, planned: null, filling: true,
        busy: ctx.resources.busy(), removed: false,
      };
      placed.set(actor.id, entry);
      void loadTypes(entry);
    };

    const remove = (id: ActorId): void => {
      const entry = placed.get(id);
      if (!entry) return;
      placed.delete(id);
      actors.delete(id);
      entry.removed = true;
      if (entry.lake) {
        entry.lake.abort?.abort();
        setLakeField(id, null);
        beds.set(id, null);
      }
      entry.ring?.dispose();
      entry.ring = null;
      entry.far?.dispose();
      entry.far = null;
      entry.busy?.();
      entry.busy = null;
      for (const key of entry.keys) ctx.resources.release(key);
    };

    return {
      actorsAdded(actors) {
        for (const actor of actors) add(actor);
      },
      actorsRemoved(actors) {
        for (const actor of actors) remove(actor.id);
      },
      // Only a changed Landscape Foliage component (the Foliage tab's rules, F6) grows the ring again;
      // a moved or renamed terrain actor keeps it.
      actorsChanged(changes) {
        for (const { actor, previous } of changes) {
          const ecosystem = ecosystemOf(actor);
          if (JSON.stringify(foliageOf(previous)) === JSON.stringify(foliageOf(actor))
            && JSON.stringify(ecosystemOf(previous)) === JSON.stringify(ecosystem)) continue;
          // Only the lake's bed fields changed (PLE-06a): the bed is built again, the plants keep growing.
          const lake = placed.get(actor.id)?.lake;
          if (lake && ecosystem && JSON.stringify(foliageOf(previous)) === JSON.stringify(foliageOf(actor))
            && ecosystemKey(ecosystemOf(previous)) === ecosystemKey(ecosystem)) {
            lake.data = ecosystem;
            lake.bed = lakeBedOf(lake);
            lake.bedVersion = 0;
            actors.set(actor.id, actor);
            continue;
          }
          remove(actor.id);
          add(actor);
        }
      },
      sync(frame) {
        if (frame.camera) frame.camera.getWorldPosition(cameraPosition);
        plants.sync(frame, frame.dt, frame.camera ? cameraPosition : null);
        const waterSeconds = shapes.seconds(frame, frame.dt);
        floatingWaves.update(waterSeconds, frame.camera ? cameraPosition : null);
        submergedFoliage.update(waterSeconds, frame.camera ? cameraPosition : null);
        if (!frame.camera || !active) return;
        if (placed.size === 0 && !painted && !paintable(ctx.world.services.get(LevelFoliageSourceKey))) return;
        const target = ensureBatches(frame.camera);
        if (!target) return;
        const quality = ctx.quality();
        const fov = fovOf(frame.camera);
        const signature = `${quality.foliageCullDistanceScale}|${fov}`;
        if (signature !== lastQuality) {
          lastQuality = signature;
          target.setQuality({ cullScale: quality.foliageCullDistanceScale, verticalFov: fov });
          farBillboards?.setQuality(quality.foliageCullDistanceScale);
        }
        beds.sync(cameraPosition, quality.lakeBedDistance);
        const center: [number, number] = [cameraPosition.x, cameraPosition.z];
        const cellsUntil = performance.now() + CELLS_FRAME_MS;
        const moreCells = (): boolean => performance.now() < cellsUntil;
        syncPainted(target, center);
        for (const entry of placed.values()) {
          const lake = entry.lake;
          if (lake && lake.fieldVersion && !shapes.get(entry.actor)) {
            // The lake went dry, off or away: its plants go with its field.
            setLakeField(entry.actor, null);
            beds.set(entry.actor, null);
            lake.fieldVersion = 0;
            lake.bedVersion = 0;
            lake.terrain = null;
            entry.ring?.dispose();
            entry.ring = null;
            entry.far?.dispose();
            entry.far = null;
          }
          if (lake) buildField(entry, lake);
          const terrainId = lake ? lake.terrain : entry.actor;
          const surface = terrainId ? terrainSurface(ctx.scene, terrainId) : undefined;
          if (!entry.types || !surface) continue;
          if (lake && lake.fieldVersion && lake.bedVersion !== lake.fieldVersion) {
            const shape = shapes.get(entry.actor);
            lake.bedVersion = lake.fieldVersion;
            beds.set(entry.actor, shape && lake.bed && shape.version === lake.fieldVersion ? {
              terrain: shape.terrain, version: shape.version, input: shape.input, profile: lake.bed,
              gridOrigin: [surface.def.origin[0], surface.def.origin[2]],
            } : null);
          }
          // A lake ring restarts with a new field too (the shape's version: moved, re-levelled, terrain edited).
          const version = lake ? surface.version * 1_000_003 + lake.fieldVersion : surface.version;
          if (!entry.ring || entry.surfaceVersion !== version) {
            entry.ring?.dispose();
            entry.far?.dispose();
            entry.planned = null;
            // The far map's heights are relative to the datum; the far surface reads world heights.
            // A lake ring holds its own copy of the terrain in the generators: re-registering the terrain's
            // own id would drop the tiles its landscape ring already sent.
            const draws = ruleDraws(entry, {
              id: lake ? `${terrainId!}#${entry.actor}` : entry.actor, def: surface.def, tiles: surface.tiles, existingTiles: surface.existingTiles,
              global: worldGlobalMap(surface.global, surface.def.origin[1]),
            }, entry.types);
            entry.ring = startRing(entry, draws, target);
            entry.far = farBillboards ? startFar(entry, draws, farBillboards) : null;
            entry.surfaceVersion = version;
          }
          const plan = entry.planned;
          const qualityKey = `${quality.foliageCullDistanceScale}|${quality.grassDensity}`;
          const due = !plan || plan.quality !== qualityKey
            || plan.frames >= REPLAN_FRAMES || Math.hypot(center[0] - plan.x, center[1] - plan.z) >= REPLAN_DISTANCE;
          entry.ring.update(center, quality.foliageCullDistanceScale, quality.grassDensity, entry.filling ? Infinity : CELLS_PER_FRAME, moreCells, due);
          if (due) {
            entry.far?.update(center, quality.foliageCullDistanceScale, quality.grassDensity, entry.filling ? Infinity : FAR_BLOCKS_PER_PLAN);
            entry.planned = { x: center[0], z: center[1], quality: qualityKey, frames: 0 };
          } else {
            entry.far?.flush();
            plan.frames += 1;
          }
          const settled = surface.settled() && entry.ring.pending === 0 && (entry.far?.pending ?? 0) === 0;
          if (settled && entry.busy) {
            // The batches' models: readiness waits for them too.
            const release = entry.busy;
            entry.busy = null;
            void Promise.all([target.ready(), farBillboards?.ready()]).then(() => {
              release();
              entry.filling = false;
            });
          } else if (!settled && !entry.busy && !entry.filling) {
            entry.busy = ctx.resources.busy();
          }
        }
        if (collision) {
          const focus = ctx.world.services.get(TerrainPhysicsFocusKey)?.sources();
          collision.update(focus?.length ? focus.map(({ position }) => position) : [center]);
        }
      },
      dispose() {
        overrideListeners.delete(regrow);
        untrackWaterLines();
        floatingWaves.dispose();
        beds.dispose();
        for (const id of [...placed.keys()]) remove(id);
        dropPainted();
        collision?.dispose();
        collision = null;
        batches?.dispose();
        farBillboards?.dispose();
        farBillboards = null;
        cellGenerator?.dispose();
        cellGenerator = null;
        farGenerator?.dispose();
        farGenerator = null;
        batches = null;
        group.removeFromParent();
      },
    };
  },
});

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
//   it is shown anew (a reload after an edit). It keeps the terrain's tiles streamed in as far as its rings
//   grow (`requireTiles`): the billboards leave that ground to the models, so a ring cell whose tiles never
//   came was a bare band (1 km worlds: 128 m tiles streamed to 256 m under a forest that reaches 306 m).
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
// - Collision (K-PLE-4, PLE-03): a type with `collision` and model collision geometry blocks like a static
//   mesh of that model, for the ring's cells near the possessed pawn (the camera without one) and only where
//   the world has physics (engine/foliage/foliageCollision.ts). Painted foliage does not collide yet.
// - Water lines (PLE-03): the binding keeps the materials' lake level table (render/materials/waterLine.ts)
//   in step with the world's lakes, whatever draws the rock.
// - No lake bed mesh (user decision 2026-12-09, PLE-06a removed): the terrain's own bed is drawn alone.

import { Group, PerspectiveCamera, Vector3, type Camera, type Object3D } from "three/webgpu";
import { LevelSettingsKey, normalizeJsonAsset, type ActorId, type WorldActor } from "../../core/index.ts";
import { foliageRuleParamsOf, foliageStandReach, foliageTypeParamsOf, type FoliageTypeAssetFields } from "../../engine/foliage/foliageAsset.ts";
import type { FoliageCellGenerator } from "../../engine/foliage/foliageCellGenerator.ts";
import { foliageClearanceKey, foliageClearSplines, type FoliageWaterSource } from "../../engine/foliage/proceduralFoliage.ts";
import { clearingBox, foliageClearingQuery, foliageClearings, type FoliageClearing } from "../../engine/foliage/foliageClearing.ts";
import { TerrainEditingKey } from "../../engine/terrain/terrainEditing.ts";
import { groundPatchBounds, type GroundPatch } from "../../engine/terrain/terrainGround.ts";
import { FoliageFar, foliageRuleHasFarBillboards, worldGlobalMap, type FoliageFarRule, type FoliageFarTerrain } from "../../engine/foliage/foliageFarHost.ts";
import { waterRuleArea, waterRuleIsFull, waterRuleTouches } from "../../engine/foliage/foliageRuleCells.ts";
import { FoliageRing, type FoliageTouches } from "../../engine/foliage/foliageRingHost.ts";
import type { FoliageRingBounds } from "../../engine/world/foliageRing.ts";
import { LevelFoliageSourceKey, type LevelFoliageSource } from "../../engine/foliage/levelFoliageSource.ts";
import { plantWorld } from "../../render/plant/plantDrawing.ts";
import { readFamilyPrototype, type PlantFamilyFieldsRead } from "../../render/plant/plantFamilies.ts";
import { PlantFamilyAssetType } from "../plant/schema.ts";
import { createFarBillboards, seasonalFarTint, type FarBillboards, type FarBillboardType } from "../../render/foliage/farBillboards.ts";
import { WorldEnvironmentKey } from "../../engine/environment/worldEnvironmentRuntime.ts";
import { createFoliageBatches, type FoliageBatches, type FoliageTypeDraw } from "../../render/foliage/foliageBatches.ts";
import { foliageTypeDraw } from "../../render/foliage/foliageTypeDraw.ts";
import { PaintedFoliageView } from "../../render/foliage/paintedFoliageView.ts";
import { createFoliageCellGenerator, foliageWorkerCount } from "../../render/resources/foliageWorkerGenerator.ts";
import { resourceKey } from "../../render/resources/resourceCache.ts";
import { tagFoliage } from "../../render/sync/debugTags.ts";
import { defineRenderBinding } from "../../render/sync/renderBinding.ts";
import { componentWorldMatrix } from "../../render/sync/transforms.ts";
import { terrainSurface, type TerrainSurface } from "../../render/sync/terrainSurfaces.ts";
import { FoliageTypeAssetType, LandscapeFoliage, type FoliageTypeData, type LandscapeFoliageData } from "./schema.ts";
import { createFoliageCollisionHost } from "./collisionHost.ts";
import { createWaterObstacles } from "./waterObstacles.ts";
import { riverCounts, riverInstances, visitRiverInstances } from "./riverInstances.ts";
import { countRiver } from "./riverCount.ts";
import { readPlantingTiles } from "../../render/water/terrainWaterSource.ts";
import { terrainHeightAt } from "../../engine/terrain/terrainHeightQuery.ts";
import { riverObstacle, riverObstacles } from "../../engine/water/riverObstacles.ts";
import {
  compileWaterRules, componentNamed, isRiverWater, loadWaterProfile, lockTypes, profilesChanged, riverProblems, waterArea, waterEcosystemKinds,
  type WaterEcosystemData, type WaterEcosystemKind, type WaterEcosystemProfile,
} from "./waterEcosystems.ts";
import type { LakeEcosystemRule } from "../../engine/water/ecosystem/lakeEcosystemRules.ts";
import { TerrainPhysicsFocusKey, TerrainResidencyKey } from "../../engine/terrain/terrainResidency.ts";
import { lakeShapes } from "../../engine/water/ecosystem/lakeShapes.ts";
import { floatingSeeds } from "../../engine/water/ecosystem/lakeFloating.ts";
import { limitLakeEcosystemPlacement } from "../../engine/water/ecosystem/lakeEcosystemPlacement.ts";
import { createFloatingWaves } from "../../render/foliage/floatingFoliage.ts";
import { createRiverFloatingWaves, createStreamWaves } from "../../render/foliage/riverFloatingFoliage.ts";
import { riverFloatSeeds, type RiverFloatGrid } from "../../engine/water/ecosystem/riverFloating.ts";
import { riverShapes } from "../../engine/water/ecosystem/riverShapes.ts";
import { createSubmergedFoliage } from "../../render/foliage/submergedFoliage.ts";
import { SUBMERGED_VISIBILITY, submergedSeeds } from "../../engine/water/ecosystem/lakeSubmerged.ts";
import { riverMotionPadding, riverShoot } from "../../render/foliage/riverPlantMotion.ts";
import { trackWaterLines } from "../../render/materials/waterLine.ts";
import { RIVER_GRAVEL } from "../../engine/terrain/riverGround.ts";
import { riverSetTouches } from "../../engine/water/ecosystem/riverHabitatSet.ts";
import { prepareRiverBank } from "../../render/water/riverBank.ts";
import { RiverInactiveProfilesKey, RiverLockProblemsKey } from "../water/schema.ts";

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
  /** A water body's ecosystem (PLE-01, PRE-13a): its compiled rules once the profile is read, and its water. */
  readonly eco?: EcosystemPlacement;
  /** Types by GUID once read (null: failed or no model). */
  types: Map<string, LoadedType | null> | null;
  readonly keys: string[];
  ring: FoliageRing | null;
  ringDraws?: Map<string, FoliageTypeDraw>;
  riverWaves?: ReturnType<typeof createRiverFloatingWaves> & { grid: RiverFloatGrid };
  streamWaves?: ReturnType<typeof createStreamWaves>;
  farDraws?: Map<string, FarBillboardType | null>;
  tintRules?: readonly FoliageFarRule[];
  /** Far billboards and tint over the same terrain; null when no rule has any. */
  far: FoliageFar | null;
  /** The terrain surface it keeps tiles of (`requireTiles`). */
  surface: TerrainSurface | null;
  /** The terrain surface version the ring grows on. */
  surfaceVersion: number;
  generatedGround?: ReturnType<TerrainSurface["generatedGround"]>;
  clearance?: { revision: number; source: TerrainSurface["def"]["splines"]; key: string };
  /** Where and with which quality the ring was last planned, and the frames since. */
  planned: { x: number; z: number; quality: string; frames: number } | null;
  /** Until the first release: build every finished cell each frame. */
  filling: boolean;
  busy: (() => void) | null;
  removed: boolean;
}

interface EcosystemPlacement {
  readonly kind: WaterEcosystemKind;
  /** The component. */
  data: WaterEcosystemData;
  profile: WaterEcosystemProfile | null;
  loading: symbol | null;
  rulesChanged: boolean;
  /** Keep the compiler's skipped layers and problems with the rules they describe. */
  compiled: ReturnType<typeof compileWaterRules> | null;
  /** The terrain the body lies on and the shape version whose water the generator holds; null until built. */
  terrain: ActorId | null;
  waterVersion: number;
  /** The water being built for this shape version, and the last one that could not be built (not asked for again). */
  building: number;
  failed: number;
  abort: AbortController | null;
  bank?: { water: FoliageWaterSource; width: number; dispose(): void };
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

/** The cells with ground changed by these patches in them, or beside them: a plant reads its slope from two vertices around it. */
function groundTouches(changed: readonly GroundPatch[], spacing: number): FoliageTouches {
  const reach = 2 * spacing;
  const boxes = changed.map((patch) => {
    const ground = groundPatchBounds(patch, spacing);
    const [minX, minZ, maxX, maxZ] = clearingBox({ outline: patch.outline, clear: patch.clear ?? 0 });
    return [Math.min(ground.minX, minX) - reach, Math.min(ground.minZ, minZ) - reach, Math.max(ground.maxX, maxX) + reach, Math.max(ground.maxZ, maxZ) + reach] as const;
  });
  return (minX, minZ, maxX, maxZ) => boxes.some(([x0, z0, x1, z1]) => minX <= x1 && maxX >= x0 && minZ <= z1 && maxZ >= z0);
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
    const collisionHost = createFoliageCollisionHost(ctx.world.services);
    // Development measurements stop the per-frame work for a baseline (`FoliageProbe.setActive`).
    let active = true;
    // One worker pool per world: rings come and go (an edit restarts one), their terrains with them.
    let cellGenerator: FoliageCellGenerator | null = null;
    // Water data by body (PLE-01, PRE-13a): every generator gets it, also one created after it was built.
    const waters = new Map<ActorId, FoliageWaterSource>();
    const problems = riverProblems(ctx.world.services), lockProblems = riverProblems(ctx.world.services, RiverLockProblemsKey);
    const previous = ctx.world.services.get(RiverInactiveProfilesKey);
    const inactive = previous ?? new Map<ActorId, string>();
    if (!previous) ctx.world.services.provide(RiverInactiveProfilesKey, inactive);
    const instances = riverInstances(ctx.world.services);
    const near: NonNullable<typeof instances.near> = query => {
      const entry = placed.get(query.actor), eco = entry?.eco, surface = entry?.surface;
      if (!batches?.visitOwners || !entry?.ring || !surface || !eco?.compiled || eco.loading || eco.rulesChanged || entry.ring.pending
        || eco.kind.shape(query.actor)?.version !== eco.waterVersion || !("locks" in eco.data)) return;
      // The inspector can already show the next edit while the renderer is still drawing the last one.
      if (Object.entries(eco.data).some(([k, v]) => JSON.stringify(query.value[k]) !== JSON.stringify(v))) return;
      visitRiverInstances(query, eco.compiled.rules, model => ctx.modelBounds?.(model) ?? null,
        (x, z) => terrainHeightAt(surface.def, surface.tiles, x, z), batches.visitOwners, ctx.quality().foliageCullDistanceScale);
    };
    instances.near = near;
    // What already stands on a river's banks (PRE K3), by river: its ecosystem grows only round it.
    const wakes = riverObstacles(ctx.world.services);
    const obstacles = createWaterObstacles({
      wakes,
      modelBounds: (model) => ctx.modelBounds?.(model) ?? null,
      worldMatrix: (actor, key) => componentWorldMatrix(ctx.world, actor, key).elements,
    });
    const obstacleSets = new Map<ActorId, Float32Array>();
    const setObstacles = (body: ActorId, set: Float32Array | null): void => {
      if (set) obstacleSets.set(body, set);
      else { obstacleSets.delete(body); obstacles.forget(body); }
      cellGenerator?.setObstacles(body, set);
      farGenerator?.setObstacles(body, set);
    };
    const syncObstacles = (entry: Placed): void => {
      const water = waters.get(entry.actor), area = water && isRiverWater(water) ? waterArea(water) : undefined;
      const changed = area && obstacles.update(entry.actor, area);
      if (!changed) return;
      setObstacles(entry.actor, changed.obstacles);
      entry.ring?.invalidate(changed.touches);
      entry.far?.invalidate(changed.touches);
      entry.planned = null;
    };
    // Ground the game changed (terrain/terrainGround.ts): it grows again there, and nothing stands on what is kept clear.
    const residency = ctx.world.services.get(TerrainResidencyKey);
    let clearings: readonly FoliageClearing[] = foliageClearings(residency?.ground.all() ?? []);
    const counts = riverCounts(ctx.world.services);
    const count: NonNullable<typeof counts.count> = (actor, signal, value) => countRiver({
      placed, waters, obstacleSets, clearings: () => clearings, batches,
      get farBatches() { return farBillboards?.batches; },
      readMainCount: ctx.gpuDriven?.readMainCount,
      revision: id => ctx.world.services.get(TerrainEditingKey)?.find(id)?.session.waterRevision,
      readTiles: (id, surface, keys, abort, check) => readPlantingTiles(ctx, id, surface, keys, abort, check),
    }, actor, signal, value);
    counts.count = count;
    let cleared = foliageClearingQuery(clearings);
    const stopGround = residency?.ground.onChange((changed) => {
      clearings = foliageClearings(residency.ground.all());
      cleared = foliageClearingQuery(clearings);
      cellGenerator?.setClearings(clearings);
      farGenerator?.setClearings(clearings);
      const touches = groundTouches(changed, Math.max(1, ...[...residency.documents()].map(({ def }) => def.spacing)));
      for (const entry of placed.values()) {
        entry.ring?.invalidate(touches);
        entry.far?.invalidate(touches);
        entry.planned = null;
      }
      painted?.view.clearedChanged(touches);
    });
    const withWaters = (created: FoliageCellGenerator): FoliageCellGenerator => {
      if (clearings.length > 0) created.setClearings(clearings);
      for (const [body, water] of waters) created.setWater(body, water);
      for (const [body, set] of obstacleSets) created.setObstacles(body, set);
      return created;
    };
    const setWater = (body: ActorId, water: FoliageWaterSource | null): void => {
      const rivers = [waters.get(body), water].flatMap((source) => source && isRiverWater(source) ? [source] : []);
      if (water) waters.set(body, water);
      else waters.delete(body);
      // Its area may have changed: `sync` reads the obstacles in it again.
      if (obstacleSets.has(body)) setObstacles(body, null);
      cellGenerator?.setWater(body, water);
      farGenerator?.setWater(body, water);
      // The terrain's own plants keep out of this river's water (`avoidWater`): the cells it lay on and lies on grow again.
      for (const entry of placed.values()) {
        const touched = entry.eco ? [] : rivers.filter(({ terrain }) => terrain === entry.actor);
        if (!touched.length) continue;
        const touches = (...box: [number, number, number, number]): boolean => touched.some((river) => riverSetTouches(river, ...box));
        entry.ring?.invalidate(touches);
        entry.far?.invalidate(touches);
        entry.planned = null;
      }
    };
    const generator = (): FoliageCellGenerator => (cellGenerator ??= withWaters(createFoliageCellGenerator(foliageWorkerCount())));
    // Far billboard blocks have their own worker: a block takes far longer than a ring cell.
    let farGenerator: FoliageCellGenerator | null = null;
    const blockGenerator = (): FoliageCellGenerator => (farGenerator ??= withWaters(createFoliageCellGenerator()));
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
      placements: () => [...placed.values()].map((entry) => ({
        actor: entry.actor, water: entry.eco?.kind.label ?? null, loading: entry.ring === null, layers: entry.ring?.layers() ?? [],
      })),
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

    const foliageOf = (actor: WorldActor): LandscapeFoliageData | null => componentNamed(actor, LandscapeFoliage.name);
    const kinds = waterEcosystemKinds(ctx.world.services);
    const ecosystemOf = (actor: WorldActor): { kind: WaterEcosystemKind; data: WaterEcosystemData } | null => {
      for (const kind of kinds) {
        const data = kind.component(actor);
        if (data) return { kind, data };
      }
      return null;
    };
    const shapes = lakeShapes(ctx.world.services);
    const rivers = riverShapes(ctx.world.services);
    let waterSeconds = 0;
    // Floating plants (PLE-04) ride the lakes' waves: one table for every floating batch.
    const floatingWaves = createFloatingWaves(shapes);
    // Submerged plants (PLE-05) sway in the water on the same clock.
    const submergedFoliage = createSubmergedFoliage();

    // Habitat and profile arrive independently. Only a readable, active river on its current terrain owns a bank.
    const syncBank = (entry: Placed, eco: EcosystemPlacement): void => {
      const effects = ctx.terrainWaterEffects;
      const water = waters.get(entry.actor), terrain = eco.terrain;
      const width = eco.profile && "bankWidth" in eco.data && !inactive.has(entry.actor) ? eco.data.bankWidth : 0;
      if (eco.bank && eco.bank.water === water && eco.bank.width === width) return;
      if (eco.bank) { eco.bank.dispose(); delete eco.bank; }
      if (!effects || !terrain || !water || !isRiverWater(water) || !width) return;
      // A river with painted gravel and cut earth needs no second bank shading over them.
      const layers = terrainSurface(ctx.scene, terrain)?.def.layers;
      if (!layers || layers.some(({ id }) => id === RIVER_GRAVEL)) return;
      const abort = new AbortController(), done = ctx.resources.busy();
      const key = "bank/" + entry.actor;
      let release: (() => void) | undefined;
      eco.bank = { water, width, dispose() {
        abort.abort();
        effects.set(terrain, key, null);
        release?.();
      } };
      void prepareRiverBank(water, width, effects, abort.signal).then(bank => {
        if (!bank) return;
        if (abort.signal.aborted) { bank.dispose(); return; }
        release = bank.dispose;
        effects.set(terrain, key, bank);
      }).catch((error: unknown) => {
        if (!abort.signal.aborted) console.warn(`forge render: river bank ${entry.actor}: ${String(error)}`);
      }).finally(done);
    };

    /** Asks for the body's shared water data (built off the frame) and hands it to the generators; the ring restarts in `sync`. */
    const buildWater = (entry: Placed, eco: EcosystemPlacement): void => {
      const shape = eco.kind.shape(entry.actor);
      if (!shape || shape.version === eco.waterVersion || shape.version === eco.building || shape.version === eco.failed) return;
      const abort = new AbortController();
      eco.abort?.abort();
      eco.abort = abort;
      eco.building = shape.version;
      void eco.kind.water(entry.actor).then((water) => {
        if (abort.signal.aborted || entry.removed) return;
        eco.terrain = shape.terrain;
        eco.waterVersion = shape.version;
        setWater(entry.actor, water);
        if ("reaches" in eco.data && entry.types && !eco.loading) compileRules(entry, eco, entry.types);
      }).catch((error: unknown) => {
        // A replaced shape cancels its build: the next frame asks for the new one.
        const replaced = (error instanceof Error && error.name === "AbortError") || eco.kind.shape(entry.actor)?.version !== shape.version;
        if (abort.signal.aborted || replaced) return;
        eco.failed = shape.version;
        console.warn(`forge render: ${eco.kind.label} water ${entry.actor}: ${String(error)}`);
      }).finally(() => {
        if (eco.abort === abort) { eco.abort = null; eco.building = 0; }
      });
    };

    // New water holds readiness again before the water binding lets go of it, so the level never looks done in between.
    const stopShapes = kinds.map((kind) => kind.subscribe(() => {
      for (const entry of placed.values()) {
        if (entry.eco?.kind !== kind || entry.busy) continue;
        const shape = kind.shape(entry.actor);
        if (shape && shape.version !== entry.eco.waterVersion) entry.busy = ctx.resources.busy();
      }
    }));

    // New batches compile in the host's warmup queue before they draw (render/gpu/prewarmBatch.ts).
    const prepare = ctx.prepare ? (objects: readonly Object3D[]) => ctx.prepare!(objects) : null;
    const ensureBatches = (camera: Camera): FoliageBatches | null => {
      if (batches || !ctx.gpuDriven) return batches;
      batches = createFoliageBatches({
        gpuDriven: ctx.gpuDriven, resources: ctx.resources, parent: group,
        quality: { cullScale: ctx.quality().foliageCullDistanceScale, verticalFov: fovOf(camera) }, wind: plants.wind, plants,
        floating: floatingWaves.shading, submerged: submergedFoliage,
        ...(ctx.surfaceWeather ? { weather: ctx.surfaceWeather } : {}),
        ...(ctx.terrainSurfaceCache ? { sampleGround: ctx.terrainSurfaceCache.sample } : {}),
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
          if (data.collision && typeof data.mesh === "string" && data.mesh) collisionHost.cache(guid, data.mesh);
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

    const compileRules = (entry: Placed, eco: EcosystemPlacement, types: Map<string, LoadedType | null>): void => {
      const typeOf = (guid: string) => {
        const type = types.get(guid);
        return type ? { ...foliageTypeParamsOf(type.data as unknown as FoliageTypeAssetFields),
          underwaterHeight: type.draw.underwater?.height ?? 0,
          radius: type.data.radius, cullEnd: type.data.cullEnd, collision: type.data.collision } : null;
      };
      const compiled = compileWaterRules(entry.actor, eco.data, eco.profile, waters.get(entry.actor), typeOf, rivers.get(entry.actor)?.clarity);
      if (eco.data.profile && compiled.skipped.some(s => s.reason === "no river island")) inactive.set(entry.actor, eco.data.profile);
      else inactive.delete(entry.actor);
      if (compiled.problems?.length) problems.set(entry.actor, compiled.problems);
      else problems.delete(entry.actor);
      if (compiled.lockProblems?.length) lockProblems.set(entry.actor, compiled.lockProblems);
      else lockProblems.delete(entry.actor);
      for (const { layer, reason } of compiled.skipped) {
        if (reason !== "zero density") console.warn(`forge render: ${eco.kind.label} ${entry.actor} layer ${layer}: ${reason}`);
      }
      eco.compiled = compiled;
      eco.rulesChanged = true;
    };

    const releaseKeys = (keys: readonly string[]): void => {
      for (const key of keys) ctx.resources.release(key);
    };

    const loadTypes = async (entry: Placed): Promise<void> => {
      const eco = entry.eco;
      const keys: string[] = [];
      if (eco) {
        const request = Symbol();
        eco.loading = request;
        entry.busy ??= ctx.resources.busy();
        const current = () => !entry.removed && eco.loading === request;
        const profile = await loadWaterProfile(eco.kind, eco.data, guid => {
          keys.push(resourceKey.json(guid));
          return ctx.resources.json(guid);
        }, message => { if (current()) console.warn(message); });
        if (!current()) { releaseKeys(keys); return; }
        const types = await readTypes([...(profile?.foliageTypes ?? []), ...lockTypes(eco.data)], keys);
        if (!current()) { releaseKeys(keys); return; }
        releaseKeys(entry.keys);
        entry.keys.splice(0, entry.keys.length, ...keys);
        eco.loading = null;
        eco.profile = profile;
        entry.types = types;
        compileRules(entry, eco, types);
        return;
      }
      const types = await readTypes(entry.rules.flatMap((rule) => (rule.foliageType ? [rule.foliageType as string] : [])), keys);
      if (entry.removed) { releaseKeys(keys); return; }
      entry.keys.push(...keys);
      entry.types = types;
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
            source, batches: target, cleared: (x, z) => cleared?.(x, z) ?? false,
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

    const ecosystemRuleDraws = (entry: Placed, rules: readonly LakeEcosystemRule[], terrain: FoliageFarTerrain, types: Map<string, LoadedType | null>, bodyArea?: FoliageRingBounds): RuleDraw[] => rules.flatMap((rule): RuleDraw[] => {
      const area = waterRuleArea(rule.rule, bodyArea);
      const type = types.get(rule.foliageType);
      if (!type) return [];
      const { data } = type, params = foliageTypeParamsOf(data as unknown as FoliageTypeAssetFields);
      const full = waterRuleIsFull(rule.rule, data.collision);
      // A floating layer keeps its mesh LODs and wave seeds in one batch (PLE-04 / PLE-09).
      const floating = rule.rule.water?.anchor === "surface";
      const water = waters.get(entry.actor), touches = waterRuleTouches(rule.rule, water);
      const river = water && isRiverWater(water) ? rivers.get(entry.actor) : undefined;
      if (floating && river && !entry.riverWaves) return [];
      const height = rule.rule.water?.streamHeight;
      const shoot = river && !floating && (height || rule.rule.water?.alignToFlow || type.draw.underwater)
        ? riverShoot(type.draw, height) : undefined;
      if (shoot && !entry.streamWaves) return [];
      const pad = river && (shoot || floating) ? riverMotionPadding(shoot, river.waves?.waveHeight ?? 0, data.scaleMin) : 0;
      const draw: FoliageTypeDraw = shoot ? { ...type.draw, motionPadding: pad,
        id: type.draw.id + "#stream/" + shoot.waterline + "@" + entry.actor, floating: entry.streamWaves!.shading(shoot) }
        : floating ? { ...type.draw,
        id: type.draw.id + "#floating" + (river ? "@" + entry.actor : ""),
        ...(river ? { motionPadding: pad } : {}),
        floating: river ? entry.riverWaves!.shading : true } : type.draw;
      // A submerged type (PLE-05) has no far billboards: the water hides it long before.
      const far = shoot || floating || type.draw.underwater ? null : type.far;
      return [{ source: { id: rule.id, rule: rule.rule, terrain, typeId: draw.id, type: params, cullStart: data.cullStart, cullEnd: data.cullEnd, farDistance: far?.farDistance ?? 0, ...(full ? { full: true } : {}), ...(area ? { area } : {}), ...(touches ? { touches } : {}) }, draw, far }];
    });

    /** A lake's rules with its floating layers thinned to keep the profile's open water (PLE-04), from its field; a river's as compiled. */
    const openWaterRules = (entry: Placed, eco: EcosystemPlacement, types: Map<string, LoadedType | null>): LakeEcosystemRule[] => {
      const water = waters.get(entry.actor), shape = shapes.get(entry.actor);
      if (water && isRiverWater(water)) return eco.compiled?.rules ?? [];
      const { rules, dropped } = limitLakeEcosystemPlacement(eco.compiled?.rules ?? [], water, shape?.input.heights, (id) => {
        const data = types.get(id)?.data;
        return data ? { ...foliageTypeParamsOf(data as unknown as FoliageTypeAssetFields), radius: data.radius } : null;
      }, eco.profile?.openWater ?? 1, eco.profile?.submergedVisibility ?? SUBMERGED_VISIBILITY, shape?.clarity);
      for (const layer of dropped) console.warn(`forge render: ${eco.kind.label} ${entry.actor} layer ${layer}: deeper than the water shows`);
      return rules;
    };

    const ruleDraws = (entry: Placed, terrain: FoliageFarTerrain, types: Map<string, LoadedType | null>): RuleDraw[] => entry.eco ? ecosystemRuleDraws(entry, openWaterRules(entry, entry.eco, types), terrain, types, waterArea(waters.get(entry.actor))) : entry.rules.flatMap((rule): RuleDraw[] => {
      const type = typeof rule.foliageType === "string" ? types.get(rule.foliageType) : undefined;
      if (!type) return [];
      const { data } = type, reach = foliageStandReach(rule.stand);
      const params = foliageTypeParamsOf(data as unknown as FoliageTypeAssetFields);
      // A land plant does not stand in a river whose ecosystem is on; stones and litter may.
      const land = Boolean(data.family) && !type.draw.underwater;
      const source = { id: rule.id, rule: { ...foliageRuleParamsOf(rule), ...(land ? { avoidWater: true } : {}) }, terrain };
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
      return new FoliageFar({
        rules: rules.map(({ source }) => source),
        generator: blockGenerator(),
        warn: (message) => console.warn(`forge render: foliage: ${message}`),
        sink: {
          set(owner, typeId, matrices, count) {
            const far = entry.farDraws?.get(typeId);
            if (!far) return 0;
            target.set(far, prefix + owner, matrices.subarray(0, count * 16));
            return count;
          },
          remove(owner) {
            target.remove(prefix + owner);
          },
        },
        look: (typeId) => target.look(typeId),
        tint: (terrainId, tint) => terrainSurface(ctx.scene, terrainId as ActorId)?.setFarTint(
          tint && entry.tintRules ? seasonalFarTint(tint, entry.tintRules, target, id => entry.ringDraws?.get(id)?.plant) : tint,
        ),
      });
    };

    /** Keeps `surface`'s tiles streamed in as far as the placement's ring reads them; null: no longer. */
    const requireTiles = (entry: Placed, surface: TerrainSurface | null, metres = 0): void => {
      if (entry.surface !== surface) entry.surface?.requireTiles(entry.actor, 0);
      entry.surface = surface;
      surface?.requireTiles(entry.actor, metres);
    };

    const startRing = (entry: Placed, draws: readonly RuleDraw[], target: FoliageBatches): FoliageRing => {
      const prefix = `${entry.actor}/`;
      return new FoliageRing({
        rules: draws.map(({ source }) => source),
        generator: generator(),
        sink: {
          set(owner, typeId, matrices, count) {
            const draw = entry.ringDraws?.get(typeId);
            if (!draw) return 0;
            if (typeof draw.floating === "function" && entry.streamWaves?.owns(draw.floating)) {
              const stream = entry.streamWaves.set(owner, matrices, count);
              target.set(draw, prefix + owner, stream.matrices, stream.seeds);
              return stream.seeds.length;
            }
            // A floating instance carries the water's depth under it in its seed (the waves fade in the shallows);
            // a submerged one the water over it (PLE-05: a plant taller than that is pressed under the surface).
            const shape = draw.floating || draw.underwater ? shapes.get(entry.actor) : null;
            const body = entry.eco && waters.get(entry.actor), river = body && isRiverWater(body) ? body : null;
            const seeds = typeof draw.floating === "function" ? riverFloatSeeds(entry.riverWaves!.grid, matrices, count)
              : !shape ? undefined : draw.floating ? floatingSeeds(shape.input, matrices, count) : submergedSeeds(shape.input, matrices, count);
            target.set(draw, prefix + owner, matrices.subarray(0, count * 16), seeds);
            // Keep the LOD0 footprint, independent of the GPU's choice of mesh or billboard.
            if (river && !draw.floating && !draw.plant && !draw.sway && !draw.underwater) {
              const bounds = ctx.modelBounds?.(draw.mesh);
              const items = [];
              if (bounds) for (let i = 0; i < count; i++) {
                const obstacle = riverObstacle([...bounds.min], [...bounds.max], matrices.subarray(i * 16, i * 16 + 16), true);
                if (obstacle && Math.max(obstacle.a, obstacle.b) >= 0.1) items.push(obstacle);
              }
              wakes.set(prefix + owner, items);
            } else if (entry.eco) wakes.set(prefix + owner, []);
            const host = collisionHost.acquire();
            if (host?.collides(typeId)) host.set(entry.actor, prefix + owner, typeId, matrices, count);
            return count;
          },
          remove(owner) {
            target.remove(prefix + owner);
            entry.streamWaves?.remove(owner);
            collisionHost.current?.remove(prefix + owner);
            wakes.set(prefix + owner, []);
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
      if (ecosystem?.data.enabled && (ecosystem.data.profile || ("locks" in ecosystem.data && ecosystem.data.locks.length))) {
        actors.set(actor.id, actor);
        const entry: Placed = {
          actor: actor.id, rules: [], eco: { ...ecosystem, profile: null, loading: null, compiled: null, rulesChanged: false, terrain: null, waterVersion: 0, building: 0, failed: 0, abort: null },
          types: null, keys: [], ring: null, far: null, surface: null, surfaceVersion: 0, planned: null, filling: true,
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
        actor: actor.id, rules: data.rules, types: null, keys: [], ring: null, far: null, surface: null, surfaceVersion: 0, planned: null, filling: true,
        busy: ctx.resources.busy(), removed: false,
      };
      placed.set(actor.id, entry);
      void loadTypes(entry);
    };

    // A river's plants read its wave table: their batches go with it, after the ring let go of them.
    const dropRiverWaves = (entry: Placed): void => {
      const waves = entry.riverWaves;
      if (!waves) return;
      delete entry.riverWaves;
      batches?.retire((hook) => hook === waves.shading);
      waves.dispose();
    };
    const dropStreamWaves = (entry: Placed): void => {
      const waves = entry.streamWaves;
      if (!waves) return;
      delete entry.streamWaves;
      batches?.retire(waves.owns);
      waves.dispose();
    };

    const remove = (id: ActorId): void => {
      const entry = placed.get(id);
      if (!entry) return;
      placed.delete(id);
      actors.delete(id);
      entry.removed = true;
      if (entry.eco) {
        entry.eco.abort?.abort();
        entry.eco.bank?.dispose();
        setWater(id, null);
        problems.delete(id);
        inactive.delete(id);
        lockProblems.delete(id);
      }
      requireTiles(entry, null);
      entry.ring?.dispose();
      dropRiverWaves(entry);
      dropStreamWaves(entry);
      entry.ring = null;
      entry.far?.dispose();
      entry.far = null;
      entry.busy?.();
      entry.busy = null;
      releaseKeys(entry.keys);
    };

    return {
      actorsAdded(actors) {
        obstacles.add(actors);
        for (const actor of actors) add(actor);
      },
      actorsRemoved(actors) {
        obstacles.remove(actors);
        for (const actor of actors) remove(actor.id);
      },
      // Only a changed Landscape Foliage component (the Foliage tab's rules, F6) grows the ring again;
      // a moved or renamed terrain actor keeps it.
      actorsChanged(changes) {
        obstacles.add(changes.map(({ actor }) => actor));
        for (const { actor, previous } of changes) {
          const ecosystem = ecosystemOf(actor)?.data ?? null;
          if (JSON.stringify(foliageOf(previous)) === JSON.stringify(foliageOf(actor))
            && JSON.stringify(ecosystemOf(previous)?.data ?? null) === JSON.stringify(ecosystem)) continue;
          const entry = placed.get(actor.id), eco = entry?.eco;
          if (entry && eco && ecosystem?.enabled && (ecosystem.profile || ("locks" in ecosystem && ecosystem.locks.length)) && eco.kind.component(actor)) {
            const profileChanged = profilesChanged(ecosystem, eco.data) || lockTypes(ecosystem).some(id => !entry.types?.has(id));
            eco.data = ecosystem;
            actors.set(actor.id, actor);
            if (profileChanged) void loadTypes(entry);
            else if (!eco.loading && entry.types) compileRules(entry, eco, entry.types);
            continue;
          }
          remove(actor.id);
          add(actor);
        }
      },
      sync(frame) {
        if (frame.cullCamera) frame.cullCamera.getWorldPosition(cameraPosition);
        plants.sync(frame, frame.dt, frame.cullCamera ? cameraPosition : null);
        waterSeconds = shapes.seconds(frame, frame.dt);
        floatingWaves.update(waterSeconds, frame.cullCamera ? cameraPosition : null);
        submergedFoliage.update(waterSeconds, frame.cullCamera ? cameraPosition : null);
        if (!frame.cullCamera || !active) return;
        if (placed.size === 0 && !painted && !paintable(ctx.world.services.get(LevelFoliageSourceKey))) return;
        const target = ensureBatches(frame.cullCamera);
        if (!target) return;
        farBillboards?.setSeason(ctx.world.services.get(WorldEnvironmentKey)?.controller.current() ?? null);
        const quality = ctx.quality();
        const fov = fovOf(frame.cullCamera);
        const signature = `${quality.foliageCullDistanceScale}|${fov}`;
        if (signature !== lastQuality) {
          lastQuality = signature;
          target.setQuality({ cullScale: quality.foliageCullDistanceScale, verticalFov: fov });
          farBillboards?.setQuality(quality.foliageCullDistanceScale);
        }
        const center: [number, number] = [cameraPosition.x, cameraPosition.z];
        const cellsUntil = performance.now() + CELLS_FRAME_MS;
        const moreCells = (): boolean => performance.now() < cellsUntil;
        syncPainted(target, center);
        const editing = ctx.world.services.get(TerrainEditingKey);
        for (const entry of placed.values()) {
          const eco = entry.eco;
          if (eco && eco.waterVersion && !eco.kind.shape(entry.actor)) {
            // The body went dry, off or away: its plants go with its water.
            setWater(entry.actor, null);
            problems.delete(entry.actor);
            inactive.delete(entry.actor);
            if (entry.types && "locks" in eco.data && eco.data.locks.length) compileRules(entry, eco, entry.types);
            eco.waterVersion = 0;
            eco.terrain = null;
            requireTiles(entry, null);
            entry.ring?.dispose();
            dropRiverWaves(entry);
            dropStreamWaves(entry);
            entry.ring = null;
            entry.far?.dispose();
            entry.far = null;
          }
          if (eco) {
            buildWater(entry, eco);
            syncBank(entry, eco);
            syncObstacles(entry);
            // Nothing will grow on a body that is off, dry or unreadable: the level does not wait for it.
            const shape = eco.kind.shape(entry.actor);
            if (entry.busy && !eco.loading && (!shape || shape.version === eco.failed)) {
              entry.busy();
              entry.busy = null;
            }
          }
          const terrainId = eco ? eco.terrain : entry.actor;
          const surface = terrainId ? terrainSurface(ctx.scene, terrainId) : undefined;
          if (!entry.types || !surface) continue;
          // An ecosystem's ring restarts with new water too (the shape's version: moved, re-levelled, terrain edited).
          const version = eco ? surface.version * 1_000_003 + eco.waterVersion : surface.version;
          const generatedGround = surface.generatedGround();
          const rebuild = !entry.ring || entry.surfaceVersion !== version;
          // An edit changed the generated ground: what stands stays until its cell has grown again.
          const groundChanged = !rebuild && entry.generatedGround !== generatedGround;
          // Drag previews swap the spline array. The edit revision advances on drop, undo and redo.
          const revision = editing?.find(terrainId!)?.session.waterRevision;
          let stripsChanged = false;
          if (revision !== undefined && (rebuild || entry.clearance?.revision !== revision)) {
            const source = surface.def.splines;
            if (!rebuild && entry.clearance && entry.clearance.source === source) entry.clearance.revision = revision;
            else {
              const key = foliageClearanceKey(foliageClearSplines(surface.def));
              stripsChanged = !rebuild && entry.clearance?.key !== key;
              entry.clearance = { revision, source, key };
            }
          }
          if (rebuild || groundChanged || eco?.rulesChanged || stripsChanged) {
            entry.planned = null;
            // The far map's heights are relative to the datum; the far surface reads world heights.
            // An ecosystem's ring holds its own copy of the terrain in the generators: re-registering the terrain's
            // own id would drop the tiles its landscape ring already sent.
            const terrain: FoliageFarTerrain = {
              id: eco ? `${terrainId!}#${entry.actor}` : entry.actor,
              def: generatedGround ? { ...surface.def, generatedGround: { def: surface.def, ground: generatedGround } } : surface.def,
              tiles: surface.tiles, existingTiles: surface.existingTiles,
              global: worldGlobalMap(surface.global, surface.def.origin[1]),
            };
            if (stripsChanged || groundChanged) {
              entry.ring?.replaceTerrain(terrain);
              entry.far?.replaceTerrain(terrain);
            }
            const water = waters.get(entry.actor);
            const grid = water && isRiverWater(water) ? water.floating : undefined;
            if (entry.riverWaves && entry.riverWaves.grid !== grid) {
              // Retire the old owners before changing the meaning of their seeds.
              entry.ring?.dispose();
              entry.ring = null;
              dropRiverWaves(entry);
            }
            if (grid && !entry.riverWaves && eco?.compiled?.rules.some(e => e.rule.water?.anchor === "surface")) {
              const shape = rivers.get(entry.actor);
              if (shape?.waves && shape.version === eco.waterVersion) {
                const waves = createRiverFloatingWaves(shape.waves, { seconds: () => waterSeconds, camera: () => cameraPosition });
                waves.setAnchors(grid.anchors);
                entry.riverWaves = { ...waves, grid };
              }
            }
            const stream = water && isRiverWater(water) && eco?.compiled?.rules.some(e =>
              e.rule.water?.alignToFlow || entry.types?.get(e.foliageType)?.draw.underwater) ? rivers.get(entry.actor) : undefined;
            if (entry.streamWaves && entry.streamWaves.version !== stream?.version) {
              entry.ring?.dispose();
              entry.ring = null;
              dropStreamWaves(entry);
            }
            if (stream?.waves && !entry.streamWaves && stream.version === eco?.waterVersion) {
              entry.streamWaves = createStreamWaves(stream, { seconds: () => waterSeconds, camera: () => cameraPosition }, plants.wind);
            }
            const draws = ruleDraws(entry, terrain, entry.types);
            entry.ringDraws = new Map(draws.map(({ draw }) => [draw.id, draw]));
            entry.farDraws = new Map(draws.map(({ source, far }) => [source.typeId, far]));
            entry.tintRules = draws.map(({ source }) => source).filter(source => (source.type.farTint ?? 0) > 0);
            if (rebuild || !entry.ring) {
              entry.ring?.dispose();
              entry.ring = startRing(entry, draws, target);
            } else {
              entry.ring.setRules(draws.map(({ source }) => source));
            }
            if (rebuild || !entry.far) {
              entry.far?.dispose();
              entry.far = farBillboards ? startFar(entry, draws, farBillboards) : null;
            } else {
              entry.far.setRules(draws.filter(({ source, far }) => far || (source.type.farTint ?? 0) > 0).map(({ source }) => source));
            }
            entry.surfaceVersion = version;
            entry.generatedGround = generatedGround;
            if (eco) eco.rulesChanged = false;
          }
          if (!entry.ring) continue;
          const plan = entry.planned;
          const qualityKey = `${quality.foliageCullDistanceScale}|${quality.grassDensity}`;
          const due = !plan || plan.quality !== qualityKey
            || plan.frames >= REPLAN_FRAMES || Math.hypot(center[0] - plan.x, center[1] - plan.z) >= REPLAN_DISTANCE;
          if (due) requireTiles(entry, surface, entry.ring.tileReach(quality.foliageCullDistanceScale));
          entry.ring.update(center, quality.foliageCullDistanceScale, quality.grassDensity, entry.filling ? Infinity : CELLS_PER_FRAME, moreCells, due);
          entry.streamWaves?.flush();
          if (due) {
            entry.far?.update(center, quality.foliageCullDistanceScale, quality.grassDensity, entry.filling ? Infinity : FAR_BLOCKS_PER_PLAN);
            entry.planned = { x: center[0], z: center[1], quality: qualityKey, frames: 0 };
          } else {
            entry.far?.flush();
            plan.frames += 1;
          }
          const settled = !eco?.loading && surface.settled() && entry.ring.pending === 0 && (entry.far?.pending ?? 0) === 0;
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
        if (collisionHost.current) {
          const focus = ctx.world.services.get(TerrainPhysicsFocusKey)?.sources();
          collisionHost.current.update(focus?.length ? focus.map(({ position }) => position) : [center]);
        }
      },
      dispose() {
        if (instances.near === near) delete instances.near;
        if (counts.count === count) delete counts.count;
        overrideListeners.delete(regrow);
        stopGround?.();
        for (const stop of stopShapes) stop();
        untrackWaterLines();
        floatingWaves.dispose();
        for (const id of [...placed.keys()]) remove(id);
        dropPainted();
        collisionHost.dispose();
        wakes.clear();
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

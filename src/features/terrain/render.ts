// Terrain: render binding (plan phase 3 step 8, decision 1: read-only
// drawing; phase 5a step 2: tile streaming and culling). Each `forge.terrain`
// component's data document comes from the host's cache (`terrain:<guid>`:
// definition, far map, paint layer materials; every tile when it does not
// stream) and draws as a TerrainView (render/sync/terrainView.ts), one per
// component in this world.
//
// - Placed by its definition's origin, as Forge's runtime placed a World
//   Terrain (the actor's transform is derived from it; moving a terrain is the
//   editor's, phase 5d).
// - Streaming (phase 5a decision 3): a terrain that streams gets Forge's
//   TerrainRuntimeStreaming around this world's camera (render range two
//   tiles, the passive cache four tiles' bytes), reading tiles through the
//   source's reader (fetch, decode in workers). A tile that arrives or leaves
//   refreshes the view. Editor and game stream alike. The World's terrain
//   residency (engine terrainResidency.ts) owns the stream, so physics shares
//   it: with World physics and a colliding definition, the tiles near the
//   physics focus (else the view) have heightfield colliders.
// - Each frame the view streams its slots and re-selects, culled by the camera
//   and the scene's shadow-casting directional lights (cascades included), and
//   follows the quality profile's terrain self shadow and far tiling (step 3).
// - Readiness: a placement holds the cache busy (`resources.busy`) from its
//   creation until its stream has nothing queued or in flight and its view no
//   tile waiting for a slot; tile reads count as loads (`resources.track`).
// - The component's landscape `material` is not drawn: Forge's runtime drew a
//   World Terrain with its paint layers only.
// - Picked from its height field (engine raycastTerrain over the live tiles,
//   the far map where a tile is not loaded), not from the drawn patch
//   (render/sync/pickTags.ts; plan phase 4 step 3).
// - A streamed terrain's mesh carries its stream for the `?debug` terrain map
//   (render/sync/debugTags.ts; phase 5a step 4), every terrain's its view for
//   the G8 collider match (step 5).
//
// - Editing (plan 5d step 2): in the editor's world (`TerrainEditingKey`
//   provided) a terrain draws from its edit session (engine
//   terrainEditSession.ts), which outlives this binding: the session's world
//   is the tile map the view and the stream share, its far map the view's.
//   Tiles still stream; the editor's reader reads each file with its revision
//   and decodes it against the session's definition (a save may have widened
//   its height range), and hands an edited tile back instead of the disk's.
//   Edited tiles and those a stroke demands stay resident (`kept`). The
//   binding registers the terrain with the editing service: the Landscape
//   tool writes tiles and calls `changed`, the view re-reads them.
// - Paint layers (5d step 3): the session's definition may differ from the
//   cache's (a layer added, removed, a material or edge edited); the
//   terrain draws with the session's layers. `definitionChanged` (layers, a
//   move, an Expand's grid, step 4) rebuilds the far map from the tiles when
//   all are resident and draws the terrain again from the session. While the
//   gizmo drags an editable terrain's actor, its mesh follows by the actor's
//   offset from where it was drawn; the editor moves the definition when the
//   move lands (landscapeTerrain.ts), which draws it again. The
//   Landscape view mode (lit / height / slope / layer) is the editing
//   service's setting, passed to the view each frame; only an editor view has
//   it compiled in. Landscape also reads the view's live paint surface state.
// - The generated river bed and road surface of an edited terrain are what its
//   session leaves of them (Yuzey.8): shown to the view, the colliders, the
//   water and the planting together, once the strokes rest (GROUND_REST_MS).
// - Spline meshes (5d step 5, INV-G21): the definition's road meshes are made
//   when the terrain is drawn (render/sync/roadMeshes.ts), in the game and the
//   editor alike; `splinesChanged` and edits of the ground under an aligned
//   road build them again.
//
// - Runtime tracks (plan 8b): the World's deformation field (engine
//   terrainDeformation.ts) draws into every terrain of this world through one
//   TerrainTracks (render/materials/terrainTracks.ts), synced before the views
//   each frame; inside its window the views refine by the quality profile's
//   `terrainTrackDetailLevels`. Its texels are the World's
//   `TerrainTrackTexelsKey` (8d): puddles fill over the same drawn surface.
// - Each view registers its static paint and resident slots with the visual
//   surface cache (TGE.2).
//
// A terrain whose data fails to load draws nothing; the cache counts it and
// the host reports it.

import { Box3, Vector3 } from "three/webgpu";
import { positionWorld } from "three/tsl";
import { parseComponentTypeTag, type ActorId, type WorldActor } from "../../core/index.ts";
import { tagSceneSource } from "../../engine/perf/sceneCost.ts";
import { raycastTerrain, terrainFaceNormalAt, terrainSmoothNormalAt } from "../../engine/terrain/terrainHeightQuery.ts";
import { createTerrainEditWorld, type TerrainDirtyRect } from "../../engine/terrain/terrainEdit.ts";
import { surfaceViewColors, TerrainEditingKey, type EditableTerrain } from "../../engine/terrain/terrainEditing.ts";
import { geologyPaintColor } from "../../engine/terrain/geologyOverlay.ts";
import { TerrainEditSession, type GeneratedSurface } from "../../engine/terrain/terrainEditSession.ts";
import { validateTerrainTile } from "../../engine/terrain/terrainLoader.ts";
import { generatedRegions, type GeneratedGround } from "../../engine/terrain/generatedGround.ts";
import { ROAD_RENDER_DETAIL } from "../../engine/terrain/roadRenderQuality.ts";
import { roadDeckPlacement } from "../../engine/terrain/roadSurfaceFile.ts";
import { buildTerrainGlobalAttributes, worldTerrainRenderSource, type TerrainGlobalAttributes } from "../../engine/terrain/terrainRenderSource.ts";
import { TerrainDeformationKey } from "../../engine/terrain/terrainDeformation.ts";
import { TerrainTrackTexelsKey } from "../../engine/terrain/terrainTrackTexels.ts";
import { snowCoverDepth } from "../../engine/environment/snowSurface.ts";
import { WorldEnvironmentKey } from "../../engine/environment/worldEnvironmentRuntime.ts";
import { TerrainResidencyKey, type TerrainResidencyHandle } from "../../engine/terrain/terrainResidency.ts";
import type { TerrainRuntimeStreaming } from "../../engine/terrain/terrainRuntimeStreaming.ts";
import { parseTileKey, terrainTileWorldSize, type TerrainTileData, type TerrainWorldBounds } from "../../engine/terrain/terrainTypes.ts";
import { KeptRegionsKey } from "../../engine/world/keptRegions.ts";
import type { StreamingSource } from "../../engine/world/streamingPolicy.ts";
import { worldTerrainExtent } from "../../engine/terrain/worldTerrainActor.ts";
import { TerrainTracks } from "../../render/materials/terrainTracks.ts";
import { resourceKey } from "../../render/resources/resourceCache.ts";
import { roadTerrainCollisionWorker } from "../../render/resources/roadTerrainCollisionWorker.ts";
import type { TerrainData as LoadedTerrain, TerrainLayerInput } from "../../render/resources/terrains.ts";
import { defineRenderBinding } from "../../render/sync/renderBinding.ts";
import { tagTerrainStreaming, tagTerrainView } from "../../render/sync/debugTags.ts";
import { createRoadMeshes, type RoadMeshes } from "../../render/sync/roadMeshes.ts";
import { snowDoors } from "../../render/sync/snowDoors.ts";
import { tagActorObject, tagPickSurface, type PickSurface } from "../../render/sync/pickTags.ts";
import { TerrainView, terrainShadowCasters } from "../../render/sync/terrainView.ts";
import { publishTerrainSurface, terrainSurface, withdrawTerrainSurface } from "../../render/sync/terrainSurfaces.ts";
import { terrainWaterCoverage, terrainWaterLighting } from "../../render/water/terrainWaterEffects.ts";
import { Terrain, type TerrainData } from "./schema.ts";

/** A drawn terrain as a pick surface: its live height field, in world space (placed by its definition's origin). */
export function terrainPickSurface(terrain: Pick<LoadedTerrain, "def">, view: TerrainView): PickSurface {
  const { def } = terrain;
  // Forge's renderer cast in the terrain-local frame (origin 0): the far map's
  // heights are relative to the datum, as the tiles' are.
  const query = { tileQuads: def.tileQuads, spacing: def.spacing, tilesX: def.tilesX, tilesZ: def.tilesZ, origin: [0, 0, 0] as [number, number, number] };
  return {
    raycast(origin, direction, far) {
      // Where a declared tile is not loaded, the ray reads the far map.
      const partial = def.tiles.some(({ key }) => {
        const { x, z } = parseTileKey(key)!;
        return view.source.tile(x, z) === undefined;
      });
      const local: [number, number, number] = [origin.x - def.origin[0], origin.y - def.origin[1], origin.z - def.origin[2]];
      const hit = raycastTerrain(query, view.source, local, [direction.x, direction.y, direction.z], far, partial ? view.global.map : undefined);
      return hit ? hit.distance : null;
    },
    // The shading normal, as the foliage ring aligns to; none where the tile under the point is not loaded.
    normal: (x, z) => (terrainFaceNormalAt(def, view.source, x, z) ? terrainSmoothNormalAt(def, view.source, x, z) : null),
    bounds() {
      const { min, max } = view.heightRange();
      const [width, depth] = worldTerrainExtent(def);
      const [x, y, z] = def.origin;
      return new Box3(new Vector3(x, y + min, z), new Vector3(x + width, y + max, z + depth));
    },
  };
}

/** Generated detail is made again this long after the last dab: roads compile and rivers rebuild on it. */
const GROUND_REST_MS = 200;

interface Placed {
  readonly actor: ActorId;
  view: TerrainView | null;
  syncRoadSurface?: (() => void) | undefined;
  roads: RoadMeshes | null;
  stream: TerrainRuntimeStreaming | null;
  residency: TerrainResidencyHandle | null;
  /** How far what grows on this terrain reads its tiles, metres, by owner (`TerrainSurface.requireTiles`). */
  readonly tileRanges: Map<ActorId, number>;
  /** The sources of the stream's last update. */
  sources: readonly StreamingSource[];
  /** Ends the readiness hold; null while not held. */
  busy: (() => void) | null;
  /** The last frame's readiness: nothing streaming, no tile waiting for a slot. */
  settled: boolean;
  removed: boolean;
  readonly key: string | null;
  /** Editor only: the edit session drawn, the registration's end, the tiles a stroke holds and who waits for them. */
  session: TerrainEditSession | null;
  unregister: (() => void) | null;
  /** Bumped by each rebuild for a changed definition: a slower, older one gives way. */
  generation: number;
  /** The actor as this world has it now, and its position when the terrain was drawn (the drag offset's zero). */
  latest: WorldActor;
  placedAt: readonly [number, number, number];
  readonly held: Map<string, number>;
  readonly demands: { readonly keys: readonly string[]; resolve(): void; reject(error: Error): void }[];
}

/** The layers' drawn inputs are the same: the cache's inputs serve. */
function sameLayers(a: WorldTerrainLayers, b: WorldTerrainLayers): boolean {
  return a.length === b.length && a.every((layer, i) => layer.id === b[i]!.id && (layer.material ?? null) === (b[i]!.material ?? null) && layer.color === b[i]!.color
    && (layer.physicalMaterial ?? null) === (b[i]!.physicalMaterial ?? null) && JSON.stringify(layer.weather ?? {}) === JSON.stringify(b[i]!.weather ?? {})
    && JSON.stringify(layer.physicalMaterialOverrides ?? {}) === JSON.stringify(b[i]!.physicalMaterialOverrides ?? {})
    && layer.forestFloorPatchSeed === b[i]!.forestFloorPatchSeed
    && JSON.stringify(layer.turf ?? null) === JSON.stringify(b[i]!.turf ?? null)
    && JSON.stringify(layer.transition ?? null) === JSON.stringify(b[i]!.transition ?? null));
}
type WorldTerrainLayers = LoadedTerrain["def"]["layers"];

/** A far map of one's own: the editor writes it per dab, the cache's stays as read. */
function cloneGlobal(global: TerrainGlobalAttributes): TerrainGlobalAttributes {
  return { map: { ...global.map, heights: global.map.heights.slice() }, normals: global.normals.slice(), weights: global.weights.slice() };
}

export default defineRenderBinding({
  feature: "forge.terrain",
  create(ctx) {
    const residency = ctx.world.services.require(TerrainResidencyKey);
    const placed = new Map<string, Placed>();
    const doors = snowDoors(ctx.world, ctx.resources.modelSettings);
    const camera = new Vector3();
    const tracks = new TerrainTracks();
    ctx.world.services.provide(TerrainTrackTexelsKey, tracks.texels);
    const terrainsOf = (actor: WorldActor) =>
      Object.entries(actor.components).filter(([, component]) => parseComponentTypeTag(component.type)?.name === Terrain.name);
    const terrainShading = (resolution: number) => {
      const requested = ctx.terrainSurfaceShading ?? "classic";
      return requested === "cache" && (!ctx.terrainSurfaceCache || resolution <= 0) ? "classic" : requested;
    };

    /** The editor's session of this terrain (null in a game, or when it cannot be edited), with the map it draws from. */
    const editSession = (guid: string, terrain: LoadedTerrain): TerrainEditSession | null => {
      const editing = ctx.world.services.get(TerrainEditingKey);
      if (!editing) return null;
      let session: TerrainEditSession;
      try {
        session = editing.session(guid, () => {
          const made = new TerrainEditSession(createTerrainEditWorld(terrain.def, []), terrain.revisions);
          made.setGenerated(terrain);
          made.roadSurfaceRevision = terrain.roadSurfaceRevision ?? null;
          made.riverSurfaceRevision = terrain.riverSurfaceRevision ?? null;
          return made;
        });
      } catch (error) {
        console.warn(`forge render: terrain ${guid} cannot be edited`, error);
        return null;
      }
      session.global ??= cloneGlobal(terrain.global);
      const { tiles } = session.world;
      // What a former binding's stream left is read again; edited tiles stay.
      for (const tileKey of [...tiles.keys()]) if (!session.edited.has(tileKey)) tiles.delete(tileKey);
      for (const [tileKey, tile] of terrain.tiles ?? []) {
        if (tiles.has(tileKey)) continue;
        const own: TerrainTileData = { ...tile, heights: tile.heights.slice(), weights: tile.weights.slice() };
        tiles.set(tileKey, own);
        const file = terrain.revisions.tiles.get(tileKey);
        session.recordTile(tileKey, own, file?.format ?? "f32", file?.revision ?? null);
      }
      return session;
    };

    /** The layers to draw: the session's definition when it changed them, else the cache's. */
    const layersOf = async (terrain: LoadedTerrain, session: TerrainEditSession | null): Promise<readonly TerrainLayerInput[]> =>
      session && !sameLayers(session.world.def.layers, terrain.def.layers) ? terrain.layersFor(session.world.def) : terrain.layers;

    const show = (actor: WorldActor, key: string, entry: Placed, terrain: LoadedTerrain, guid: string, session: TerrainEditSession | null, layers: readonly TerrainLayerInput[]): void => {
      entry.session = session;
      entry.placedAt = [...actor.transform.p] as [number, number, number];
      const def = session?.world.def ?? terrain.def;
      // A game may change the ground for its run: the far map and the tile list are then this world's own.
      const global = session?.global ?? cloneGlobal(terrain.global);
      const document = { def, tiles: session?.world.tiles ?? new Map(terrain.tiles ?? []), globalAttributes: global };
      const quality = ctx.quality();
      const trackSnow = Boolean(ctx.world.services.get(WorldEnvironmentKey)?.environment);
      const view = new TerrainView({
        def,
        global,
        tiles: document.tiles,
        layers,
        ...(terrain.snowLayer ? { snowLayer: terrain.snowLayer } : {}),
        selfShadow: quality.terrainSelfShadow,
        farTiling: quality.terrainFarTiling,
        steepProjection: quality.terrainSteepProjection,
        terrainSurfaceShading: terrainShading(quality.terrainSurfaceResolution),
        editorViews: session !== null,
        tracks,
        trackSnow,
        trackDetailLevels: quality.terrainTrackDetailLevels,
        ...(ctx.terrainSurfaceCache ? { surfaceCache: ctx.terrainSurfaceCache } : {}),
        ...(ctx.warm ? { warm: ctx.warm } : {}),
        ...(ctx.precipitationCover ? {
          sheltered: (position) => ctx.precipitationCover!.coverAt(position),
        } : {}),
      });
      let collisionWorker: ReturnType<typeof roadTerrainCollisionWorker> = null;
      let activeGround: GeneratedGround | undefined;
      // The regional paint needs two fragment samplers beyond the WebGL2 terrain budget.
      // Keep the saved geometry, paint and contact surface together on that backend.
      const generated = (): GeneratedSurface => session ? session.generatedSurface() : terrain;
      // World boxes edited since the detail was last given out.
      let editedAreas: TerrainWorldBounds[] = [];
      const editedArea = (tileKey: string, { x0, z0, x1, z1 }: TerrainDirtyRect): void => {
        const { x, z } = parseTileKey(tileKey)!, [ox, , oz] = def.origin, q = def.tileQuads;
        // An edited vertex reaches one cell further.
        editedAreas.push({
          minX: ox + (x * q + x0 - 1) * def.spacing, minZ: oz + (z * q + z0 - 1) * def.spacing,
          maxX: ox + (x * q + x1 + 1) * def.spacing, maxZ: oz + (z * q + z1 + 1) * def.spacing,
        });
      };
      if ((generated().roadSurface || generated().riverSurface) && ctx.computeRenderer) {
        view.setRoadDetail(ROAD_RENDER_DETAIL[quality.terrainRoadDetail]);
        let applied = false;
        let previousDecks: readonly ActorId[] = [];
        let foliageDecks: readonly ActorId[] = [];
        let shown: GeneratedSurface = {};
        let revision = session?.waterRevision;
        let restsAt = 0;
        entry.syncRoadSurface = () => {
          const moved = session !== null && view.mesh.position.lengthSq() > 0;
          if (applied && !moved && session) {
            const now = performance.now();
            if (session.waterRevision !== revision) {
              revision = session.waterRevision;
              restsAt = now + GROUND_REST_MS;
            }
            if (now < restsAt && session.keepsGenerated) return;
          }
          const surfaces = generated();
          const { roadSurface: surface, riverSurface } = surfaces;
          if (moved || (!surface && !riverSurface)) {
            if (applied) {
              view.discardGeneratedSurface();
              entry.residency?.setRoadRegions([]);
              collisionWorker?.dispose();
              collisionWorker = null;
            }
            applied = false;
            activeGround = undefined;
            editedAreas = [];
            return;
          }
          const bridges = surface?.bridges ?? [];
          const river = riverSurface && { river: riverSurface.ground };
          const activeDecks = bridges.filter(bridge => {
            const actor = ctx.world.actor(bridge.actor);
            return actor && roadDeckPlacement(actor)?.revision === bridge.revision;
          });
          // A streamed-out deck still owns its saved footprint. An actor that
          // is present but moved no longer owns the old footprint.
          const plantedDecks = bridges.filter(bridge => {
            const actor = ctx.world.actor(bridge.actor);
            return !actor || roadDeckPlacement(actor)?.revision === bridge.revision;
          });
          const plantedIds = plantedDecks.map(b => b.actor);
          const edited = shown.roadSurface !== surface || shown.riverSurface !== riverSurface;
          if (!activeGround || edited || plantedIds.length !== foliageDecks.length || plantedIds.some((id, i) => id !== foliageDecks[i])) {
            activeGround = { ...river, ...(surface ? { road: { ...surface.ground, bridgeDecks: plantedDecks.map(b => b.deck) } } : {}) };
            foliageDecks = plantedIds;
          }
          const ids = activeDecks.map(b => b.actor);
          if (applied && !edited && ids.length === previousDecks.length && ids.every((id, i) => id === previousDecks[i])) return;
          const roadLayer = surface ? def.layers.findIndex(l => l.id === surface.layer) : -1;
          const ground = { ...river, ...(surface && roadLayer >= 0 ? { road: { ...surface.ground, bridgeDecks: activeDecks.map(b => b.deck) } } : {}) };
          const regions = generatedRegions(def, ground);
          if (regions.length) {
            // The strokes alone changed it: only their ground is made again.
            const sameDecks = ids.length === previousDecks.length && ids.every((id, i) => id === previousDecks[i]);
            view.setSurfaceRegions(regions, { paintGround: ground, ...(ground.road ? { roadLayer } : {}) },
              applied && sameDecks && editedAreas.length ? editedAreas : undefined);
            const previous = collisionWorker;
            collisionWorker = null;
            if (entry.stream && def.collision && regions.some(r => r.geometrySpacing !== undefined && r.geometrySpacing < def.spacing)) {
              try { collisionWorker = roadTerrainCollisionWorker(def, ground); }
              catch (error) { console.warn("forge render: road terrain collision worker unavailable", error); }
            }
            entry.residency?.setRoadRegions(regions, collisionWorker?.build);
            previous?.dispose();
          }
          applied = true;
          shown = surfaces;
          editedAreas = [];
          previousDecks = ids;
        };
      }
      const reader = terrain.tiles === null && !session ? terrain.openTiles() : null;
      let fetch: ((tile: string, signal: AbortSignal) => Promise<TerrainTileData>) | undefined;
      if (terrain.tiles === null) {
        // The editor reads a file with its revision and checks it against the session's definition; an edited tile comes back as edited.
        fetch = session
          ? (tile: string, signal: AbortSignal): Promise<TerrainTileData> => {
            const edited = session.edited.get(tile);
            if (edited) return Promise.resolve(edited);
            return ctx.resources.track(terrain.readTile(tile, signal).then((read) => {
              const decoded = validateTerrainTile(session.world.def, tile, read.bytes);
              session.recordTile(tile, decoded, decoded.heightFormat, read.revision);
              return decoded;
            }));
          }
          : (tile, signal) => ctx.resources.track(reader!.read(tile, signal));
      }
      const readGround = () => view.roadSnow;
      entry.residency = residency.place({
        actor: actor.id, component: key, document, readGround,
        ...(fetch ? { fetch } : {}),
        disposeReader: () => {
          reader?.dispose();
          collisionWorker?.dispose();
        },
        changed: (tile) => {
          entry.syncRoadSurface?.();
          view.refreshTile(tile);
        },
        groundChanged: (dirty) => {
          for (const [tileKey, rect] of dirty) view.updateTile(tileKey, rect, "replaced");
          entry.roads?.groundChanged(dirty.keys());
        },
        warn: (message) => console.warn(`forge render: terrain ${actor.name}: ${message}`),
      });
      entry.stream = entry.residency.stream;
      entry.syncRoadSurface?.();
      view.mesh.name = `${actor.name}/${key}`;
      // Forge framed a level by its placements, never its terrain.
      view.mesh.userData.framing = false;
      tagSceneSource(view.mesh, "terrain");
      tagActorObject(view.mesh, actor.id);
      tagPickSurface(view.mesh, terrainPickSurface({ def }, view));
      tagTerrainView(view.mesh, { view, def, actor: actor.id, component: key });
      if (entry.stream) tagTerrainStreaming(view.mesh, { stream: entry.stream, sources: () => entry.sources });
      entry.view = view;
      ctx.root.add(view.mesh);
      entry.roads = createRoadMeshes({
        ctx, actor: actor.id, component: key, name: `${actor.name}/${key}`, tracks, layers,
        onTops: tops => view.setRoadTops(tops),
        roadSnow: readGround,
        farSnow: view.farSnow(camera),
        input: () => ({
          def: session?.world.def ?? def,
          tiles: document.tiles,
          load: async (tile) => session?.edited.get(tile) ?? validateTerrainTile(session?.world.def ?? def, tile, (await terrain.readTile(tile)).bytes),
        }),
      });
      // The foliage ring grows on the live tiles (plan 5c F1).
      let farTint = false;
      publishTerrainSurface(ctx.scene, actor.id, {
        def, tiles: view.source, existingTiles: new Set(def.tiles.map((tile) => tile.key)), global,
        generatedGround: () => activeGround,
        settled: () => entry.settled,
        requireTiles: (owner, metres) => {
          if (metres > 0) entry.tileRanges.set(owner, metres);
          else entry.tileRanges.delete(owner);
          // Tiles it adds are not asked for until the next update: not settled meanwhile.
          if (entry.stream?.requireRange(Math.max(0, ...entry.tileRanges.values()))) entry.settled = false;
        },
        setFarTint: (tint) => {
          view.setFarTint(tint);
          farTint = tint !== null;
        },
      });
      const editing = ctx.world.services.get(TerrainEditingKey);
      if (session && editing) {
        const detailLayers = layers.filter((layer) => layer.detail || (layer.texture && (layer.forestFloorPatchSeed !== undefined || layer.turf))).length;
        const trackLayers = layers.filter((layer) => layer.tracks || layer.wetTracks).length;
        const acceptsWetness = layers.length === 0 || layers.some((layer) => (layer.weather?.wetting ?? 1) > 0);
        const acceptsSnow = layers.length === 0 || layers.some((layer) => (layer.weather?.snowAccept ?? 1) > 0);
        const handle: EditableTerrain = {
          actor: actor.id,
          component: key,
          guid,
          session,
          streams: entry.stream !== null,
          ...(ctx.computeRenderer ? {
            bakeRoadPaint: (id, signal, progress) => view.bakeRoadPaint(handle, id, signal, progress),
          } : {}),
          paintSurface: () => {
            const cover = ctx.surfaceWeather?.input;
            const snow = !!cover && acceptsSnow && cover.state.snowCoverage > 0 && cover.settings.snowSpread > 0;
            const wetness = !!cover && acceptsWetness && (cover.state.wetness > 0 || (cover.state.puddleFill > 0 && cover.settings.wetSpread > 0));
            const snowTracks = !!cover && trackSnow && acceptsSnow && snowCoverDepth(cover.state, cover.settings.snowSpread) > 0;
            return { detailLayers, farTint, wetness, snow, trackLayers, snowTracks };
          },
          changed: (dirty) => {
            entry.syncRoadSurface?.();
            for (const [tileKey, rect] of dirty) {
              editedArea(tileKey, rect);
              view.updateTile(tileKey, rect, "kept");
            }
            entry.roads?.groundChanged(dirty.keys());
          },
          splinesChanged: () => {
            entry.syncRoadSurface?.();
            view.refreshSplines();
            entry.roads?.rebuild();
          },
          roads: () => entry.roads?.stats() ?? { chunks: 0, pieces: 0, triangles: 0, problems: [], building: false },
          definitionChanged: async () => {
            const generation = ++entry.generation;
            const { world } = session;
            if (world.def.tiles.every(({ key: tileKey }) => world.tiles.has(tileKey))) {
              session.global = buildTerrainGlobalAttributes(worldTerrainRenderSource(world.def, world.tiles));
            }
            const next = await terrain.layersFor(world.def);
            if (entry.removed || entry.session !== session || entry.generation !== generation) return;
            hide(entry);
            // What this stream left is read again by the next one; edited tiles stay.
            for (const tileKey of [...world.tiles.keys()]) if (!session.edited.has(tileKey)) world.tiles.delete(tileKey);
            show(entry.latest, key, entry, terrain, guid, session, next);
          },
          demand: (keys) => {
            const declared = new Set(def.tiles.map((tile) => tile.key));
            const wanted = [...keys].filter((tileKey) => declared.has(tileKey));
            for (const tileKey of wanted) entry.held.set(tileKey, (entry.held.get(tileKey) ?? 0) + 1);
            return new Promise<void>((resolve, reject) => {
              entry.demands.push({ keys: wanted, resolve, reject });
              settleDemands(entry);
            });
          },
          release: (keys) => {
            for (const tileKey of keys) {
              const count = (entry.held.get(tileKey) ?? 0) - 1;
              if (count > 0) entry.held.set(tileKey, count);
              else entry.held.delete(tileKey);
            }
          },
        };
        entry.unregister = editing.register(handle);
      }
    };

    /** Resolves the strokes' waits whose tiles are in as read; one that came back a stand-in (a failed read) fails. */
    const settleDemands = (entry: Placed): void => {
      const session = entry.session;
      if (!session || entry.demands.length === 0) return;
      for (const demand of [...entry.demands]) {
        const failed = demand.keys.find((tileKey) => session.world.tiles.has(tileKey) && !session.readable(tileKey));
        if (failed) {
          entry.demands.splice(entry.demands.indexOf(demand), 1);
          demand.reject(new Error(`terrain tile ${failed} could not be read`));
        } else if (demand.keys.every((tileKey) => session.world.tiles.has(tileKey))) {
          entry.demands.splice(entry.demands.indexOf(demand), 1);
          demand.resolve();
        }
      }
    };

    /** Takes the drawn terrain down, keeping the placement, its session and the strokes' waits (a rebuild for new layers). */
    const hide = (entry: Placed): void => {
      entry.syncRoadSurface = undefined;
      entry.unregister?.();
      entry.unregister = null;
      if (entry.view && terrainSurface(ctx.scene, entry.actor)?.tiles === entry.view.source) withdrawTerrainSurface(ctx.scene, entry.actor);
      entry.residency?.dispose();
      entry.roads?.dispose();
      entry.view?.dispose();
      entry.roads = null;
      entry.stream = null;
      entry.residency = null;
      entry.view = null;
      entry.tileRanges.clear();
    };

    const add = (actor: WorldActor, key: string, data: TerrainData): void => {
      const id = `${actor.id}/${key}`;
      const entry: Placed = {
        actor: actor.id, view: null, roads: null, stream: null, residency: null, tileRanges: new Map(), sources: [], busy: null, settled: false, removed: false,
        key: data.data === null ? null : resourceKey.terrain(data.data),
        session: null, unregister: null, generation: 0, held: new Map(), demands: [],
        latest: actor, placedAt: [...actor.transform.p] as [number, number, number],
      };
      placed.set(id, entry);
      const guid = data.data;
      if (guid === null) return;
      entry.busy = ctx.resources.busy();
      ctx.resources.terrain(guid).then(
        async (terrain) => {
          if (entry.removed) return;
          const session = editSession(guid, terrain);
          if (session && terrain.readGeologyAnalysis) session.geologyAnalysis = await terrain.readGeologyAnalysis();
          const layers = await layersOf(terrain, session);
          if (!entry.removed) show(entry.latest, key, entry, terrain, guid, session, layers);
        },
        () => {
          // Counted by the cache and reported by the host; nothing is drawn.
          entry.busy?.();
          entry.busy = null;
        },
      );
    };

    const remove = (id: string): void => {
      const entry = placed.get(id);
      if (!entry) return;
      placed.delete(id);
      entry.removed = true;
      for (const demand of entry.demands.splice(0)) demand.reject(new Error("the terrain left the world"));
      hide(entry);
      entry.busy?.();
      entry.busy = null;
      if (entry.key !== null) ctx.resources.release(entry.key);
    };

    return {
      terrainShading() {
        for (const { view } of placed.values()) if (view) return view.terrainShading;
        return null;
      },
      actorsAdded(actors) {
        for (const actor of actors) {
          doors.change(actor);
          for (const [key, component] of terrainsOf(actor)) add(actor, key, component as unknown as TerrainData);
        }
      },
      actorsRemoved(actors) {
        for (const actor of actors) {
          doors.change(actor, true);
          for (const [key] of terrainsOf(actor)) remove(`${actor.id}/${key}`);
        }
      },
      // An edit of the actor's other components (its Landscape foliage rules, plan 5c F6) or its name keeps
      // the drawn terrain and its stream; only a changed terrain component builds it again.
      actorsChanged(changes) {
        for (const { actor, previous } of changes) {
          doors.change(actor);
          if (JSON.stringify(terrainsOf(previous)) === JSON.stringify(terrainsOf(actor))) {
            // A moved editable terrain follows its actor until the editor moves its definition (then it is drawn again).
            for (const [key] of terrainsOf(actor)) {
              const entry = placed.get(`${actor.id}/${key}`);
              if (!entry) continue;
              entry.latest = actor;
              if (entry.session && entry.view) {
                const [x, y, z] = actor.transform.p;
                entry.view.mesh.position.set(x - entry.placedAt[0], y - entry.placedAt[1], z - entry.placedAt[2]);
                entry.roads?.setOffset(x - entry.placedAt[0], y - entry.placedAt[1], z - entry.placedAt[2]);
              }
            }
            continue;
          }
          for (const [key] of terrainsOf(previous)) remove(`${previous.id}/${key}`);
          for (const [key, component] of terrainsOf(actor)) add(actor, key, component as unknown as TerrainData);
        }
      },
      sync(frame) {
        const viewpoint = frame.cullCamera;
        if (!viewpoint) return;
        viewpoint.getWorldPosition(camera);
        viewpoint.updateMatrixWorld();
        let casters: ReturnType<typeof terrainShadowCasters> | null = null;
        const quality = ctx.quality();
        const shading = terrainShading(quality.terrainSurfaceResolution);
        // The world's one surface input (render world, before this sync): the World Environment, its wind, rain and clock.
        const cover = ctx.surfaceWeather?.input ?? null;
        const entrances = doors.read(!!cover?.settings.snowTraffic);
        const season = ctx.world.services.get(WorldEnvironmentKey)?.controller.current() ?? null;
        const landscape = ctx.world.services.get(TerrainEditingKey)?.settings;
        tracks.sync(ctx.world.services.get(TerrainDeformationKey), frame.dt, ctx.computeRenderer);
        for (const entry of placed.values()) {
          const { view, stream } = entry;
          if (!view) continue;
          entry.syncRoadSurface?.();
          view.setQuality({
            ...(entry.syncRoadSurface ? { road: ROAD_RENDER_DETAIL[quality.terrainRoadDetail] } : {}),
            farTiling: quality.terrainFarTiling, shading, steepProjection: quality.terrainSteepProjection, selfShadow: quality.terrainSelfShadow,
          }, ctx.prepare);
          view.setTrackDetailLevels(quality.terrainTrackDetailLevels);
          view.setSurfaceCover(cover);
          view.setSeason(season);
          const waterEffects = ctx.terrainWaterEffects;
          if (waterEffects) {
            const sources = waterEffects.sources(entry.actor);
            view.setWaterLighting(sources, () => terrainWaterLighting(sources, waterEffects, positionWorld),
              () => terrainWaterCoverage(sources, positionWorld.xz));
          }
          if (entry.session && landscape) {
            const layers = entry.session.world.def.layers;
            const geology = landscape.viewMode === "geology" ? landscape.geologyView : undefined;
            const colors = geology === "paint" ? layers.map(geologyPaintColor) : surfaceViewColors(layers);
            view.setEditorView(landscape.viewMode, Math.max(0, layers.findIndex((layer) => layer.id === landscape.activeLayerId)),
              colors, geology, entry.session.geologyAnalysis?.bytes);
          }
          if (stream) {
            entry.sources = [{ position: [camera.x, camera.z] }];
            const regions = ctx.world.services.get(KeptRegionsKey)?.regions() ?? [];
            const def = stream.document.def, size = terrainTileWorldSize(def);
            const kept = regions.length ? def.tiles.filter((tile) => {
              const coord = parseTileKey(tile.key)!;
              const minX = def.origin[0] + coord.x * size, minZ = def.origin[2] + coord.z * size;
              return regions.some((area) => minX < area.maxX && minX + size > area.minX && minZ < area.maxZ && minZ + size > area.minZ);
            }).map((tile) => tile.key) : [];
            // The editor's: tiles edited this session and the ones a stroke holds never stream out.
            if (entry.session) kept.push(...entry.session.edited.keys(), ...entry.held.keys());
            entry.residency?.update(entry.sources, kept);
          }
          settleDemands(entry);
          casters ??= terrainShadowCasters(ctx.scene, ctx.root);
          entry.roads?.sync(viewpoint);
          view.setSnowDoors(entrances);
          view.update(viewpoint, casters, true, viewpoint !== frame.camera);
          const stats = stream?.world.stats();
          const settled = (!stats || stats.queued + stats.inFlight === 0) && view.pendingUploads === 0;
          entry.settled = settled;
          if (settled && entry.busy) {
            entry.busy();
            entry.busy = null;
          } else if (!settled && !entry.busy) {
            entry.busy = ctx.resources.busy();
          }
        }
      },
      dispose() {
        for (const id of [...placed.keys()]) remove(id);
        tracks.dispose();
      },
    };
  },
});

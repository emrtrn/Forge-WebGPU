// The editor's entry (plan phase 4 step 2): `?editor` on the dev server.
// Reached only through a dev-only dynamic import in src/main.ts, so a game
// build never contains it (`editor-only-dynamic`).
//
//   project -> registry (engine + game features) -> actor classes -> level
//   session (every cell, decision 11) -> viewport (render host, editor
//   camera, drawing layer; src/render/editor) -> the editor's world
//   (`mode: "editor"`: render, environment, fog; never physics or gameplay)
//   -> shell -> transform tools (gizmo, snap, pivot; step 4) -> frame loop
//
// The features' editor helpers (`features/*/editorRender.ts`) are collected
// here, never by the game (`editor-render-is-editor-only`), and run in the
// editor's world through the viewport's `forge.editorHelpers`. So are their
// editor sides (`features/*/editor.ts`, `defineFeatureEditor`; step 5): the
// editor catalog (Outliner icons and type groups). A game project's editor
// sides (its `editor.ts` files, step 10, INV-A32) come from the dev server
// (`virtual:forge/game-editors`) and join them.
//
// The actors hidden in the editor's view (session visibility, step 5a) are
// the page's, per level (localStorage), never the level's.
//
// Play (step 8, play/play.ts) opens the game in a new tab with the level as
// the editor holds it, through a play session: nothing is saved. Leaving the
// page with unsaved level edits asks first.
//
// Landscape (plan 5d step 2): the terrain editing service is in the editor's
// world before the level is assembled, so terrain bindings draw editable
// terrains; the sculpt tool takes a press on the selected terrain before the
// selection click (after a gizmo handle), and the terrains' unsaved tiles
// save with the level (landscape/landscapeSave.ts).

import {
  createSchemaRegistry,
  FORGE_REQUEST_HEADER,
  installFeatures,
  normalizeActorClass,
  normalizeActorDoc,
  normalizeJsonAsset,
  effectiveComponents,
  FILE_EVENT,
  openLevelFromServer,
  normalizeHlodIndex,
  HLOD_SCHEMA,
  assignCells,
  type HlodIndex,
  type ActorClassDoc,
  type ActorId,
  type AssetId,
  type ClassResolver,
  type FeatureDef,
  type JsonAssetTypeDef,
  type SaveClient,
} from "../core/index.ts";
import type { AssetUrls } from "../render/resources/assetUrls.ts";
import type { SplineOverlayView } from "../render/editor/splineOverlay.ts";
import { createGameplaySplineTool } from "./gameplaySplineTool.ts";
import type { RenderBindingDef } from "../render/sync/renderBinding.ts";
import type { EditorRenderBindingDef } from "../render/editor/editorBinding.ts";
import { createEditorViewport } from "../render/editor/editorViewport.ts";
import { createModelBounds } from "../render/editor/modelBounds.ts";
import { createThumbnailRenderer } from "../render/editor/thumbnails.ts";
import type { AssetPreviewRegistration } from "../render/editor/assetPreview.ts";
import { createAssetPreviews } from "./assets/assetPreviews.ts";
import { createAssetEditor } from "./assets/assetEditor.ts";
import { createVegetationStudio } from "./assets/vegetationStudio.ts";
import { openPicker } from "./details/pickerPopover.ts";
import { createFoliageEdits } from "./foliage/foliageEdits.ts";
import { createFoliagePaintPanel } from "./foliage/foliagePaintPanel.ts";
import { createFoliagePanel, FOLIAGE_TYPE } from "./foliage/foliagePanel.ts";
import { bindFoliageKeys, createFoliageTools, type FoliageTools } from "./foliage/foliageTool.ts";
import { createFoliageTypes } from "./foliage/foliageTypes.ts";
import { assetDocumentAdapter, type EditableAsset } from "./assets/assetDocument.ts";
import type { AssetFile } from "../render/resources/assetUrls.ts";
import { assembleLevel } from "../runtime/assembler.ts";
import { createWorld, type World } from "../runtime/world.ts";
import { createImageUrls } from "../runtime/ui/imageUrls.ts";
import { createAssetDrop, type AssetDrop } from "./content/assetDrop.ts";
import { createContentPanel } from "./content/contentPanel.ts";
import { installContentStyle } from "./content/contentStyle.ts";
import { createContentStore } from "./content/contentStore.ts";
import { createContentThumbnails, type ContentThumbnails } from "./content/contentThumbnails.ts";
import { newAssetItems, newLevelActors } from "./content/newAssets.ts";
import { installDetailsStyle } from "./details/detailsStyle.ts";
import { createEditCommands, pageClipboard, type EditCommands } from "./edit/editCommands.ts";
import { createEditorCatalog } from "./host/editorCatalog.ts";
import { collectGameEditors } from "./host/gameEditors.ts";
import gameEditors from "virtual:forge/game-editors";
import type { FeatureEditorDef } from "./host/featureEditor.ts";
import { installOutlinerStyle } from "./outliner/outlinerStyle.ts";
import { createActorPlacer, EMPTY_ACTOR } from "./place/actorPlacer.ts";
import { installAddActorStyle } from "./place/addActorStyle.ts";
import { installContextMenuStyle } from "./ui/contextMenu.ts";
import { installWorldSettingsStyle } from "./world/worldSettingsPanel.ts";
import { createEditorPlay } from "./play/play.ts";
import { createEditorSession, type EditorSession } from "./session/editorSession.ts";
import { createEditorCellStreaming } from "./session/cellStreaming.ts";
import { HlodSourceKey, hlodPlacementsOf, hlodCellSourceHash, hlodZonesOf } from "../engine/world/hlod.ts";
import { LevelFoliageSourceKey } from "../engine/foliage/levelFoliageSource.ts";
import { createWorldPartitionPanel } from "./world/worldPartitionPanel.ts";
import { KeptRegionsKey } from "../engine/world/keptRegions.ts";
import { RenderReadinessKey } from "../engine/world/renderReadiness.ts";
import { createHlodClient } from "./world/hlodClient.ts";
import { createHlodController } from "./world/hlodController.ts";
import { createHlodControls } from "./world/hlodControls.ts";
import { createShell } from "./shell/shell.ts";
import type { ChangedFile } from "./session/liveRefresh.ts";
import { createTransformTools, type TransformTools } from "./transformTools.ts";
import { installShellStyle } from "./shell/shellStyle.ts";
import { installKitStyle } from "./ui/kitStyle.ts";
import { createViewportControls } from "./viewportControls.ts";
import { TerrainEditingKey } from "../engine/terrain/terrainEditing.ts";
import { createLandscapeEditing } from "./landscape/landscapeViewSettings.ts";
import { createLandscapeLayers, LandscapeLayersKey } from "./landscape/landscapeLayers.ts";
import { createLandscapeTerrain, LandscapeTerrainKey } from "./landscape/landscapeTerrain.ts";
import { createLakeBedAuthoring } from "./landscape/lakeBedAuthoring.ts";
import { createWaterEcosystemBrush } from "./landscape/lakeEcosystemBrush.ts";
import { createRiverReachTool } from "./landscape/riverReachTool.ts";
import { createRiverLockTool } from "./landscape/riverLockTool.ts";
import { RiverLockToolKey } from "../features/water/editorLocks.ts";
import { RiverInstancesKey } from "../features/foliage/riverInstances.ts";
import { riverShapes } from "../engine/water/ecosystem/riverShapes.ts";
import { RiverReachToolKey } from "../features/water/editorReaches.ts";
import { LakeBedAuthoringKey, LakeEcosystemProfileAssetType, RiverEcosystemProfileAssetType, type LakeEcosystemProfileData } from "../features/water/schema.ts";
import { WaterEcosystemBrushKey } from "../features/water/editorBrush.ts";
import { createRiverEcosystemLayers, RiverEcosystemLayersKey } from "../features/water/editorRiver.ts";
import { LakeShapesKey } from "../engine/water/ecosystem/lakeShapes.ts";
import { resourceKey } from "../render/resources/resourceCache.ts";
import { slotMaterialIds } from "../render/resources/modelSlots.ts";
import { createLandscapeSplines, LandscapeSplinesKey } from "./landscape/landscapeSplines.ts";
import { createLandscapeSplineTool, type LandscapeSplineTool } from "./landscape/landscapeSplineTool.ts";
import { createLandscapeTool, type LandscapeTool } from "./landscape/landscapeTool.ts";
import { createLandscapeSave } from "./landscape/landscapeSave.ts";
import { isSceneSettingsActor } from "../engine/worldbuilder/build/sceneSettings.ts";
import { createWorldBuilder } from "./worldBuilder/worldBuilder.ts";

const helperModules = import.meta.glob<{ default?: EditorRenderBindingDef; assetPreviews?: readonly AssetPreviewRegistration[] }>("../features/*/editorRender.ts", { eager: true });
/** The engine features' editor helper bindings. */
export const EDITOR_HELPER_BINDINGS: readonly EditorRenderBindingDef[] = Object.values(helperModules).flatMap((module) => module.default ? [module.default] : []);
const ASSET_PREVIEWS = Object.values(helperModules).flatMap((module) => module.assetPreviews ?? []);

const editorModules = import.meta.glob<{ default: FeatureEditorDef }>("../features/*/editor.ts", { eager: true });
/** The engine features' editor sides. */
export const FEATURE_EDITORS: readonly FeatureEditorDef[] = Object.values(editorModules).map((module) => module.default);

const HIDDEN_STORAGE_PREFIX = "forge.editor.hidden:";

/** The actors this page hid in a level; empty when nothing is stored or the storage refuses. */
function readHidden(storage: Storage | null, levelKey: string): ActorId[] {
  try {
    const parsed: unknown = JSON.parse(storage?.getItem(HIDDEN_STORAGE_PREFIX + levelKey) ?? "[]");
    return Array.isArray(parsed) ? parsed.filter((id): id is ActorId => typeof id === "string") : [];
  } catch {
    return [];
  }
}

function writeHidden(storage: Storage | null, levelKey: string, ids: readonly ActorId[]): void {
  try {
    if (ids.length === 0) storage?.removeItem(HIDDEN_STORAGE_PREFIX + levelKey);
    else storage?.setItem(HIDDEN_STORAGE_PREFIX + levelKey, JSON.stringify(ids));
  } catch {
    // The page keeps them until it is closed.
  }
}

/** The tab's session storage (the Play session's id); null where the browser refuses it. */
function tabStorage(doc: Document): Storage | null {
  try {
    return doc.defaultView?.sessionStorage ?? null;
  } catch {
    return null;
  }
}

/** The page's local storage (the viewport's remembered pose); null where the browser refuses it. */
function pageStorage(doc: Document): Storage | null {
  try {
    return doc.defaultView?.localStorage ?? null;
  } catch {
    return null;
  }
}

export interface EditorStartOptions {
  readonly document: Document;
  /** Engine features, then the game module's. */
  readonly features: readonly FeatureDef[];
  readonly validateData?: import("../runtime/gameModule.ts").GameModuleDef["validateData"];
  readonly gameModes?: readonly { readonly id: string; readonly label: string }[];
  readonly bindings: readonly RenderBindingDef[];
  readonly client: SaveClient;
  readonly assetUrls: AssetUrls;
  readonly materialType: JsonAssetTypeDef | null;
  readonly forceWebGL: boolean;
  readonly projectName: string;
  /** Project-relative level folder. */
  readonly level: string;
  readonly readOnly: boolean;
}

export async function startEditor(options: EditorStartOptions): Promise<void> {
  const doc = options.document;
  installKitStyle(doc);
  installShellStyle(doc);
  installOutlinerStyle(doc);
  installDetailsStyle(doc);
  installAddActorStyle(doc);
  installContextMenuStyle(doc);
  installWorldSettingsStyle(doc);
  installContentStyle(doc);
  doc.title = `${options.projectName} · Editor`;
  const content = await createContentStore((input, init) => fetch(input, init));
  const levelFolder = content.index().folder(options.level);
  const shell = createShell({ document: doc, levelFolder: options.level, readOnly: levelFolder ? !levelFolder.writable : options.readOnly });
  doc.body.replaceChildren(shell.root);

  try {
    const registry = createSchemaRegistry();
    installFeatures(options.features, registry);
    // The engine's feature editors, then the game's (INV-A32): a wrong one stops here, named.
    const editors: readonly FeatureEditorDef[] = [...FEATURE_EDITORS, ...collectGameEditors(gameEditors, options.features)];
    const classes = new Map<AssetId, ActorClassDoc>();
    let classGeneration = 0;
    const refreshClasses = async () => {
      const ticket = ++classGeneration;
      const next = new Map<AssetId, ActorClassDoc>();
      for (const raw of await options.client.classes()) {
      const result = normalizeActorClass(raw, { strict: true, registry });
      if (result.value) next.set(result.value.id, result.value);
      else shell.status(`An actor class cannot be read: ${result.issues.map((issue) => issue.message).join("; ")}`, "warning");
      }
      if (ticket !== classGeneration) return;
      classes.clear(); for (const [id, cls] of next) classes.set(id, cls);
    };
    await refreshClasses();
    const resolveClass: ClassResolver = (id) => classes.get(id);
    const opened = await openLevelFromServer(options.client, options.level, { strict: true, registry, resolveClass }, () => []);
    const errors = opened.issues.filter((issue) => issue.severity === "error");
    if (errors.length > 0) {
      shell.status(`The level has errors: ${errors.map((issue) => `${issue.file} ${issue.path}: ${issue.message}`).join("; ")}`, "error");
      return;
    }

    // Set once the world and the session exist; the viewport reads them through these.
    let world: World | null = null;
    let editor: EditorSession | null = null;
    let tools: TransformTools | null = null;
    let landscape: LandscapeTool | null = null;
    let waterBrush: ReturnType<typeof createWaterEcosystemBrush> | null = null;
    let reaches: ReturnType<typeof createRiverReachTool> | null = null;
    let locks: ReturnType<typeof createRiverLockTool> | null = null;
    const waterTool = () => locks?.active ? locks : reaches?.mode ? reaches : waterBrush?.active ? waterBrush : null;
    const stopWaterTools = () => { locks?.stop(); reaches?.stop(); waterBrush?.stop(); };
    let splineTool: LandscapeSplineTool | null = null;
    let gameplaySpline: ReturnType<typeof createGameplaySplineTool> | null = null;
    let foliageTools: FoliageTools | null = null;
    let commands: EditCommands | null = null;
    let thumbnails: ContentThumbnails | null = null;
    /** Who hears each frame (a Details preview that plays). */
    const frameListeners = new Set<(dt: number) => void>();
    const viewport = createEditorViewport({
      document: doc,
      container: shell.viewport,
      dev: true,
      forceWebGL: options.forceWebGL,
      bindings: options.bindings,
      assetUrls: options.assetUrls,
      materialType: options.materialType,
      storage: pageStorage(doc),
      levelKey: `${options.projectName}/${options.level}`,
      onStatus: (message) => shell.status(message),
      selected: () => editor?.selection.ids() ?? [],
      actor: (id) => world?.context.actor(id),
      // Forge: a plain click selects what is under it (nothing: clears); Ctrl / Shift adds or takes out.
      onClick: (clientX, clientY, additive) => {
        if (!editor) return;
        const hit = viewport.pick(clientX, clientY);
        // Inside a group the outermost group is what a click selects (Forge selected a group's members together).
        const actor = hit && commands ? commands.clickTarget(hit) : hit;
        if (additive) {
          if (actor) editor.selection.toggle(actor);
        } else editor.selection.set(actor ? [actor] : []);
      },
      // A spline point's gizmo stands in for the terrain's (5d step 5); a Foliage tool owns the left button, no gizmo then (5d step 6).
      gizmo: () => (waterTool() || foliageTools?.active ? null : (gameplaySpline?.gizmo() ?? splineTool?.gizmo() ?? tools?.gizmo() ?? null)),
      // A gizmo handle first, then the Landscape spline tool or brush on the selected terrain (5d), then the selection click.
      onPointerDown: (event) => {
        const water = waterTool();
        if (water) return water.pointerDown(event);
        if (foliageTools?.active) return foliageTools.pointerDown(event);
        const pointTool = gameplaySpline?.gizmo() ? gameplaySpline : splineTool?.gizmo() ? splineTool : null;
        return (pointTool ? pointTool.grab(event) : tools?.pointerDown(event) ?? false) || (gameplaySpline?.pointerDown(event) ?? false)
          || (splineTool?.pointerDown(event) ?? false) || (landscape?.pointerDown(event) ?? false);
      },
      // A gizmo drag keeps its moves (the brush ring would take them over the selected terrain).
      onPointerMove: (event) => {
        if (waterTool()?.pointerMove(event) || foliageTools?.pointerMove(event)) return null;
        if (gameplaySpline?.dragging || gameplaySpline?.gizmo()) return gameplaySpline.pointerMove(event);
        if (splineTool && !tools?.dragging && (splineTool.dragging || splineTool.gizmo())) return splineTool.pointerMove(event);
        return tools?.dragging ? tools.pointerMove(event) : landscape?.pointerMove(event) ? null : (tools?.pointerMove(event) ?? null);
      },
      onPointerUp: (event) => {
        if (waterTool()?.pointerUp(event)) return;
        if (!foliageTools?.pointerUp(event) && !gameplaySpline?.pointerUp(event) && !splineTool?.pointerUp(event) && !landscape?.pointerUp(event)) tools?.pointerUp(event);
      },
      onPointerCancel: () => {
        waterBrush?.cancel();
        reaches?.stop();
        locks?.stop();
        foliageTools?.cancel();
        gameplaySpline?.cancel();
        splineTool?.cancel();
        landscape?.cancel();
        void tools?.cancel();
      },
    });
    await viewport.init();
    viewport.onLost((message) => shell.status(`The GPU device was lost: ${message}. Reload the page.`, "error"));
    shell.attachViewport(
      createViewportControls({ document: doc, viewport, storage: pageStorage(doc), status: (message, tone) => shell.status(message, tone), statsContainer: shell.viewport }),
    );

    world = createWorld({ strict: true, registry, resolveClass, features: [...options.features, viewport.feature(options.features), viewport.helperFeature(options.features, EDITOR_HELPER_BINDINGS)], mode: "editor" });
    world.init();
    const levelKey = `${options.projectName}/${options.level}`;
    const storage = pageStorage(doc);
    const terrainEditing = createLandscapeEditing(storage, levelKey);
    world.services.provide(TerrainEditingKey, terrainEditing);
    assembleLevel(world, opened.session.level, { strict: true, resolveClass });
    world.beginPlay();
    let afterSaved = (): void => {};
    const session = createEditorSession({ level: opened.session, world, client: options.client, read: { strict: true, registry, resolveClass }, hidden: readHidden(storage, levelKey), onSaved: () => afterSaved() });
    editor = session;
    const streaming = createEditorCellStreaming({
      level: session.level, client: options.client, read: { strict: true, registry, resolveClass },
      busy: () => viewport.host!.cache.busy(), status: (message, tone) => shell.status(message, tone),
      // After the next frame, in a task of its own (three's compile scheduler yields the same way); a hidden
      // page draws no frames.
      turn: () => new Promise((resolve) => {
        const view = doc.defaultView;
        if (!view) { resolve(); return; }
        view.requestAnimationFrame(() => view.setTimeout(resolve, 0));
        view.setTimeout(resolve, 100);
      }),
    });
    session.streaming = streaming;
    world.services.provide(KeptRegionsKey, streaming);
    const publishCells = (): void => { shell.root.dataset.forgeCells = JSON.stringify(streaming.cells()); };
    streaming.onChange(publishCells); publishCells();
    let hlodIndex: HlodIndex | null = null;
    let hlodRevision = 0;
    // A revision bump drops every drawn proxy, so it happens only for a different index or a forced
    // publication reload (same index bytes can still carry new proxy GLBs, e.g. a recoloured model).
    let hlodText: string | null | undefined, hlodReadAt = 0;
    const refreshHlod = async (force = false): Promise<void> => {
      const readAt = Date.now();
      const file = await options.client.read(`${options.level}/hlod.json`);
      const text = file?.text ?? null;
      if (!force && text === hlodText) return;
      const checked = text !== null ? normalizeHlodIndex(JSON.parse(text)) : null;
      hlodIndex = checked?.ok && checked.value?.level === session.level.level.id ? checked.value : null;
      hlodText = text; hlodReadAt = readAt; hlodRevision += 1;
    };
    await refreshHlod();
    if (options.client.readBinary) world.services.provide(HlodSourceKey, {
        get index() { return hlodIndex ?? { schema: HLOD_SCHEMA, level: session.level.level.id, cellSize: session.level.level.settings.cellSize, cells: [], clusters: [] }; },
        get revision() { return hlodRevision; },
        isCellActive: (key) => session.level.isLoaded(key) && (renderCells.get(key) ?? []).every((id) => world!.services.get(RenderReadinessKey)?.isActorReady(id) ?? true),
        load: (file) => options.client.readBinary!(`${options.level}/${file}`),
      });
    // The level's painted foliage (plan 5c F4): its index, streamed by the foliage binding; a change on disk restreams it.
    // Its edits (plan 5d step 6) are drawn from the edit session and saved with the level.
    const readFile = async (path: string): Promise<{ bytes: Uint8Array; revision: string } | null> => {
      const response = await fetch(`/__forge/read?path=${encodeURIComponent(path)}`, { headers: { [FORGE_REQUEST_HEADER]: "1" } });
      if (response.status === 404) return null;
      if (!response.ok) throw new Error(`Reading ${path} failed: ${response.status}`);
      return { bytes: new Uint8Array(await response.arrayBuffer()), revision: response.headers.get("X-Forge-Revision") ?? "" };
    };
    const foliageEdits = createFoliageEdits({
      editor: session, client: options.client, folder: options.level, level: session.level.level.id, cellSize: () => session.level.level.settings.cellSize,
      writable: (levelFolder?.writable ?? !options.readOnly) && !options.level.startsWith("engine:"), readFile, status: (message, tone) => shell.status(message, tone),
    });
    await foliageEdits.refresh();
    if (options.client.readBinary) world.services.provide(LevelFoliageSourceKey, foliageEdits.source);
    session.addParticipant(foliageEdits);
    let hiddenKey = JSON.stringify(session.visibility.ids());
    session.onChange(() => {
      const ids = session.visibility.ids();
      const key = JSON.stringify(ids);
      if (key === hiddenKey) return;
      hiddenKey = key;
      writeHidden(storage, levelKey, ids);
    });
    const assets = content.catalog;
    // The renderer's GUID -> file table follows the listing (a file added since the page loaded, step 6).
    const refreshAssetUrls = async (): Promise<void> => {
      try {
        const response = await fetch("/__forge/asset-files", { headers: { [FORGE_REQUEST_HEADER]: "1" } });
        if (response.ok) options.assetUrls.update(((await response.json()) as { assets?: Record<string, AssetFile> }).assets ?? {});
      } catch {
        // The table read at boot stays.
      }
    };
    await refreshAssetUrls();
    // A thumbnail of a file the listing just brought waits for the renderer's table to have it.
    let assetUrlsReady: Promise<void> = Promise.resolve();
    content.onChange(() => {
      assetUrlsReady = refreshAssetUrls();
      // Classes created/copied/deleted in engine content mode are usable by
      // Add Actor without restarting the server or reopening the page.
      void refreshClasses().catch(() => shell.status("Actor classes could not be refreshed; refresh the content browser to retry.", "warning"));
    });
    const host = viewport.host;
    const modelClipNames = async (guid: string): Promise<readonly string[]> => {
      await assetUrlsReady;
      const resources = viewport.host?.resources("model-clip-picker");
      if (!resources) throw new Error("The viewport renderer is unavailable.");
      try { return (await resources.model(guid)).animations?.map((clip) => clip.name) ?? []; }
      finally { resources.releaseAll(); }
    };
    const thumbnailRenderer = host ? createThumbnailRenderer({ renderer: host.renderer, resources: host.resources("thumbnails"), document: doc }) : null;
    thumbnails = createContentThumbnails({
      document: doc,
      fetch: (input, init) => fetch(input, init),
      draw: thumbnailRenderer ? (kind, guid) => assetUrlsReady.then(() => thumbnailRenderer.render(kind, guid)) : null,
    });
    commands = createEditCommands({
      editor: session,
      registry,
      resolveClass,
      clipboard: pageClipboard(doc.defaultView?.navigator.clipboard),
      status: (message, tone) => shell.status(message, tone),
    });
    const catalog = createEditorCatalog(editors, registry);
    // Files changed on disk by anything but this editor (step 9f): bound once the panels exist.
    let followDisk: (files: readonly ChangedFile[]) => Promise<void> = async () => undefined;
    shell.attach(session, {
      catalog,
      gameModes: () => [
        ...content.index().assets.flatMap((asset) => asset.type === "forge.gameMode" && asset.id ? [{ id: asset.id, label: asset.name }] : [])
          .sort((a, b) => a.label.localeCompare(b.label)),
        ...(options.gameModes ?? []),
      ],
      registry,
      resolveClass,
      assets,
      modelClipNames,
      commands,
      followDisk: (files) => followDisk(files),
      onFrame: (listener) => {
        frameListeners.add(listener);
        return () => frameListeners.delete(listener);
      },
    });
    const renderCells = new Map<string, ActorId[]>();
    let hlodStatus = { present: hlodIndex !== null, stale: [] as string[], unchecked: 0 };
    // A loaded cell's HLOD staleness, kept between level changes: a change hashes again only the cells whose
    // actors it touched. Hashing every loaded cell on each streamed cell cost up to 16 ms a cell (P0 flight).
    const cellStale = new Map<string, boolean>();
    let staleFor: { index: HlodIndex | null; zones: string | undefined } | null = null;
    const updateHlodStatus = (changes?: readonly { readonly id: ActorId }[]): void => {
      const assignment = assignCells(session.level.level.actors, session.level.level.settings, { strict: false, registry, resolveClass }).value;
      const before = new Map(renderCells);
      renderCells.clear();
      for (const [id, cell] of assignment) if (cell !== null) { const ids = renderCells.get(cell) ?? []; ids.push(id); renderCells.set(cell, ids); }
      const stale: string[] = [];
      const indexed = new Set(hlodIndex?.cells.map((entry) => entry.key) ?? []);
      const zoneSource = hlodIndex ? hlodZonesOf(session.level.level.actors, resolveClass)?.source : undefined;
      // Every cell again without the changes, or for another index or zones; else the cells whose actor list
      // changed (a moved root takes its children along) and those of the changed actors.
      let touched: Set<string> | null = null;
      if (changes && staleFor?.index === hlodIndex && staleFor.zones === zoneSource) {
        touched = new Set();
        for (const [key, ids] of renderCells) {
          const old = before.get(key);
          if (!old || old.length !== ids.length || old.some((id, at) => id !== ids[at])) touched.add(key);
        }
        for (const key of before.keys()) if (!renderCells.has(key)) touched.add(key);
        for (const change of changes) { const cell = assignment.get(change.id); if (cell) touched.add(cell); }
      } else cellStale.clear();
      staleFor = { index: hlodIndex, zones: zoneSource };
      let unchecked = session.level.cellKeys().filter((key) => !indexed.has(key)).length;
      for (const entry of hlodIndex?.cells ?? []) {
        if (!session.level.isLoaded(entry.key)) { unchecked += 1; cellStale.delete(entry.key); continue; }
        let isStale = cellStale.get(entry.key);
        if (isStale === undefined || touched === null || touched.has(entry.key)) {
          const actors = (renderCells.get(entry.key) ?? []).flatMap((id) => session.level.actor(id) ?? []);
          isStale = hlodIndex?.cellSize !== session.level.level.settings.cellSize ||
            hlodCellSourceHash(hlodPlacementsOf(actors, (id) => session.level.actor(id), resolveClass), zoneSource) !== entry.sourceHash;
          cellStale.set(entry.key, isStale);
        }
        if (isStale) stale.push(entry.key);
      }
      hlodStatus = { present: hlodIndex !== null, stale, unchecked };
    };
    updateHlodStatus(); session.level.onApplied(updateHlodStatus);
    let editorDisposed = false;
    const hlodClient = createHlodClient(options.level);
    const hlodWritable = (levelFolder?.writable ?? !options.readOnly) && !options.level.startsWith("engine:");
    const hlodBuild = createHlodController({
      level: options.level, writable: hlodWritable,
      preferenceKey: `forge.editor.hlod.auto:${levelKey}`, storage,
      dirty: () => session.dirty() > 0, save: () => session.save(),
      request: hlodWritable ? hlodClient.request : async () => ({ level: options.level, state: "missing", queued: false, publication: null, message: "Read-only level" }), poll: hlodClient.poll,
      // Skip publications the editor already read: the one it opened with, or one the disk event delivered.
      reload: async (status) => {
        if (editorDisposed || (status.completedAt !== undefined && hlodReadAt >= Date.parse(status.completedAt))) return;
        await refreshHlod(true); if (!editorDisposed) updateHlodStatus();
      },
      status: (message, tone) => shell.status(message, tone),
    });
    afterSaved = () => hlodBuild.saved();
    const stopHlodEdits = session.onChange(() => hlodBuild.edited());
    const hlodControls = createHlodControls(doc, hlodBuild);
    const partition = createWorldPartitionPanel({
      document: doc, streaming, settings: () => ({ ...session.level.level.settings, loadRange: session.level.level.settings.loadRange * (viewport.host?.quality.extensions?.viewDistanceMultiplier ?? 1) }),
      camera: () => viewport.playPose().position, focus: (x, z) => viewport.focusWorld(x, z),
      status: (message, tone) => shell.status(message, tone), hlod: () => hlodStatus,
      onFrame: (listener) => { frameListeners.add(listener); return () => frameListeners.delete(listener); },
      terrain: () => viewport.terrainGrids().flatMap((grid, index) => grid.cells.flatMap((state, at) => {
        if (state === "undeclared") return [];
        const x = at % grid.tilesX, z = Math.floor(at / grid.tilesX);
        const minX = grid.origin[0] + x * grid.tileSize, minZ = grid.origin[1] + z * grid.tileSize;
        return [{ key: `${index}:${x}_${z}`, state, bounds: { minX, minZ, maxX: minX + grid.tileSize, maxZ: minZ + grid.tileSize } }];
      })),
    });
    partition.element.prepend(hlodControls.element);
    shell.attachWorldPartition(partition.element);
    doc.defaultView?.addEventListener("pagehide", () => {
      editorDisposed = true; afterSaved = () => {}; stopHlodEdits(); hlodBuild.dispose(); hlodControls.dispose(); partition.dispose(); streaming.dispose();
    }, { once: true });
    const editCommands = commands;
    landscape = createLandscapeTool({
      editor: session,
      editing: terrainEditing,
      viewport: { pointerRay: (x, y) => viewport.pointerRay(x, y), pick: (x, y) => viewport.pick(x, y), setBrushCursor: (points) => viewport.setBrushCursor(points) },
      status: (message, tone) => shell.status(message, tone),
    });
    // The ring goes with a changed selection or mode; the next move draws it again.
    session.onChange(() => landscape?.leave());
    terrainEditing.onChange(() => landscape?.leave());
    const landscapeSave = createLandscapeSave({
      editing: terrainEditing,
      client: options.client,
      documentPath: (guid) => content.index().byId(guid)?.file ?? null,
      writable: (path) => content.index().byFile(path)?.writable ?? false,
      readFile,
    });
    session.addParticipant(landscapeSave);
    // Paint layers, Fill Layer and Auto Paint (plan 5d step 3), for the Landscape Details.
    world.services.provide(LandscapeLayersKey, createLandscapeLayers({
      editor: session, editing: terrainEditing, status: (message, tone) => shell.status(message, tone), assetLabel: (guid) => assets.label(guid),
      materials: () => assets.ofType("forge.material").map((item) => ({ guid: item.guid, label: item.name })),
      pickAsset: (type) => openPicker({ document: doc, host: shell.root, title: "Select Asset", testId: "asset-picker", items: assets.ofType(type).map((item) => ({ id: item.guid, label: item.name, note: item.file })) }),
    }));
    // World Terrains: New (asset at once), Expand, heightmap files, moving with the actor (plan 5d step 4).
    const landscapeTerrain = createLandscapeTerrain({
      editor: session, editing: terrainEditing, client: options.client, status: (message, tone) => shell.status(message, tone),
      exists: (path) => content.index().byFile(path) !== undefined, refresh: async () => { await content.refresh(true); await refreshAssetUrls(); },
      download: (name, bytes) => {
        const link = doc.createElement("a");
        link.href = URL.createObjectURL(new Blob([bytes as BlobPart]));
        link.download = name;
        link.click();
        setTimeout(() => URL.revokeObjectURL(link.href), 0);
      },
      document: doc, dialogHost: shell.root,
    });
    world.services.provide(LandscapeTerrainKey, landscapeTerrain);
    const lakeBeds = createLakeBedAuthoring(session, terrainEditing);
    world.services.provide(LakeBedAuthoringKey, lakeBeds);
    doc.defaultView?.addEventListener("pagehide", () => lakeBeds.dispose(), { once: true });
    const riverLayers = createRiverEcosystemLayers(levelFolder?.writable ?? !options.readOnly, async (profile) => {
      const asset = content.index().byId(profile);
      return asset ? (await options.client.read(asset.file))?.text : undefined;
    });
    world.services.provide(RiverEcosystemLayersKey, riverLayers);
    let terrainOverlay: SplineOverlayView | null = null, routeOverlay: SplineOverlayView | null = null, reachOverlay: SplineOverlayView | null = null;
    const drawSplines = () => viewport.setSplineOverlay(reachOverlay ?? routeOverlay ?? terrainOverlay);
    if (levelFolder?.writable ?? !options.readOnly) {
      const waterTools = {
        terrain: (id: ActorId) => terrainEditing.find(id),
        selected: () => session.selection.ids(),
        status: (message: string, tone?: "warning" | "info") => shell.status(message, tone),
      };
      const rivers = riverShapes(world.services);
      const take = () => {
        stopWaterTools();
        if (foliageTools?.active) foliageTools.update({ tool: null });
      };
      locks = createRiverLockTool({
        ...waterTools, viewport, take, name: guid => assets.label(guid) ?? guid,
        version: actor => rivers.get(actor)?.version,
        near: query => world?.services.get(RiverInstancesKey)?.near?.(query),
      });
      world.services.provide(RiverLockToolKey, locks);
      reaches = createRiverReachTool({
        ...waterTools, rivers, stopBrush: take,
        viewport: { ...viewport, setSplineOverlay(view) { reachOverlay = view; drawSplines(); } },
      });
      world.services.provide(RiverReachToolKey, reaches);
      waterBrush = createWaterEcosystemBrush({
        ...waterTools, viewport, river: reaches.habitat, stopReach: take,
        shape: (id) => world?.services.get(LakeShapesKey)?.get(id) ?? null,
        layers: async (profile) => {
          const asset = content.index().byId(profile);
          const file = asset && await options.client.read(asset.file);
          if (!file) throw new Error("Profil okunamadı.");
          const { value } = normalizeJsonAsset(LakeEcosystemProfileAssetType, JSON.parse(file.text), { strict: false });
          if (!value) throw new Error("Profil katmanları okunamadı.");
          return [...new Set((value as unknown as LakeEcosystemProfileData).layers.map(({ id }) => id).filter(Boolean))];
        },
      });
      world.services.provide(WaterEcosystemBrushKey, waterBrush);
    }
    tools = createTransformTools({ editor: session, viewport, storage: pageStorage(doc), status: (message, tone) => shell.status(message, tone), duplicate: (coalesce) => editCommands.duplicateForDrag(coalesce) });
    // Landscape splines (plan 5d step 5): the Details' actions and the viewport tool.
    const landscapeSplines = createLandscapeSplines({
      editor: session, editing: terrainEditing, status: (message, tone) => shell.status(message, tone), assetLabel: (guid) => assets.label(guid),
      pickAsset: (type) => openPicker({ document: doc, host: shell.root, title: "Select Asset", testId: "asset-picker", items: assets.ofType(type).map((item) => ({ id: item.guid, label: item.name, note: item.file })) }),
    });
    world.services.provide(LandscapeSplinesKey, landscapeSplines);
    const transformTools = tools;
    splineTool = createLandscapeSplineTool({
      editor: session, editing: terrainEditing, splines: landscapeSplines,
      viewport: { ...viewport, setSplineOverlay(view) { terrainOverlay = view; drawSplines(); } },
      snap: () => transformTools.snap, gizmoShown: () => transformTools.tool !== "select",
    });
    gameplaySpline = createGameplaySplineTool({
      editor: session, resolveClass,
      viewport: { ...viewport, setSplineOverlay(view) { routeOverlay = view; drawSplines(); } },
      snap: () => transformTools.snap, gizmoShown: () => transformTools.tool !== "select",
    });
    frameListeners.add(() => { splineTool?.update(); gameplaySpline?.update(); reaches?.update(); });
    // An undo, another edit or Escape under a point drag: the drag's start is stale.
    session.onChange(() => {
      splineTool?.cancel();
      gameplaySpline?.cancel();
      reaches?.changed();
      locks?.changed();
      waterBrush?.changed();
    });
    doc.addEventListener("keydown", (event) => {
      if (event.code === "Escape" && (locks?.stop() || reaches?.stop() || gameplaySpline?.cancel() || splineTool?.cancel())) event.preventDefault();
    });
    shell.attachTools(tools, () => viewport.camera.navigating);
    const play = createEditorPlay({
      level: session.level,
      client: options.client,
      camera: () => viewport.playPose(),
      storage: tabStorage(doc),
      // The editor's WebGL2 test mode (the editor smoke, CI) plays in it too.
      extraQuery: options.forceWebGL ? "&forceWebGL" : "",
      // noopener: the game gets its own browsing context group (its own process and GPU device), as Forge's Play did.
      // A new window may have blocked storage or a different browser profile.
      open: (url) => {
        const preset = viewport.host?.quality.level;
        doc.defaultView?.open(preset ? `${url}&playQuality=${preset}` : url, "_blank", "noopener");
      },
    });
    shell.attachPlay(() => play.play());
    // Unsaved level edits are not lost to a closed tab or a reload without a question (Open Level asks on its own).
    let leaveConfirmed = false;
    doc.defaultView?.addEventListener("beforeunload", (event) => {
      if (leaveConfirmed || session.dirty() === 0) return;
      event.preventDefault();
      event.returnValue = "";
    });
    // Forge's openLevel: unsaved edits are lost after a confirm; the page opens the level (`?level=`).
    const openLevel = (folder: string, name: string, confirmed = false): void => {
      const view = doc.defaultView!;
      if (!confirmed && session.dirty() > 0 && !view.confirm(`Open "${name}"?\nUnsaved changes to the current level will be lost.`)) return;
      leaveConfirmed = true;
      const url = new URL(view.location.href);
      url.searchParams.set("level", folder);
      view.location.assign(url.toString());
    };
    const worldBuilder = createWorldBuilder({
      document: doc, host: shell.root, area: () => shell.viewport.getBoundingClientRect(), storage, session: tabStorage(doc), client: options.client,
      assets, projectName: options.projectName, level: options.level,
      replaces: () => session.level.cellKeys().length > 0 || session.level.level.actors.some((actor) => !isSceneSettingsActor(actor, { registry, resolveClass })),
      dirty: () => session.dirty() > 0, save: () => session.save(), openLevel, status: (message, tone) => shell.status(message, tone),
    });
    const snapOf = tools;
    // A Content Browser asset dragged into the viewport (step 6f) is placed under its own key.
    let assetDrop: AssetDrop | null = null;
    const placer = createActorPlacer({
        editor: session,
        registry,
        resolveClass,
        classes: () => [...classes.values()],
        catalog,
        viewport: {
          pointerRay: (x, y) => viewport.pointerRay(x, y),
          raycast: (origin, direction, far, exclude) => viewport.raycast(origin, direction, far, exclude),
          localBox: (actor) => viewport.localBox(actor),
          centre: () => {
            const rect = shell.viewport.getBoundingClientRect();
            return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
          },
          nextFrame: () => new Promise<void>((done) => doc.defaultView!.requestAnimationFrame(() => doc.defaultView!.requestAnimationFrame(() => done()))),
        },
        snap: () => snapOf.snap,
        status: (message, tone) => shell.status(message, tone),
        assetEntry: (key) => {
          if (!key.startsWith("asset:")) return undefined;
          const asset = content.index().byId(key.slice("asset:".length));
          const rule = asset?.type ? assetDrop?.placeRule(asset.type) : undefined;
          if (!asset || !rule?.place || asset.id === null) return undefined;
          const placement = rule.place({ guid: asset.id, name: asset.name });
          const bounds = asset.type === "forge.model" ? options.assetUrls.modelBounds?.(asset.id) : null;
          return {
            key,
            label: asset.name,
            category: "Content",
            icon: placement.icon ?? "generic",
            components: placement.components,
            singleton: false,
            ...(placement.rotation ? { rotation: placement.rotation } : {}),
            ...(placement.lift !== undefined ? { lift: placement.lift } : {}),
            ...(placement.restOnSurface !== undefined ? { restOnSurface: placement.restOnSurface } : {}),
            ...(bounds ? { indexedBaseY: bounds.min[1] } : {}),
          };
        },
      });
    shell.attachPlacer(placer, [{
      key: "forge.worldTerrain", label: "World Terrain…", category: "Terrain", icon: "terrain",
      title: "Yeni World Terrain: asset hemen yazılır, aktör level'a eklenir", run: () => void landscapeTerrain.openCreate(),
    }, {
      key: "forge.worldBuilder", label: "World Builder…", category: "Terrain", icon: "terrain",
      title: "Seçimlerden rastgele dünya: yeni bir level'a kurulur ve açılır", run: () => worldBuilder.open(),
    }]);
    const modelBounds = createModelBounds(() => viewport.host);
    shell.attachModelBounds(modelBounds);
    assetDrop = createAssetDrop({
      host: shell.viewport,
      editors,
      placer,
      editor: session,
      registry,
      resolveClass,
      preloadModel: (guid) => {
        void assetUrlsReady.then(async () => {
          const resources = viewport.host?.resources("content-drag");
          if (!resources) return;
          try {
            const model = await resources.model(guid);
            const ids = new Set(slotMaterialIds(model, []).filter((id) => id !== null));
            await Promise.allSettled([...ids].map((id) => resources.material(id)));
          } finally {
            resources.releaseAll();
          }
        }).catch(() => { /* Placement's render binding handles failed resources. */ });
      },
      pickSlot: (x, y) => viewport.pickSlot(x, y),
      status: (message, tone) => shell.status(message, tone),
    });
    const editableAsset = (item: { file: string; id: string | null; type: string | null; name: string; writable: boolean } | undefined): EditableAsset | null =>
      item?.id && item.type ? { ...item, id: item.id, type: item.type } : null;
    const previewAsset = createAssetPreviews({
      host: () => viewport.host, previews: ASSET_PREVIEWS, registry, features: options.features, resolveClass, assetUrls: options.assetUrls, materialType: options.materialType, catalog: assets,
    });
    const vegetationStudio = createVegetationStudio({ document: doc, registry, client: options.client,
      index: () => content.index(), urls: options.assetUrls, thumbnails, preview: previewAsset });
    shell.attachVegetationStudio(vegetationStudio.open);
    const assetEditor = createAssetEditor({
      document: doc, registry, client: options.client, catalog: assets, editors, modelClipNames,
      ...(options.validateData ? { validateData: options.validateData } : {}),
      status: (message) => shell.status(message),
      imageUrl: createImageUrls(options.assetUrls),
      lookup: (id) => editableAsset(content.index().byId(id)),
      createSiblingAsset: async (source, type, values) => {
        const folder = source.file.slice(0, source.file.lastIndexOf("/"));
        const answer = await content.op({ op: "create", folder, name: source.name, kind: "asset", type, values });
        if (answer.status === "refused") throw new Error(answer.message);
        return answer.result.map((path) => content.index().byFile(path)?.id ?? null).find((id) => id !== null) ?? null;
      },
      source: () => {
        const actor = session.selection.primary();
        const current = actor ? session.level.actor(actor) : null;
        const guid = current?.class ?? Object.values(current?.components ?? {}).find((component) => component.type.startsWith("forge.staticMesh@"))?.mesh;
        return typeof guid === "string" ? editableAsset(content.index().byId(guid)) : null;
      },
      preview: previewAsset,
      beforeSave: (opened) => {
        if (opened.adapter.kind !== "class") return null;
        const result = normalizeActorClass(opened.value(), { strict: true, registry });
        if (!result.ok || !result.value) return "The actor class is invalid.";
        const candidate = result.value;
        for (const actor of session.level.level.actors.filter((actor) => actor.class === candidate.id)) {
          const checked = normalizeActorDoc(actor, { strict: true, registry, resolveClass: (id) => id === candidate.id ? candidate : resolveClass(id) });
          if (!checked.ok) return `${actor.name}: ${checked.issues.map((issue) => issue.message).join("; ")} Your level edits are kept.`;
        }
        return null;
      },
      saved: async (opened) => {
        await content.refresh(true); await refreshAssetUrls(); await refreshClasses();
        assetChanged(opened.asset.id, opened.asset.type);
      },
    });
    // The Foliage tab beside Details (plan 5c F5): Foliage Types listed and edited in place, saved as the asset editor saves.
    const foliageTypes = createFoliageTypes({
      client: options.client, lookup: (id) => editableAsset(content.index().byId(id)), registry, modelBounds,
      draft: (guid) => (foliagePanel.active()?.asset.id === guid ? foliagePanel.active()!.value() : null),
    });
    foliageTools = createFoliageTools({
      edits: foliageEdits, editing: terrainEditing, viewport, actor: (id) => world!.context.actor(id),
      activeType: () => foliagePanel.selected() as AssetId | null, typeInfo: (type) => foliageTypes.info(type), status: (message, tone) => shell.status(message, tone),
    });
    const foliageBrush = foliageTools;
    foliageBrush.onChange(() => { if (foliageBrush.active) stopWaterTools(); });
    const foliagePaintPanel = createFoliagePaintPanel(doc, foliageBrush, (message, tone) => shell.status(message, tone));
    const foliagePanel = createFoliagePanel({
      document: doc, registry, client: options.client, catalog: assets, editor: session,
      tools: foliagePaintPanel.element, painted: (guid) => foliageEdits.session.count(guid as AssetId),
      lookup: (id) => editableAsset(content.index().byId(id)),
      pickAsset: (type) => openPicker({ document: doc, host: shell.root, title: "Select Asset", testId: "foliage-picker", items: assets.ofType(type).map((item) => ({ id: item.guid, label: item.name, note: item.file })) }),
      createAsset: async (type, name, values) => {
        const answer = await content.op({ op: "create", folder: "content", name, kind: "asset", type, values });
        if (answer.status === "refused") { shell.status(answer.message, "warning"); return null; }
        await content.refresh(true); await refreshAssetUrls();
        shell.status(`Created ${name}`);
        return answer.result.map((path) => content.index().byFile(path)?.id ?? null).find((id) => id !== null) ?? null;
      },
      saved: async (opened) => {
        await content.refresh(true); await refreshAssetUrls();
        assetChanged(opened.asset.id, opened.asset.type);
      },
      status: (message, tone) => shell.status(message, tone),
    });
    content.onChange(() => foliagePanel.refresh());
    let countsStale = false;
    foliageEdits.onChange(() => { countsStale = true; });
    frameListeners.add(() => {
      if (!countsStale) return;
      countsStale = false;
      foliagePanel.countsChanged();
    });
    // Leaving the tab turns the tool off (user decision 2026-11-25).
    shell.attachDetailsTab("Foliage", "foliage-tab", foliagePanel.element, (visible) => { if (!visible) foliageBrush.update({ tool: null }); });
    bindFoliageKeys(doc, foliageBrush);
    /** After an asset's file changed (saved here or on disk): caches forget it, the actors that use it read it again, its thumbnail redraws. */
    const assetChanged = (guid: string, type: string): void => {
      if (type === "forge.model") viewport.host?.cache.evict(`model:${guid}`);
      else if (type === "forge.material") viewport.host?.cache.evictMaterial(guid);
      // JSON assets a binding reads as documents (`forge.foliageType`): `json:<guid>`.
      viewport.host?.cache.evict(`json:${guid}`);
      if (type === LakeEcosystemProfileAssetType.name) waterBrush?.invalidateProfile(guid);
      if (type === RiverEcosystemProfileAssetType.name) riverLayers.invalidateProfile(guid);
      if (type === FOLIAGE_TYPE) { foliageTypes.forget(guid); foliageEdits.restream(); }
      const references = new Set([guid]);
      for (const item of content.index().assets) if (item.id && item.type === "forge.model" && JSON.stringify(options.assetUrls.importSettings(item.id)).includes(guid)) references.add(item.id);
      const users = session.level.level.actors.filter((actor) => {
        const value = JSON.stringify({ class: actor.class, components: effectiveComponents(actor, actor.class ? classes.get(actor.class) : undefined) });
        return [...references].some((id) => value.includes(id));
      });
      session.reload(users.map((actor) => actor.id));
      const item = content.index().byId(guid); if (item) thumbnails?.refresh(item);
    };
    // The open level follows the disk in the shell (liveRefresh.ts); the rest of the project here: the listing, the
    // renderer's file table, the classes, the assets the scene uses, the asset window.
    followDisk = async (files) => {
      hlodBuild.diskChanged(files.map((file) => file.path));
      // The index is the publication marker; intermediate proxy writes are not a new scene.
      if (files.some((file) => file.path === `${options.level}/hlod.json`)) {
        await refreshHlod(); updateHlodStatus();
      }
      await foliageEdits.diskChanged(files);
      const others = files.filter((file) => !file.path.startsWith(`${options.level}/`));
      if (others.length === 0) return;
      // Terrains changed by someone else (5d): clean edit sessions go, the drawn terrain reads the disk again.
      const staleTerrains = new Set(await landscapeSave.diskChanged(others));
      const previous = content.index();
      await content.refresh(true); await refreshAssetUrls(); await refreshClasses();
      updateHlodStatus();
      const changed = new Map<string, string>();
      for (const file of others) {
        // A removed or unreadable profile may have lost its GUID in the new index.
        const old = previous.byFile(file.path);
        if (old?.id && old.type === RiverEcosystemProfileAssetType.name) changed.set(old.id, old.type);
        const item = content.index().byFile(file.path) ?? content.index().byFile(file.path.replace(/\.meta\.json$/, ""));
        if (item?.id && item.type) changed.set(item.id, item.type);
      }
      for (const guid of staleTerrains) {
        viewport.host?.cache.evict(resourceKey.terrain(guid));
        changed.set(guid, "forge.terrain");
      }
      // A terrain the editor saved itself keeps its session and its drawing.
      for (const [guid, type] of changed) if (type === "forge.terrain" && !staleTerrains.has(guid) && terrainEditing.sessions().has(guid)) changed.delete(guid);
      for (const [guid, type] of changed) assetChanged(guid, type);
      assetEditor.diskChanged(others);
    };
    // The dev server's file events (tools/server/fileEvents.ts) come on Vite's HMR channel; the editor is dev-only.
    import.meta.hot?.on(FILE_EVENT, (body: { readonly files: readonly ChangedFile[] }) => void shell.diskChanged(body.files));
    shell.attachContent(
      createContentPanel({
        document: doc,
        shell: shell.root,
        store: content,
        storage,
        projectKey: options.projectName,
        activeLevel: options.level,
        status: (message, tone) => shell.status(message, tone),
        save: () => shell.save(),
        thumbnails,
        drag: assetDrop,
        canOpenAsset: (item) => { const asset = editableAsset(item); return !!asset && assetDocumentAdapter(asset, registry) !== null; },
        openAsset: (item) => { const asset = editableAsset(item); if (asset) void assetEditor.open(asset); },
        openLevel,
        newItems: newAssetItems(registry, editors),
        importExtensions: registry.assetTypes().flatMap((def) => (def.storage === "binary" ? def.extensions : [])),
        // A reimported model: the cache forgets it and the actors that use it read it again (step 6e). Another binary
        // (a texture inside materials, a sound) shows after a reload, as in Forge.
        reimported: (item) => {
          if (item.id === null) return;
          if (item.type === "forge.model") {
            viewport.host?.cache.evict(`model:${item.id}`);
            const users = session.level.level.actors.filter((actor) => JSON.stringify(actor).includes(item.id!)).map((actor) => actor.id);
            void assetUrlsReady.then(() => session.reload(users));
          } else {
            shell.status(`${item.name} reimported; reload the page to see it everywhere.`, "warning");
          }
        },
        levelActors: () => newLevelActors([EMPTY_ACTOR, ...editors.flatMap((editor) => editor.addActor)]),
        // The open level's actors that use an asset, saved or not (a delete is refused then; step 6c).
        inUse: (ids) => {
          if (ids.length === 0) return [];
          const names: string[] = [];
          for (const actor of session.level.level.actors) {
            const text = JSON.stringify(actor);
            if (ids.some((id) => text.includes(id))) names.push(actor.name);
          }
          return names;
        },
      }),
    );
    const warnings = opened.issues.filter((issue) => issue.severity === "warning");
    if (warnings.length > 0) shell.status(`Level read with ${warnings.length} warning(s): ${warnings[0]!.message}`, "warning");
    hlodBuild.start();

    const view = doc.defaultView!;
    let last: number | null = null;
    const frame = (now: number): void => {
      const dt = last === null ? 0 : (now - last) / 1000;
      last = now;
      try {
        if (assetEditor.isOpen() || vegetationStudio.isOpen()) {
          viewport.host?.frame(now);
          if (vegetationStudio.isOpen()) thumbnails?.pump();
          view.requestAnimationFrame(frame);
          return;
        }
        for (const listener of [...frameListeners]) listener(dt);
        const pose = viewport.playPose();
        streaming.update([pose.position[0], pose.position[2]], viewport.host?.quality.extensions?.viewDistanceMultiplier ?? 1);
        world!.tick(dt);
        viewport.frame(now);
        // A thumbnail draws between the viewport's frames, one at a time (step 6b).
        thumbnails?.pump();
      } catch (error) {
        shell.status(`The viewport stopped: ${error instanceof Error ? error.message : String(error)}`, "error");
        return;
      }
      view.requestAnimationFrame(frame);
    };
    view.requestAnimationFrame(frame);
  } catch (error) {
    shell.status(`The editor could not open ${options.level}: ${error instanceof Error ? error.message : String(error)}`, "error");
  }
}

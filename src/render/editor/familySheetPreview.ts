// The approval page's preview (vegetation plan §7.3, PG5): the published output
// of the recipe the page's list selects, its prototypes or one prototype's
// LODs and impostor, with the scale bar, under the preview's own weather.
// Rocks are drawn from their Foliage Types, plants from their family, buildings
// and street props from their models (buildings plan PB5, §7.4).

import type { AssetPreviewController, JsonObject } from "../../core/index.ts";
import type { RecipeLinks } from "../../engine/procgen/recipeLinks.ts";
import { foliageTypeDraw } from "../foliage/foliageTypeDraw.ts";
import type { FoliageTypeDraw } from "../foliage/foliageBatches.ts";
import { familyPrototype, plantDraw, type PlantFamilyFieldsRead } from "../plant/plantFamilies.ts";
import { Box3, type Material } from "three/webgpu";
import { modelParts } from "../resources/modelParts.ts";
import type { AssetPreviewContext } from "./assetPreview.ts";
import { createBuildingRow, type BuildingRow, type RowModel } from "./buildingRow.ts";
import { IMPOSTOR_LOD, type FamilyPreviewReaders } from "./familyPreview.ts";
import { createFamilyStage, type FamilyStage, type StageColumn } from "./familyStage.ts";
import { createPreviewEnvironment, previewControl, previewSlider } from "./previewEnvironment.ts";

export interface FamilySheetReaders extends FamilyPreviewReaders {
  /** A stored `forge.plantFamily`, normalised. */
  readonly family: (raw: unknown) => PlantFamilyFieldsRead | null;
}

export function createFamilySheetPreview(ctx: AssetPreviewContext, readers: FamilySheetReaders): AssetPreviewController {
  const doc = ctx.container.ownerDocument;
  const panel = doc.createElement("div"), bar = doc.createElement("div"), weather = doc.createElement("div"), stats = doc.createElement("output");
  panel.className = "tree-preview"; bar.className = "tree-preview-bar"; weather.className = "tree-preview-bar";
  const view = previewControl(doc, bar, "View", "select", "Bütün prototipler ya da bir prototipin LOD'ları.");
  const prototype = previewControl(doc, bar, "Prototype", "select", "LOD'ları gösterilen prototip.");
  prototype.disabled = true;
  const wear = previewSlider(doc, bar, "Wear", 0, "Önizlenen yıpranma: yerleşimin Wear değeri; yalnız bina ve donatıda.");
  stats.dataset.testid = "sheet-preview-stats";
  bar.append(stats); panel.append(bar, weather); ctx.container.append(panel);
  const environment = createPreviewEnvironment(doc, weather);
  // Plants and buildings stand on stages of their own; the page shows one at a time.
  let surface: HTMLElement | null = null, stage: FamilyStage | null = null, row: BuildingRow | null = null;
  const setStage = (buildings: boolean): void => {
    if (buildings ? row : stage) return;
    stage?.dispose(); row?.dispose(); surface?.remove();
    surface = doc.createElement("div"); surface.className = "tree-preview-surface"; panel.prepend(surface);
    [stage, row] = buildings ? [null, createBuildingRow(ctx, surface)] : [createFamilyStage(ctx, surface, environment), null];
    weather.hidden = buildings;
    for (const [control, hidden] of [[wear, !buildings], [prototype, buildings]] as const) control.closest("label")!.hidden = hidden;
    view.replaceChildren(new Option(buildings ? "All" : "Prototypes", "prototypes"), ...(buildings ? [] : [new Option("Side by Side", "lods")]));
  };
  const resources = ctx.host.resources(`family-sheet:${ctx.guid}`);
  let selected: string | null = null, links: RecipeLinks | null = null, disposed = false, ticket = 0;

  const seedName = ({ seed, young }: { readonly seed: number; readonly young: boolean }): string => (young ? `${seed} (young)` : String(seed));
  const drawsOf = async (shown: RecipeLinks): Promise<{ seed: string; lods: number; impostor: boolean; draw: FoliageTypeDraw }[]> => {
    const family = shown.family === null ? null : readers.family(await resources.json(shown.family) as JsonObject);
    const found = await Promise.all(shown.prototypes.map(async (entry) => {
      if (family) {
        const read = familyPrototype(family, shown.family!, entry.index);
        return read ? { seed: seedName(entry), lods: read.lods.length + 1, impostor: read.impostor !== null, draw: plantDraw(read, shown.family!, entry.index, false) } : null;
      }
      if (entry.foliageType === null) return null;
      const type = readers.foliageType(await resources.json(entry.foliageType));
      const draw = type ? foliageTypeDraw(entry.foliageType, { ...type, castShadow: false, cullStart: 0, cullEnd: 0 }, null) : null;
      return draw ? { seed: seedName(entry), lods: draw.lods.length + 1, impostor: false, draw } : null;
    }));
    return found.flatMap((entry) => (entry ? [entry] : []));
  };

  /** The published models of a building or prop recipe, each once under its seed. */
  const drawBuildings = async (shown: RecipeLinks, current: number): Promise<void> => {
    const chosen = view.value, names = shown.prototypes.map((entry, i) => (shown.generator === "prop" ? shown.recipe.name : shown.prototypes.findIndex(({ seed }) => seed === entry.seed) < i ? `${entry.seed} (mirror)` : `${entry.seed}`));
    view.replaceChildren(new Option("All", "prototypes"), ...names.map((name, i) => new Option(name, String(i))));
    view.value = names[Number(chosen)] === undefined ? "prototypes" : chosen;
    const picked = shown.prototypes.map((_, i) => i).filter((i) => view.value === "prototypes" || view.value === String(i));
    const owner = ctx.host.resources(`family-sheet:${ctx.guid}:${current}`);
    try {
      const models = await Promise.all(picked.map(async (i): Promise<RowModel> => {
        const model = await owner.model(shown.prototypes[i]!.mesh), materials = await Promise.all(model.slots.map((material, slot) => { const guid = model.slotMaterials[slot]; return guid ? owner.material(guid) : material; }));
        const box = new Box3().setFromObject(model.scene), [width, height, depth] = [box.max.x - box.min.x, box.max.y - Math.max(0, box.min.y), box.max.z - box.min.z];
        return {
          label: `${names[i]!} · ${[width, depth, height].map((metres) => metres.toFixed(1)).join(" × ")} m`, width, height, front: box.max.z, colour: i,
          pieces: modelParts(model, materials).map(({ geometry, material, local }) => ({ geometry, material: material as Material, tinted: true, local })),
        };
      }));
      if (disposed || current !== ticket || !row) { owner.releaseAll(); return; }
      if (models.length === 0) { owner.releaseAll(); stats.value = `${shown.recipe.name}: not generated yet.`; return; }
      row.show(models, Number(wear.value), `${shown.recipe.id}/${view.value}`, () => owner.releaseAll());
      stats.value = `${shown.recipe.name} · ${models.length} of ${names.length} models · a person of 1.75 m, a post marked every metre`;
    } catch (error) {
      owner.releaseAll();
      throw error;
    }
  };

  const draw = async (): Promise<void> => {
    const current = ++ticket, shown = links;
    if (!shown) return;
    const buildings = shown.generator === "building" || shown.generator === "prop";
    setStage(buildings);
    if (buildings) return drawBuildings(shown, current);
    const draws = await drawsOf(shown);
    if (disposed || current !== ticket) return;
    const at = Math.max(0, prototype.selectedIndex);
    prototype.replaceChildren(...draws.map((entry, index) => new Option(entry.seed, String(index))));
    prototype.selectedIndex = Math.min(at, draws.length - 1);
    const one = draws[prototype.selectedIndex];
    const columns: StageColumn[] = view.value === "lods" && one
      ? [
        ...Array.from({ length: one.lods }, (_, lod) => ({ label: `LOD ${lod}`, seed: 1, draw: { ...one.draw, id: `lod${lod}`, forcedLod: lod } })),
        ...(one.impostor ? [{ label: "Impostor", seed: 1, draw: { ...one.draw, id: "impostor", forcedLod: IMPOSTOR_LOD } }] : []),
      ]
      : draws.map((entry, index) => ({ label: `Seed ${entry.seed}`, seed: 1, draw: { ...entry.draw, id: `prototype${index}` } }));
    if (columns.length === 0) { stats.value = `${shown.recipe.name}: not generated yet.`; return; }
    if (stage && await stage.show(columns)) stats.value = `${shown.recipe.name} · ${draws.length} prototypes · scale ${stage.scale} m`;
  };
  const redraw = (): void => { draw().catch((error: unknown) => { if (!disposed) stats.value = error instanceof Error ? error.message : String(error); }); };
  view.onchange = () => { prototype.disabled = view.value === "prototypes"; redraw(); };
  prototype.onchange = redraw;
  wear.addEventListener("change", redraw);
  setStage(false);

  return {
    async update() {},
    select(recipe) {
      if (recipe === selected) return;
      selected = recipe;
      links = null;
      const current = ++ticket;
      void ctx.recipeLinks?.(recipe).then((found) => {
        if (disposed || current !== ticket) return;
        links = found;
        return draw();
      }).catch((error: unknown) => { if (!disposed && current === ticket) stats.value = error instanceof Error ? error.message : String(error); });
    },
    focus: () => (stage ?? row)?.focus(), setTool() {}, info: () => ({ slots: [], meshes: [] }),
    dispose() { disposed = true; stage?.dispose(); row?.dispose(); resources.releaseAll(); panel.remove(); },
  };
}

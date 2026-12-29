// A building recipe's live preview (buildings plan PB2, §7): its prototypes in a row (buildingRow.ts), built from the
// draft as `forge generate` builds them and drawn with the style's own materials. View picks one of them. A street prop's recipe (PB4) is shown the same way.

import { BufferAttribute, BufferGeometry, Mesh, type Material } from "three/webgpu";
import type { JsonObject } from "../../core/index.ts";
import { generateBuilding, slotMaterials, type GeneratedBuilding } from "../../engine/procgen/building/buildingGenerator.ts";
import { buildingVariants, type BuildingRecipeDocument, type BuildingStyle } from "../../engine/procgen/building/buildingRecipe.ts";
import { generateStreetProp, type StreetPropRecipe } from "../../engine/procgen/props/streetProp.ts";
import { EDGE_ATTRIBUTE, foldTint, ROOM_ATTRIBUTE, TINT_ATTRIBUTE, WEAR_ATTRIBUTE } from "../materials/placementColor.ts";
import type { AssetPreviewContext, StudioAssetPreview } from "./assetPreview.ts";
import { createBuildingRow } from "./buildingRow.ts";
import { previewControl, previewSlider } from "./previewEnvironment.ts";

interface Shown {
  readonly key: string;
  readonly slots: GeneratedBuilding["slots"];
  readonly bounds: GeneratedBuilding["bounds"];
  readonly width: number;
  readonly height: number;
  readonly triangles: number;
  readonly warnings: readonly string[];
  readonly label: string;
}
interface Subjects {
  readonly noun: string;
  /** Names of what the recipe makes, in order. */
  names(recipe: JsonObject): string[];
  make(recipe: JsonObject, style: BuildingStyle, index: number): Shown;
}

const BUILDINGS: Subjects = {
  noun: "building",
  names: (recipe) => buildingVariants(recipe).map(({ seed, mirror }) => `${seed}${mirror ? " (mirror)" : ""}`),
  make(recipe, style, index) {
    const building = generateBuilding(recipe as unknown as BuildingRecipeDocument, style, buildingVariants(recipe)[index]!), { key, width, depth, height, storeys, roof, triangles } = building;
    return { ...building, label: `${key} · ${width} × ${depth} × ${height} m · ${storeys} fl. · ${roof} · ${triangles.toLocaleString("en-US")}` };
  },
};
const PROPS: Subjects = {
  noun: "model",
  names: (recipe) => [String(recipe.kind)],
  make(recipe, style) {
    const prop = generateStreetProp(style, recipe as unknown as StreetPropRecipe), { min, max } = prop.bounds, key = String(recipe.kind);
    const [width, height, depth] = [0, 1, 2].map((axis) => Number((max[axis]! - min[axis]!).toFixed(2))) as [number, number, number];
    return { key, ...prop, width, height, warnings: [], label: `${key} · ${width} × ${depth} × ${height} m · ${prop.triangles.toLocaleString("en-US")}` };
  },
};

function geometryOf({ mesh, uvs, tint, edges, wear, rooms }: GeneratedBuilding["slots"][number]): BufferGeometry {
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(mesh.positions, 3));
  geometry.setAttribute("normal", new BufferAttribute(mesh.normals, 3));
  geometry.setAttribute("uv", new BufferAttribute(uvs, 2));
  if (rooms) geometry.setAttribute(ROOM_ATTRIBUTE, new BufferAttribute(rooms, 4));
  if (tint) geometry.setAttribute(TINT_ATTRIBUTE, new BufferAttribute(tint, 1));
  if (edges) geometry.setAttribute(EDGE_ATTRIBUTE, new BufferAttribute(edges, 4));
  if (wear) geometry.setAttribute(WEAR_ATTRIBUTE, new BufferAttribute(wear, 4));
  geometry.setIndex(new BufferAttribute(mesh.indices, 1));
  foldTint(new Mesh(geometry));
  return geometry;
}

export const createBuildingPreview = (ctx: AssetPreviewContext): StudioAssetPreview => createPreview(ctx, BUILDINGS);
export const createPropPreview = (ctx: AssetPreviewContext): StudioAssetPreview => createPreview(ctx, PROPS);

function createPreview(ctx: AssetPreviewContext, subjects: Subjects): StudioAssetPreview {
  const doc = ctx.container.ownerDocument;
  const panel = doc.createElement("div"), surface = doc.createElement("div"), bar = doc.createElement("div"), stats = doc.createElement("output");
  panel.className = "tree-preview"; surface.className = "tree-preview-surface"; bar.className = "tree-preview-bar";
  stats.dataset.testid = "building-preview-stats";
  const view = previewControl(doc, bar, "View", "select", "Bütün prototipler yan yana ya da tek bina.");
  const wear = previewSlider(doc, bar, "Wear", 0, "Önizlenen yıpranma: yerleşimin Wear değeri; tarife yazılmaz.");
  const hour = previewControl(doc, bar, "Hour", "select", "Sanal odaların gün içindeki ışığı. Yalnız önizlemeyi etkiler.");
  hour.dataset.testid = "building-preview-hour";
  for (const h of [5, 6, 9, 12, 18, 20, 22, 0, 2]) hour.add(new Option(`${String(h).padStart(2, "0")}:00`, String(h)));
  hour.value = "12";
  const hourLabel = hour.parentElement!;
  hourLabel.remove();
  bar.append(stats); panel.append(surface, bar); ctx.container.append(panel);
  const row = createBuildingRow(ctx, surface);
  hour.addEventListener("change", () => row.previewHour(Number(hour.value)));
  let shown = false, ticket = 0, disposed = false, timer = 0, recipe: JsonObject = {};

  async function build(): Promise<void> {
    const current = ++ticket, resources = ctx.host.resources(`building-preview:${ctx.guid}:${current}`);
    try {
      if (typeof recipe.style !== "string") throw new Error("choose a Style");
      const style = await resources.json(recipe.style) as unknown as BuildingStyle;
      const variants = subjects.names(recipe).map((_, i) => i), started = performance.now();
      const chosen = view.value === "all" || view.value === "" ? variants : variants.filter((i) => `${i}` === view.value);
      const buildings = chosen.map((variant) => subjects.make(recipe, style, variant));
      const took = performance.now() - started;
      const materials = await Promise.all(buildings.map(({ slots }) => Promise.all(slotMaterials(style, slots).map((guid): Promise<Material | null> => guid ? resources.material(guid) : Promise.resolve(null)))));
      if (disposed || current !== ticket) { resources.releaseAll(); return; }
      const geometries = buildings.map(({ slots }) => slots.map(geometryOf));
      if (buildings.some(({ slots }) => slots.some(slot => slot.rooms))) {
        bar.insertBefore(hourLabel, stats);
        row.previewHour(Number(hour.value));
      } else if (hourLabel.parentElement) {
        hourLabel.remove();
        row.previewHour(12);
      }
      row.show(buildings.map(({ label, width, height, bounds, slots }, i) => ({
        label, width, height, front: bounds.max[2], colour: chosen[i]!, pieces: slots.map((slot, k) => ({ geometry: geometries[i]![k]!, material: materials[i]![k] ?? null, tinted: slot.tint !== null })),
      })), Number(wear.value), `${view.value}/${buildings.map(({ key }) => key).join()}`, () => { for (const geometry of geometries.flat()) geometry.dispose(); resources.releaseAll(); });
      const triangles = buildings.reduce((sum, building) => sum + building.triangles, 0), warnings = buildings.flatMap(({ key, warnings: list }) => list.map((text) => `${key}: ${text}`));
      stats.textContent = `${buildings.length} ${subjects.noun}${buildings.length === 1 ? "" : "s"} · ${triangles.toLocaleString("en-US")} triangles · ${took.toFixed(0)} ms${warnings.length ? ` · ${warnings.length} warning(s)` : ""}`;
      stats.title = warnings.join("\n");
      ctx.status(warnings[0] ?? "");
    } catch (error) {
      resources.releaseAll();
      if (disposed || current !== ticket) return;
      // The last good row stays while a draft cannot be built.
      const message = error instanceof Error ? error.message : String(error);
      stats.textContent = message; ctx.status(message); row.ready();
    }
    shown = true;
  }
  view.addEventListener("change", () => void build());
  wear.addEventListener("change", () => void build());

  return {
    async update(value) {
      recipe = value as JsonObject;
      const names = subjects.names(recipe).map((name, i) => new Option(name, `${i}`)), chosen = view.value;
      view.replaceChildren(new Option("All", "all"), ...names);
      view.value = names.some((option) => option.value === chosen) ? chosen : "all";
      if (!shown) return build();
      clearTimeout(timer);
      timer = window.setTimeout(() => void build(), 120);
    },
    focus: () => row.focus(), setTool() {}, info: () => ({ slots: [], meshes: [] }),
    dispose() { disposed = true; ticket += 1; clearTimeout(timer); row.dispose(); panel.remove(); },
  };
}

// A building recipe's live preview (buildings plan PB2, §7): its prototypes in a row, each with a different
// placement colour, built from the draft as `forge generate` builds them and drawn with the style's own materials,
// beside a person and a bar marked every metre. View picks one of them.

import {
  AmbientLight, BoxGeometry, BufferAttribute, BufferGeometry, CapsuleGeometry, Color, DirectionalLight, GridHelper, Group, InstancedMesh, Matrix4,
  Mesh, MeshStandardNodeMaterial, NoToneMapping, PerspectiveCamera, Scene, SRGBColorSpace, Vector3, type Material,
} from "three/webgpu";
import type { JsonObject } from "../../core/index.ts";
import { generateBuilding, slotMaterials, type GeneratedBuilding } from "../../engine/procgen/building/buildingGenerator.ts";
import { buildingVariants, type BuildingRecipeDocument, type BuildingStyle } from "../../engine/procgen/building/buildingRecipe.ts";
import { foldTint, materialWears, TINT_ATTRIBUTE, WEAR_ATTRIBUTE, wornInstanceColor } from "../materials/placementColor.ts";
import { EDGE_ATTRIBUTE } from "../materials/surfaceWear.ts";
import type { AssetPreviewContext, StudioAssetPreview } from "./assetPreview.ts";
import { createAssetPreviewControls } from "./assetPreviewControls.ts";
import { previewControl, previewSlider } from "./previewEnvironment.ts";
import { createPreviewLabels } from "./previewLabels.ts";

const GAP = 3, PERSON = 1.75;
/** Plausible plaster colours, so the tint mask shows; the world's come from its region profile. */
const COLOURS = ["#f2ece0", "#d9c3a0", "#c9d2cc", "#e0b89a", "#b9c6d0", "#e8d9a8"];

function geometryOf({ mesh, uvs, tint, edges, wear }: GeneratedBuilding["slots"][number]): BufferGeometry {
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(mesh.positions, 3));
  geometry.setAttribute("normal", new BufferAttribute(mesh.normals, 3));
  geometry.setAttribute("uv", new BufferAttribute(uvs, 2));
  if (tint) geometry.setAttribute(TINT_ATTRIBUTE, new BufferAttribute(tint, 1));
  if (edges) geometry.setAttribute(EDGE_ATTRIBUTE, new BufferAttribute(edges, 4));
  if (wear) geometry.setAttribute(WEAR_ATTRIBUTE, new BufferAttribute(wear, 4));
  geometry.setIndex(new BufferAttribute(mesh.indices, 1));
  return geometry;
}

export function createBuildingPreview(ctx: AssetPreviewContext): StudioAssetPreview {
  const doc = ctx.container.ownerDocument;
  const panel = doc.createElement("div"), surface = doc.createElement("div"), bar = doc.createElement("div"), stats = doc.createElement("output");
  panel.className = "tree-preview"; surface.className = "tree-preview-surface"; bar.className = "tree-preview-bar";
  stats.dataset.testid = "building-preview-stats";
  const view = previewControl(doc, bar, "View", "select", "Bütün prototipler yan yana ya da tek bina.");
  const wear = previewSlider(doc, bar, "Wear", 0, "Önizlenen yıpranma: yerleşimin Wear değeri; tarife yazılmaz.");
  bar.append(stats); panel.append(surface, bar); ctx.container.append(panel);

  const scene = new Scene(), subject = new Group(), camera = new PerspectiveCamera(35, 1, 0.05, 2000);
  scene.background = new Color(ctx.studio ? 0xe7eeea : 0x272d33);
  const sun = new DirectionalLight(0xfff3dc, 2.8); sun.position.set(5, 8, 9);
  const grid = new GridHelper(200, 200, ctx.studio ? 0xaab9af : 0x515960, ctx.studio ? 0xc9d4cd : 0x354048);
  scene.add(subject, grid, new AmbientLight(0xe3edff, 1.4), sun);
  const controls = createAssetPreviewControls(surface, camera, { uvw: () => null, edit() {} });
  const labels = createPreviewLabels(surface);
  let ready = false, framed = "", ticket = 0, disposed = false, timer = 0, recipe: JsonObject = {};
  let owned: { dispose(): void }[] = [], held: ReturnType<typeof ctx.host.resources> | null = null;
  const release = ctx.host.preview(surface, (renderer, width, height) => {
    camera.aspect = width / height; camera.updateProjectionMatrix();
    const { toneMapping, toneMappingExposure, outputColorSpace } = renderer;
    try {
      // Its own light, not the open level's exposure.
      renderer.toneMapping = NoToneMapping; renderer.toneMappingExposure = 1; renderer.outputColorSpace = SRGBColorSpace;
      renderer.render(scene, camera);
    } finally {
      renderer.toneMapping = toneMapping; renderer.toneMappingExposure = toneMappingExposure; renderer.outputColorSpace = outputColorSpace;
    }
    labels.place(camera, width, height);
    if (ready) ctx.container.dataset.previewReady = "1";
  });
  ctx.host.setCamera(camera);

  const own = <T extends { dispose(): void }>(item: T): T => { owned.push(item); return item; };
  const clear = (): void => { subject.clear(); for (const item of owned.splice(0)) item.dispose(); held?.releaseAll(); held = null; };

  async function build(): Promise<void> {
    const current = ++ticket, resources = ctx.host.resources(`building-preview:${ctx.guid}:${current}`);
    try {
      if (typeof recipe.style !== "string") throw new Error("choose a Style");
      const style = await resources.json(recipe.style) as unknown as BuildingStyle;
      const variants = buildingVariants(recipe), started = performance.now();
      const chosen = view.value === "all" || view.value === "" ? variants : variants.filter((_, i) => `${i}` === view.value);
      const buildings = chosen.map((variant) => generateBuilding(recipe as unknown as BuildingRecipeDocument, style, variant));
      const took = performance.now() - started;
      const materials = await Promise.all(buildings.map(({ slots }) => Promise.all(slotMaterials(style, slots).map((guid): Promise<Material | null> => guid ? resources.material(guid) : Promise.resolve(null)))));
      if (disposed || current !== ticket) { resources.releaseAll(); return; }
      clear(); held = resources;
      const plain = own(new MeshStandardNodeMaterial({ color: new Color(0.55, 0.53, 0.5), roughness: 0.9 })), white = new Color(1, 1, 1);
      const total = buildings.reduce((sum, { width }) => sum + width + GAP, -GAP), marks: { text: string; position: Vector3 }[] = [];
      let x = -total / 2;
      buildings.forEach((building, i) => {
        const at = x + building.width / 2, colour = new Color(COLOURS[variants.indexOf(chosen[i]!) % COLOURS.length]);
        building.slots.forEach((slot, k) => {
          // Drawn as a level draws it: the placement's colour is an instance colour, and the material says where it shows.
          const mesh = own(new InstancedMesh(own(geometryOf(slot)), materials[i]![k] ?? plain, 1));
          mesh.setMatrixAt(0, new Matrix4().makeTranslation(at, 0, 0));
          const shown = slot.tint ? colour : white;
          mesh.setColorAt(0, materialWears(mesh.material) ? wornInstanceColor(new Color().copy(shown), Number(wear.value)) : shown);
          mesh.frustumCulled = false;
          foldTint(mesh);
          subject.add(mesh);
        });
        const { key, width, depth, height, storeys, roof, triangles } = building;
        marks.push({ text: `${key} · ${width} × ${depth} × ${height} m · ${storeys} fl. · ${roof} · ${triangles.toLocaleString("en-US")}`, position: new Vector3(at, 0, building.bounds.max[2] + 0.6) });
        x += width + GAP;
      });
      // A person and a post marked every metre, in front of the row's left end.
      const front = Math.max(...buildings.map(({ bounds }) => bounds.max[2])), tall = Math.ceil(Math.max(...buildings.map(({ height }) => height)));
      const person = new Mesh(own(new CapsuleGeometry(0.22, PERSON - 0.44, 4, 12)), own(new MeshStandardNodeMaterial({ color: new Color(0.2, 0.42, 0.62), roughness: 0.8 })));
      person.position.set(-total / 2 - 1.6, PERSON / 2, front);
      subject.add(person);
      const dark = own(new MeshStandardNodeMaterial({ color: new Color(0.05, 0.05, 0.05) })), light = own(new MeshStandardNodeMaterial({ color: new Color(0.9, 0.9, 0.9) })), metre = own(new BoxGeometry(0.08, 1, 0.08));
      for (let y = 0; y < tall; y += 1) {
        const piece = new Mesh(metre, y % 2 ? light : dark);
        piece.position.set(-total / 2 - 0.9, y + 0.5, front);
        subject.add(piece);
      }
      labels.set(marks);
      const layout = `${view.value}/${buildings.map(({ key }) => key).join()}`;
      if (framed !== layout) { controls.frame(subject, chosen.length > 1); framed = layout; }
      const triangles = buildings.reduce((sum, building) => sum + building.triangles, 0), warnings = buildings.flatMap(({ key, warnings: list }) => list.map((text) => `${key}: ${text}`));
      stats.textContent = `${buildings.length} buildings · ${triangles.toLocaleString("en-US")} triangles · ${took.toFixed(0)} ms${warnings.length ? ` · ${warnings.length} warning(s)` : ""}`;
      stats.title = warnings.join("\n");
      ctx.status(warnings[0] ?? "");
      ready = true;
    } catch (error) {
      resources.releaseAll();
      if (disposed || current !== ticket) return;
      // The last good row stays while a draft cannot be built.
      const message = error instanceof Error ? error.message : String(error);
      stats.textContent = message; ctx.status(message); ready = true;
    }
  }
  view.addEventListener("change", () => void build());
  wear.addEventListener("change", () => void build());

  return {
    async update(value) {
      recipe = value as JsonObject;
      const names = buildingVariants(recipe).map((variant, i) => new Option(`${variant.seed}${variant.mirror ? " (mirror)" : ""}`, `${i}`)), chosen = view.value;
      view.replaceChildren(new Option("All", "all"), ...names);
      view.value = names.some((option) => option.value === chosen) ? chosen : "all";
      if (!ready) return build();
      clearTimeout(timer);
      timer = window.setTimeout(() => void build(), 120);
    },
    focus: () => controls.frame(subject, view.value === "all"), setTool() {}, info: () => ({ slots: [], meshes: [] }),
    dispose() {
      disposed = true; ticket += 1; clearTimeout(timer); clear(); controls.dispose(); labels.dispose(); grid.dispose(); release(); scene.clear(); panel.remove();
    },
  };
}

import { stringifyDocument, type SaveClient, type SchemaRegistry } from "../../core/index.ts";
import { MODEL_RECIPE_TYPES } from "../../engine/procgen/recipeOutputs.ts";
import type { StudioAssetPreview } from "../../render/editor/assetPreview.ts";
import type { AssetUrls } from "../../render/resources/assetUrls.ts";
import { contentTypeLabel, type ContentIndex } from "../content/contentModel.ts";
import type { ContentThumbnails } from "../content/contentThumbnails.ts";
import { openPicker } from "../details/pickerPopover.ts";
import { createFormView } from "../ui/formView.ts";
import { assetDocumentAdapter, type EditableAsset } from "./assetDocument.ts";
import type { OpenAssetPreview } from "./assetPreviews.ts";
import { fetchRecipeLinks } from "./recipeClient.ts";
import studioStyle from "./vegetationStudio.css?inline";
import type { SurfacePreviewResult } from "./vegetationSurface.worker.ts";

const TYPES: Readonly<Record<string, string>> = {
  "forge.treeRecipe": "Trees & shrubs", "forge.grassRecipe": "Grasses & flowers", "forge.frondRecipe": "Ferns",
  "forge.rockRecipe": "Rocks", "forge.deadwoodRecipe": "Deadwood", "forge.litterRecipe": "Ground litter",
  "forge.surfaceTextureRecipe": "Surface textures", "forge.treeGenRecipe": "TreeGen references",
  "forge.model": "Environment models",
};
const DRAFT_TYPES = new Set<string>([...MODEL_RECIPE_TYPES, "forge.surfaceTextureRecipe"]);

interface StudioOptions {
  readonly document: Document;
  readonly registry: SchemaRegistry;
  readonly client: SaveClient;
  readonly index: () => ContentIndex;
  readonly urls: AssetUrls;
  readonly thumbnails: ContentThumbnails;
  readonly preview: OpenAssetPreview;
}

export function createVegetationStudio(options: StudioOptions) {
  const doc = options.document, window = doc.defaultView!;
  const element = <K extends keyof HTMLElementTagNameMap>(tag: K, className = "", label = "") => {
    const node = doc.createElement(tag);
    node.className = className;
    node.textContent = label;
    return node;
  };
  let active: HTMLDialogElement | null = null;
  let lastAsset: string | null = null;
  const drafts = new Map<string, Record<string, unknown>>();

  function open(): void {
    if (active) return;
    const dialog = element("dialog", "vegetation-studio forge-kit");
    dialog.dataset.testid = "vegetation-studio";
    dialog.setAttribute("aria-label", "Vegetation Studio");
    const style = element("style", "", studioStyle);
    const header = element("header", "studio-header"), brand = element("strong", "studio-brand", "Vegetation Studio");
    const workspace = element("div", "studio-workspace"), library = element("aside", "studio-library"), pane = element("section", "studio-viewport");
    const inspector = element("aside", "studio-inspector"), info = element("div", "studio-inspector-body"), status = element("footer", "studio-status");
    const list = element("div", "studio-cards"), count = element("small", "studio-count"), search = element("input", "studio-search");
    const type = element("select", "studio-type"), display = element("div", "studio-views");
    const downloadMenu = element("details", "studio-export"), exportLabel = element("summary", "studio-primary", "Export");
    const exportOptions = element("div", "studio-export-options");
    pane.setAttribute("aria-label", "3D preview");
    status.setAttribute("role", "status");
    search.type = "search"; search.placeholder = "Search assets…"; search.setAttribute("aria-label", "Search vegetation assets");
    type.setAttribute("aria-label", "Asset type");
    type.append(new Option("All Forge assets", ""), ...Object.entries(TYPES).map(([key, label]) => new Option(label, key)));

    const button = (label: string, run: () => void, parent: HTMLElement) => {
      const control = element("button", "", label);
      control.type = "button";
      control.addEventListener("click", run);
      parent.append(control);
      return control;
    };
    const report = (message: string) => { status.textContent = message; };
    let selected: EditableAsset | null = null, draft: Record<string, unknown> | null = null;
    let preview: StudioAssetPreview | null = null, ticket = 0, listView = false;
    let surfaceWorker: Worker | null = null, surfaceTimer = 0;
    const grid = button("Grid", () => setList(false), display), rows = button("List", () => setList(true), display);
    const download = (blob: Blob, filename: string) => {
      const url = window.URL.createObjectURL(blob), anchor = element("a");
      anchor.href = url; anchor.download = filename; anchor.click();
      window.setTimeout(() => window.URL.revokeObjectURL(url), 30_000);
    };
    const modelOf = new Map<string, NonNullable<ReturnType<ContentIndex["byId"]>>>();
    const assets = options.index().assets;
    for (const item of assets) {
      if (item.type === "forge.model" && /_lod0\.glb$/i.test(item.file) && !modelOf.has(item.folder)) modelOf.set(item.folder, item);
    }
    const recipeFolder = (file: string, name: string) => `${file.slice(0, file.lastIndexOf("/"))}/${name}`;
    const recipeFolders = new Set(assets.filter(item => item.type && item.type !== "forge.model" && item.type in TYPES).map(item => recipeFolder(item.file, item.name)));
    const thumbnailOf = (asset: EditableAsset) => asset.type === "forge.model" ? options.index().byId(asset.id) : modelOf.get(recipeFolder(asset.file, asset.name));
    const recipes = assets.flatMap((item): EditableAsset[] => {
      if (!item.id || !item.type || !(item.type in TYPES)) return [];
      if (item.type === "forge.model" && (recipeFolders.has(item.folder) || !/\/(procgen|environment|nature|vegetation)\//i.test(item.file)
        || /_lod[1-9]\d*\./i.test(item.file) || !/\.glb$/i.test(item.file))) return [];
      return [{ ...item, id: item.id, type: item.type, name: item.type === "forge.model" ? item.name.replace(/_lod0$/i, "") : item.name }];
    });
    const downloadAsset = async (guid: string, filename: string) => {
      try {
        const url = options.urls.url(guid);
        if (!url) throw new Error("The asset is missing from the index.");
        const response = await window.fetch(url, { headers: options.urls.headers });
        if (!response.ok) throw new Error(`Asset request failed (${response.status}).`);
        download(await response.blob(), filename);
      } catch (error) { report(String(error)); }
    };
    const recipeExport = button("Recipe JSON", () => {
      if (selected && draft) download(new Blob([stringifyDocument(draft)], { type: "application/json" }), selected.file.split("/").at(-1)!);
      downloadMenu.open = false;
    }, exportOptions);
    const meshExport = button("Preview geometry (.glb)", () => {
      try {
        const mesh = preview?.exportMesh?.();
        if (!mesh || !selected) { report("Wait for the selected seed and LOD to finish generating."); return; }
        download(new Blob([new Uint8Array(mesh).buffer], { type: "model/gltf-binary" }), `${selected.name}.glb`);
        downloadMenu.open = false;
      } catch (error) { report(String(error)); }
    }, exportOptions);
    const publishedExport = button("Published model (.glb)", () => {
      const model = selected && thumbnailOf(selected);
      if (model?.id) void downloadAsset(model.id, model.file.split("/").at(-1)!);
      downloadMenu.open = false;
    }, exportOptions);
    const surfaceExports = element("div", "studio-surface-exports");
    exportOptions.append(surfaceExports);
    downloadMenu.append(exportLabel, exportOptions);
    header.append(brand, downloadMenu);
    button("Close", () => dialog.close(), header);
    const libraryTitle = element("h2", "studio-panel-bar", "Asset library");
    libraryTitle.append(count);
    library.append(libraryTitle, search, type, display, list);
    inspector.append(element("h2", "studio-panel-bar", "Inspector"), info);
    workspace.append(library, pane, inspector);
    dialog.append(style, header, workspace, status);

    const observer = new window.IntersectionObserver((entries) => {
      for (const { target, isIntersecting } of entries) {
        if (!isIntersecting || !(target instanceof window.HTMLElement)) continue;
        const model = options.index().byId(target.dataset.model ?? "");
        if (model) options.thumbnails.attach(model, target);
        observer.unobserve(target);
      }
    }, { root: list });
    const drawCards = () => {
      observer.disconnect();
      const query = search.value.trim().toLowerCase();
      const matches = recipes.filter(asset => (type.value ? asset.type === type.value : asset.type !== "forge.treeGenRecipe")
        && `${asset.name} ${TYPES[asset.type]}`.toLowerCase().includes(query));
      count.textContent = String(matches.length);
      list.replaceChildren();
      for (const asset of matches) {
        const card = button("", () => void choose(asset), list);
        card.className = "studio-card";
        card.dataset.assetId = asset.id;
        card.title = asset.file;
        card.setAttribute("aria-pressed", String(asset.id === selected?.id));
        const model = thumbnailOf(asset), thumb = element("span", "studio-card-thumb", contentTypeLabel(asset.type));
        card.append(thumb, element("span", "studio-card-name", asset.name));
        if (model?.id) { thumb.dataset.model = model.id; observer.observe(thumb); }
      }
      if (!matches.length) list.append(element("p", "studio-empty", "No matching assets."));
    };
    function setList(value: boolean): void {
      listView = value;
      list.classList.toggle("is-list", listView);
      grid.setAttribute("aria-pressed", String(!listView));
      rows.setAttribute("aria-pressed", String(listView));
    }

    const stopSurface = () => {
      window.clearTimeout(surfaceTimer);
      surfaceWorker?.terminate(); surfaceWorker = null;
    };
    const drawSurface = (value: Record<string, unknown>) => {
      stopSurface();
      surfaceTimer = window.setTimeout(() => {
        const worker = new Worker(new URL("./vegetationSurface.worker.ts", import.meta.url), { type: "module" });
        surfaceWorker = worker;
        worker.onerror = event => { if (surfaceWorker === worker) report(event.message); };
        worker.onmessage = ({ data }: MessageEvent<SurfacePreviewResult>) => {
          if (surfaceWorker !== worker) return;
          worker.terminate(); surfaceWorker = null;
          if ("error" in data) { report(data.error); return; }
          const maps = element("div", "studio-maps");
          data.maps.forEach((bytes, index) => {
            const name = ["Base color", "Normal", "ORM"][index]!;
            const figure = element("figure"), canvas = element("canvas");
            canvas.width = data.size; canvas.height = data.size;
            const pixels = new Uint8ClampedArray(bytes);
            for (let alpha = 3; alpha < pixels.length; alpha += 4) pixels[alpha] = 255;
            canvas.getContext("2d")?.putImageData(new ImageData(pixels, data.size, data.size), 0, 0);
            figure.append(canvas, element("figcaption", "", name)); maps.append(figure);
          });
          pane.replaceChildren(maps);
        };
        worker.postMessage(value);
      }, 120);
    };

    async function choose(asset: EditableAsset): Promise<void> {
      if (asset.id === selected?.id) return;
      const loading = ++ticket;
      selected = asset; lastAsset = asset.id; draft = null;
      preview?.dispose(); preview = null; stopSurface();
      pane.replaceChildren(); delete pane.dataset.previewReady; info.replaceChildren();
      surfaceExports.replaceChildren();
      for (const card of list.querySelectorAll<HTMLElement>("[data-asset-id]")) card.setAttribute("aria-pressed", String(card.dataset.assetId === asset.id));
      recipeExport.disabled = true; meshExport.disabled = true; publishedExport.disabled = !thumbnailOf(asset);
      info.append(element("h3", "studio-asset-name", asset.name), element("p", "studio-asset-type", TYPES[asset.type]));
      report("Loading asset…");
      try {
        const adapter = assetDocumentAdapter(asset, options.registry);
        if (!adapter) throw new Error("No recipe editor is available for this asset.");
        const saved = drafts.get(asset.id) ?? await options.client.read(adapter.path).then(file => file && adapter.normalize(JSON.parse(file.text)).value);
        if (loading !== ticket || !dialog.open) return;
        if (!saved) throw new Error("The recipe could not be read.");
        draft = saved;
        recipeExport.disabled = asset.type === "forge.model";
        const model = thumbnailOf(asset);
        if (asset.type === "forge.model") {
          preview = options.preview("forge.model", asset, pane, () => {}, report, true);
          await preview?.update(saved);
        } else if (asset.type === "forge.treeGenRecipe" && model?.id) {
          const reference: EditableAsset = { ...model, id: model.id, type: "forge.model" };
          const meta = await options.client.read(`${model.file}.meta.json`);
          if (loading !== ticket || !dialog.open) return;
          if (meta) {
            preview = options.preview("forge.model", reference, pane, () => {}, report, true);
            await preview?.update(JSON.parse(meta.text));
          }
        } else if (MODEL_RECIPE_TYPES.some((type) => type === asset.type)) {
          preview = options.preview(asset.type, asset, pane, () => {}, report, true);
          await preview?.update(saved);
        } else if (asset.type === "forge.surfaceTextureRecipe") {
          drawSurface(saved);
          const stem = asset.file.slice(0, -".surfacetexturerecipe.json".length);
          for (const [slot, label] of [["basecolor", "Base color"], ["normal", "Normal"], ["orm", "ORM"]]) {
            const path = `${stem}/${asset.name}_${slot}`;
            const map = options.index().byFile(`${path}.ktx2`) ?? options.index().byFile(`${path}.png`);
            if (map?.id) button(`Published ${label}`, () => {
              void downloadAsset(map.id!, map.file.split("/").at(-1)!); downloadMenu.open = false;
            }, surfaceExports);
          }
        }
        if (loading !== ticket || !dialog.open) return;
        meshExport.disabled = !preview?.exportMesh;
        if (!preview && asset.type !== "forge.surfaceTextureRecipe") pane.append(element("p", "studio-empty", "This asset has no 3D mesh preview."));

        const tabs = element("div", "studio-tabs"), formHost = element("div", "studio-inspector-form");
        const fields = adapter.fields.filter(field => field.key !== "generatorVersion");
        const materialFields = fields.filter(field => /^(material|materials|bark|treeGenStone|treeGenBark|oakBark)$/.test(field.key));
        const renderTab = (material: boolean) => {
          shape.setAttribute("aria-pressed", String(!material));
          materials.setAttribute("aria-pressed", String(material));
          formHost.replaceChildren();
          if (!draft) return;
          const form = createFormView({ document: doc, fields: material ? materialFields : fields.filter(field => !materialFields.includes(field)), value: draft,
            testIdPrefix: "studio-field", disabled: !DRAFT_TYPES.has(asset.type), accordion: true, warn: report,
            pickAsset: type => openPicker({ document: doc, host: dialog, title: "Select Asset", testId: "studio-asset-picker",
              items: options.index().assets.flatMap(item => item.id && item.type === type ? [{ id: item.id, label: item.name, note: item.file }] : []) }),
            assetLabel: id => options.index().byId(id)?.name ?? null, onChange(change) {
              const checked = adapter.normalize(change.next);
              if (!checked.ok || !checked.value) { report(checked.issues.map(issue => issue.message).join("\n")); return; }
              draft = checked.value;
              drafts.set(asset.id, draft);
              form.update(draft);
              void preview?.update(draft).catch(error => report(String(error)));
              if (asset.type === "forge.surfaceTextureRecipe") drawSurface(draft);
              report("Draft · export to keep changes");
            },
          });
          formHost.append(form.element);
          if (material && MODEL_RECIPE_TYPES.some(type => type === asset.type)) {
            void fetchRecipeLinks(asset.id).then(({ uses }) => {
              if (loading !== ticket || !form.element.isConnected) return;
              for (const link of uses.filter(link => link.type === "forge.surfaceTextureRecipe")) {
                const target = recipes.find(recipe => recipe.id === link.id);
                if (target) button(`Open ${link.name}`, () => void choose(target), formHost);
              }
            }).catch(error => report(String(error)));
          }
        };
        const shape = button(asset.type === "forge.surfaceTextureRecipe" ? "Texture" : "Shape", () => renderTab(false), tabs);
        const materials = button("Material", () => renderTab(true), tabs);
        if (fields.length && asset.type !== "forge.model") { info.append(tabs, formHost); renderTab(false); }
        report(drafts.has(asset.id) ? "Draft · export to keep changes" : "");
      } catch (error) {
        if (loading === ticket) report(String(error));
      }
    }

    search.addEventListener("input", drawCards);
    type.addEventListener("change", drawCards);
    dialog.addEventListener("cancel", event => { if (dialog.querySelector(".details-picker")) event.preventDefault(); });
    dialog.addEventListener("close", () => {
      ticket++; preview?.dispose(); stopSurface(); observer.disconnect(); active = null; dialog.remove();
    }, { once: true });
    const first = recipes.find(asset => asset.id === lastAsset) ?? recipes.find(asset => asset.name === "Oak" && asset.type === "forge.treeRecipe")
      ?? recipes.find(asset => asset.type !== "forge.treeGenRecipe");
    active = dialog;
    doc.body.append(dialog); dialog.showModal();
    recipeExport.disabled = true; meshExport.disabled = true; publishedExport.disabled = true;
    if (first?.type === "forge.treeGenRecipe") type.value = first.type;
    setList(false); drawCards();
    if (first) void choose(first);
  }

  return { open, isOpen: () => active !== null };
}

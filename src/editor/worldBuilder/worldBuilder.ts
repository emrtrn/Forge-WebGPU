// The World Builder window (plan 5d step 8, INV-B13; Forge WebGL
// src/editor/panels/world/randomWorldPanel.ts @ forge-webgl-final): a few
// choices, a bird's-eye preview that follows them, and Create. User decisions
// 2026-11-25:
//
// - Create builds into the open level, never a new one (Forge; also with a geology Terrain Character): the world replaces its terrain,
//   objects and painted foliage; the level's settings and its scene settings
//   actors (sky, lights, fog, post process; `build/sceneSettings.ts`) stay.
//   Unsaved edits are saved first, so an unsaved sky stays too. It asks only
//   when the level holds something the world replaces.
// - Rivers, lakes and an island can be chosen: the beds and the shore are
//   shaped together with the water actors.
// - A project without the `worldbuilder` content pack gets an Add Pack button:
//   the manifest is written and the dev server restarts.
//
// The choices are a per-viewer convenience kept in the page's storage, never
// in the project; the built level keeps its own brief beside it.

import { bool, enumOf, formFields, num, type FieldMap, type SaveClient } from "../../core/index.ts";
import { DEFAULT_ISLAND_FORM, ISLAND_FORMS } from "../../engine/worldbuilder/islandShape.ts";
import { COVERS, LANDFORMS, MOUNTAIN_HEIGHTS, oceanWorldSizeSupported, SETTLEMENT_TYPES, WORLD_SIZES, worldExtent, type SettlementType, type WorldSize } from "../../engine/worldbuilder/randomWorld.ts";
import { availableSettlementLayouts, cityAllowed, type SettlementLayout } from "../../engine/worldbuilder/settlementLayout.ts";
import { maxRandomWater } from "../../engine/worldbuilder/randomWater.ts";
import type { RandomWorldPreview } from "../../engine/worldbuilder/randomWorldPreview.ts";
import type { PreviewStage } from "../../runtime/worldbuilder/randomWorldPreviewWorker.ts";
import {
  asksForWater, DEFAULT_WORLD_BUILDER_CHOICES, MAX_RANDOM_SETTLEMENTS, overviewCameraPose,
  readWorldBuilderChoices, settleRandomWorldChoices, worldBuilderRequest,
  worldTargetProblem, type WorldBuilderChoices, type RandomWorldDone,
} from "../../engine/worldbuilder/randomWorldChoices.ts";
import { COVER_DENSITY_LEVELS, WORLD_BUILD_STEPS, type WorldBuildStep } from "../../engine/worldbuilder/worldBrief.ts";
import { storeEditorCameraPose } from "../../render/editor/cameraPoseStore.ts";
import type { AssetCatalog } from "../assets/assetCatalog.ts";
import { createFormView, type FormView } from "../ui/formView.ts";
import { createForgeWindow } from "../ui/forgeWindow.ts";
import { createWorldBuilderClient, type WorldBuilderClient, type WorldBuilderState } from "./worldBuilderClient.ts";
import { installWorldBuilderStyle } from "./worldBuilderStyle.ts";
import { createWorldPreviewer, drawWorldPreview, PREVIEW_SIZE, SETTLEMENT_LABELS } from "./worldPreview.ts";

const CHOICES_KEY = "forge.worldBuilder.random";
const WINDOW_KEY = "forge.worldBuilder.window";
/** Session storage: the window opens again after the server's restart; the last build's summary, for the level it opens. */
const REOPEN_KEY = "forge.worldBuilder.reopen";
const REPORT_KEY = "forge.worldBuilder.report";
/** Wait this long after the last change before drawing a new preview, ms. */
const PREVIEW_DELAY = 120;
const RESTART_POLL = 500;

/** What the window says while each build step runs. */
const STEP_LABELS: Readonly<Record<WorldBuildStep, string>> = {
  terrain: "Arazi şekilleniyor…",
  paint: "Arazi boyanıyor…",
  settlements: "Yollar, yerleşimler ve yapılar planlanıyor…",
  roads: "Yollar ve yapı setleri araziye işleniyor…",
  ground: "Donatılar ve çitler yerleştiriliyor…",
  placements: "Kayalar ve bitki kuralları yerleştiriliyor…",
  files: "Dosyalar yazılıyor…",
};

const DENSITY_LABELS = { low: "Low", medium: "Medium", high: "High" } as const;
const SIZE_LABELS = { "1km": "1 km", "2km": "2 km", "4km": "4 km", "8km": "8 km", "16km": "16 km" } as const;
/** The labels of the values offered (an enum field takes no others). */
const of = <T extends string>(labels: Readonly<Record<T, string>>, values: readonly T[]): Record<string, string> => Object.fromEntries(values.map((value) => [value, labels[value]]));
const density = (label: string, hint: string) => enumOf(COVER_DENSITY_LEVELS, { default: "medium", labels: DENSITY_LABELS, label, hint });
const water = (size: WorldSize, label: string, hint: string) => num({ default: 0, min: 0, max: maxRandomWater(size), step: 1, label, hint });

/** The form above the settlements, and the one below; an island narrows them. */
function shapeFields(choices: WorldBuilderChoices): FieldMap {
  const sizes = (Object.keys(WORLD_SIZES) as WorldSize[]).filter((size) => choices.landform !== "island" || oceanWorldSizeSupported(size));
  return {
    size: enumOf(sizes, { default: sizes[0]!, labels: of(SIZE_LABELS, sizes), label: "Size", hint: "Dünyanın kenar uzunluğu. Her boyutta arazi örnekleme aralığı 2 m. Island en çok 4 km. 8 ve 16 km'de üretim dakikalar sürer ve sunucuda birkaç GB bellek ister (16 km ≈ 4 GB)." }),
    landform: enumOf(LANDFORMS, {
      default: "hills", labels: { plain: "Plain", hills: "Hills", mountains: "Mountains", valley: "Valley", island: "Island" }, label: "Landform",
      hint: "Arazinin genel şekli. Plain: düze yakın; Hills: tepeler; Mountains: sırtlı dağlar; Valley: haritayı kuzeyden güneye geçen vadi; Island: denizle çevrili ada.",
    }),
    ...(choices.landform === "island" ? { islandForm: enumOf(ISLAND_FORMS, {
      default: DEFAULT_ISLAND_FORM, label: "Ada Biçimi",
      labels: { broadBody: "Geniş Gövde", longRidge: "Uzun Sırt", twoRegions: "İki Bölge", triangular: "Üçgensi Ada", shelteredBay: "Korunaklı Koy" },
      hint: "İlk dört biçimde 1–12 arası tohumlar galerideki örnekleri verir. Korunaklı Koy, alçak bir iç kıyıyı kayalık bir yarımadayla çevreler.",
    }) } : {}),
    mountainHeight: enumOf(MOUNTAIN_HEIGHTS, { default: "medium", labels: DENSITY_LABELS, label: "Mountains", hint: "Dağların ve tepelerin yüksekliği; küçük dünyada kendiliğinden alçalır." }),
    roads: bool({ default: true, label: "Roads", hint: "Yol ağı, patikalar ve yerleşimler. Kapalıyken dünya yalnız doğadır: arazi, su, kaya ve bitki örtüsü." }),
  };
}

function detailFields(choices: WorldBuilderChoices, lakeProfiles: Readonly<Record<string, string>>, riverProfiles: Readonly<Record<string, string>>): FieldMap {
  const island = choices.landform === "island";
  return {
    ...(island ? {} : { rivers: water(choices.size, "Rivers", "Nehir sayısı; 1 km'de en çok 1. İlk nehir haritanın bir kenarından girer, karşı kenarından çıkar; dağda uygun yol yoksa içeride başlar. Sonrakiler ona katılır. Yol nehri köprüyle geçer.") }),
    ...(!island && choices.rivers > 0 ? { riverEcosystem: enumOf(Object.keys(riverProfiles), { default: "cover", labels: riverProfiles, label: "River Ecosystem", hint: "Cover Default seçili örtünün profilini kullanır. Başka bir profil seçebilir ya da None ile nehir ekosistemini kapatabilirsin. Suyun rengi ve berraklığı da profilden gelir; None ile Natural River kullanılır." }) } : {}),
    lakes: water(choices.size, "Lakes", "Göl sayısı; 1 km'de en çok 1. Göller nehirden ayrı durur: önce doğal çanaklara, yoksa düz bir yere konur; yer kalmazsa atlanır."),
    ...(choices.lakes > 0 ? { lakeEcosystem: enumOf(Object.keys(lakeProfiles), { default: "cover", labels: lakeProfiles, label: "Lake Ecosystem", hint: "Cover Default seçili örtünün profilini kullanır. Başka bir profil seçebilir ya da None ile göl ekosistemini kapatabilirsin." }) } : {}),
    cover: enumOf(Object.keys(COVERS) as (keyof typeof COVERS)[], {
      default: "forest", labels: { forest: "Forest", meadow: "Meadow", farmland: "Farmland", steppe: "Steppe", desert: "Desert", alpine: "Alpine" }, label: "Cover",
      hint: "Örtü / iklim: boya katmanları, bitki, tarla ve kar kuralları.",
    }),
    naturalDensity: density("Natural Density", "Orman, dağınık kayalar, yer örtüsü bitkileri ve jeolojik oluşumların yoğunluğu."),
    // Only the farmland cover has fields.
    ...(choices.cover === "farmland" ? { fields: density("Fields", "Köy çevresindeki tarlaların ne kadar uzağa uzandığı.") } : {}),
    seed: num({ default: 1, min: 0, max: 999999, step: 1, label: "Seed", hint: "Aynı seçimler ve aynı tohum aynı dünyayı verir. Roll Dice başka bir dünya seçer." }),
  };
}

export interface WorldBuilderOptions {
  readonly document: Document;
  readonly host: HTMLElement;
  /** The viewport's rectangle: the window opens in it. */
  readonly area: () => DOMRect;
  readonly storage: Storage | null;
  readonly session: Storage | null;
  readonly client: SaveClient;
  readonly assets: AssetCatalog;
  readonly projectName: string;
  /** The open level's folder: the world is built into it. */
  readonly level: string;
  /** The open level holds something the world replaces (anything but its scene settings). */
  readonly replaces: () => boolean;
  readonly dirty: () => boolean;
  readonly save: () => Promise<{ readonly ok: boolean; readonly message: string }>;
  /** Opens a level in this page; `confirmed`: unsaved edits were asked about already. */
  readonly openLevel: (folder: string, name: string, confirmed: boolean) => void;
  readonly status: (message: string, tone?: "info" | "warning" | "error") => void;
  readonly api?: WorldBuilderClient;
}

export interface WorldBuilder {
  open(): void;
}

const baseName = (path: string): string => path.slice(path.lastIndexOf("/") + 1);

export function createWorldBuilder(options: WorldBuilderOptions): WorldBuilder {
  const { document: doc, storage, session } = options;
  const view = doc.defaultView!;
  const api = options.api ?? createWorldBuilderClient();
  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className = "", content?: string, testId?: string): HTMLElementTagNameMap[K] => {
    const node = doc.createElement(tag);
    if (className) node.className = className;
    if (content !== undefined) node.textContent = content;
    if (testId) node.dataset.testid = testId;
    return node;
  };
  const button = (label: string, testId: string, hint: string, run: () => void, className = "detail-inline-button"): HTMLButtonElement => {
    const node = el("button", className, label, testId);
    node.type = "button";
    node.title = hint;
    node.addEventListener("click", run);
    return node;
  };
  const remember = (store: Storage | null, key: string, value: string | null): void => {
    try {
      if (value === null) store?.removeItem(key);
      else store?.setItem(key, value);
    } catch {
      // A convenience; the window works without it.
    }
  };
  const recall = (store: Storage | null, key: string): string | null => {
    try {
      return store?.getItem(key) ?? null;
    } catch {
      return null;
    }
  };
  const newSeed = (): number => Math.floor(Math.random() * 100000);
  const stored = (): WorldBuilderChoices => {
    const fallback = { ...DEFAULT_WORLD_BUILDER_CHOICES, seed: newSeed() };
    try {
      return readWorldBuilderChoices(JSON.parse(recall(storage, CHOICES_KEY) ?? "null"), fallback);
    } catch {
      return fallback;
    }
  };

  // The last build's summary, in the level it opened.
  const report = recall(session, REPORT_KEY);
  if (report !== null) {
    remember(session, REPORT_KEY, null);
    try {
      const done = JSON.parse(report) as RandomWorldDone;
      if (done.level === options.level) {
        const open = [...done.notes, ...done.deferred];
        options.status(`World built in ${done.seconds} s: ${done.buildings} buildings, ${done.bridges} bridges, ${done.actors} actors.${open.length ? ` Not built: ${open.join("; ")}` : ""}${done.review?.length ? ` Not approved: ${done.review.join(", ")}.` : ""}`);
      }
    } catch {
      // Not a summary: nothing to say.
    }
  }

  let build: (() => { open(): void }) | null = () => {
    installWorldBuilderStyle(doc);
    const frame = createForgeWindow({
      document: doc, host: options.host, area: options.area, title: "World Builder", storage, storageKey: WINDOW_KEY, testId: "world-builder",
      size: { width: 780, height: 730 },
      onClose() {
        view.clearTimeout(timer);
        wanted += 1;
        activeKey = null;
        previewer.dispose();
      },
    });
    let choices = stored();
    let state: WorldBuilderState | null = null;
    const target = options.level;
    const problem = worldTargetProblem(target);
    let building = false;
    /** Middle of the last preview's ground heights, for the new level's first view. */
    let groundHeight = 0;
    const covers = new Map<string, Promise<unknown>>();

    const root = el("div", "random-world", undefined, "random-world-panel");
    const pack = el("div", "random-world-pack", undefined, "world-builder-pack");
    const packText = el("span");
    const addPack = button("Add Pack", "world-builder-add-pack", "Eksik içerik paketlerini forge.project.json'a ekler; sunucu yeniden başlar", () => void addPacks());
    pack.append(packText, addPack);
    pack.hidden = true;

    const column = el("div", "random-world-options");
    const shapeHost = el("div");
    const detailHost = el("div");
    const settlements = el("div", "detail-row");
    const settlementLabel = el("span", "", "Settlements");
    settlementLabel.title = `Hamlet (mezra) ${SETTLEMENT_TYPES.hamlet.population} kişi, Village (köy) ${SETTLEMENT_TYPES.village.population} kişi, `
      + `Town (kasaba) ${SETTLEMENT_TYPES.town.population}, City (şehir) ${SETTLEMENT_TYPES.city.population} kişi. Dağda City kullanılamaz. Yer kalmazsa yerleşim çıkarılır.`;
    const settlementBox = el("div", "random-world-settlements");
    const chips = el("div", "random-world-chips");
    const adders = el("div", "random-world-add");
    const addButtons = (Object.keys(SETTLEMENT_TYPES) as SettlementType[]).map(type => ({
      type, add: button(`+ ${SETTLEMENT_LABELS[type]}`, `world-builder-add-${type}`, "Yerleşim ekle", () => change({ settlements: [...choices.settlements, type] })),
    }));
    adders.append(...addButtons.map(({ add }) => add));
    const layoutLabel = el("span", "random-world-settlement-label", "Settlement Layout");
    settlementBox.append(layoutLabel, chips, adders);
    settlements.append(settlementLabel, settlementBox);
    const roll = button("Roll Dice", "world-builder-roll", "Başka bir tohum seç", () => {
      let seed = newSeed();
      while (seed === choices.seed) seed = newSeed();
      change({ seed });
    });
    const waterNote = el("div", "random-world-water", "Su aktörleri, terrain yatakları ve kıyıyla birlikte oluşturulur.", "world-builder-water-note");
    column.append(shapeHost, settlements, detailHost, roll, waterNote);

    const preview = el("div", "random-world-preview");
    const canvas = el("canvas", "", undefined, "random-world-preview");
    canvas.width = PREVIEW_SIZE;
    canvas.height = PREVIEW_SIZE;
    canvas.setAttribute("aria-label", "Preview");
    const summary = el("div", "random-world-summary", "Önizleme hazırlanıyor…", "random-world-summary");
    let visiblePreview: RandomWorldPreview | null = null;
    let geologyDebug = false;
    let bare = false;
    const redraw = () => {
      if (visiblePreview) drawWorldPreview(canvas, visiblePreview, geologyDebug, bare);
    };
    const geologyOverlay = button("Jeoloji alanları", "world-builder-geology-overlay", "Jeoloji adaylarının etki sınırlarını göster", () => {
      geologyDebug = !geologyDebug;
      geologyOverlay.setAttribute("aria-pressed", String(geologyDebug));
      redraw();
    });
    geologyOverlay.hidden = true;
    geologyOverlay.setAttribute("aria-pressed", "false");
    const bareToggle = button("Bare", "world-builder-bare", "Orman harita rengini kapatıp arazi boyasını göster", () => {
      bare = !bare;
      bareToggle.setAttribute("aria-pressed", String(bare));
      redraw();
    });
    bareToggle.setAttribute("aria-pressed", "false");
    const previewActions = el("div", "random-world-add");
    previewActions.append(geologyOverlay, bareToggle);
    const notes = el("ul", "random-world-notes");
    const previewError = el("div", "random-world-error");
    previewError.setAttribute("role", "alert");
    preview.append(canvas, summary, previewActions, el("div", "random-world-hint", "Kuzey yukarıda. Yollar düz çizgiyle gösterilir; gerçek güzergâh kurulumda çizilir. Koyu yeşil ormandır, ton koyulaştıkça orman sıklaşır. Sokak, yapı ve tek tek ağaçlar önizlemede yok."), notes, previewError);

    const create = el("div", "random-world-create");
    const actions = el("div", "random-world-actions");
    const path = el("span", "random-world-path", undefined, "random-world-level");
    const createButton = button("Create", "random-world-create", "Dünyayı açık level'a kur", () => void createWorld(), "forge-btn-primary");
    actions.append(path, createButton);
    const targetNote = el("div", "random-world-hint", undefined, "random-world-target");
    const progress = el("div", "random-world-progress", undefined, "random-world-progress");
    const bar = el("progress");
    bar.max = 1;
    const progressLabel = el("span");
    progress.append(bar, progressLabel);
    progress.hidden = true;
    const createError = el("div", "random-world-error", undefined, "random-world-error");
    createError.setAttribute("role", "alert");
    create.append(actions, targetNote, progress, createError);
    root.append(pack, column, preview, create);
    frame.body.append(root);

    const ready = (): boolean => state !== null && !state.readOnly && state.missing.length === 0 && !state.restarting;

    const showError = (message: string | null): void => {
      createError.hidden = message === null;
      createError.textContent = message ?? "";
    };
    showError(null);

    /** The target line, the pack line and the buttons. */
    const syncTarget = (): void => {
      path.textContent = target;
      targetNote.textContent = problem ?? "Dünya açık level'a kurulur: arazi, nesneler ve boyanmış foliage'ın yerini alır; gökyüzü, ışık, ortam ve level ayarları korunur.";
      createButton.disabled = building || problem !== null || !ready();
      pack.hidden = state === null || ready();
      if (state && !ready()) {
        packText.textContent = state.readOnly
          ? "Bu proje salt okunur; dünya kurulamaz. Kendi projenizi npm run create-project ile oluşturun."
          : state.restarting ? "Dev server yeniden başlıyor…"
          : `World Builder'ın içerik paketi bu projede seçili değil: ${state.missing.join(", ")}.`;
        addPack.hidden = state.readOnly || state.restarting;
      }
    };

    const coverData = (file: string): Promise<unknown> => {
      let pending = covers.get(file);
      if (!pending) {
        pending = options.client.read(file).then((found) => {
          if (!found) throw new Error(`${file} bulunamadı.`);
          return (JSON.parse(found.text) as { data: unknown }).data;
        });
        pending.catch(() => covers.delete(file));
        covers.set(file, pending);
      }
      return pending;
    };
    // Cover and profile documents are fixed for the lifetime of this panel.
    const pictures = new Map<string, RandomWorldPreview>();
    let activeKey: string | null = null;
    const previewFailed = (message: string): void => {
      activeKey = null;
      summary.textContent = root.dataset.previewState === "draft" ? "Taslak görünüm" : "";
      previewError.hidden = false;
      previewError.textContent = `Önizleme çizilemedi: ${message}`;
      root.dataset.previewState = "error";
    };
    const showPreview = (picture: RandomWorldPreview, stage: PreviewStage): void => {
      previewError.hidden = true;
      visiblePreview = picture;
      geologyOverlay.hidden = !picture.geology;
      redraw();
      const km = Math.round(picture.extent / 1000);
      const [low, high] = picture.heightRange;
      groundHeight = (low + high) / 2;
      const detail = stage === "draft" ? "Taslak · Ayrıntılar hazırlanıyor…" : `yükseklik ${Math.round(low)}–${Math.round(high)} m`;
      summary.textContent = `${km} × ${km} km · ${picture.settlements.length} yerleşim · ${picture.rivers.length} nehir · ${picture.lakes.length} göl · ${detail}`;
      notes.hidden = picture.notes.length === 0;
      notes.replaceChildren(...picture.notes.map((note) => el("li", "", note)));
      root.dataset.previewState = stage;
    };
    const previewer = createWorldPreviewer((picture, stage) => {
      if (stage === "ready" && activeKey !== null) {
        pictures.set(activeKey, picture);
        if (pictures.size > 3) pictures.delete(pictures.keys().next().value!);
      }
      showPreview(picture, stage);
    }, previewFailed);
    let timer = 0;
    let wanted = 0;
    const schedulePreview = (delay: number): void => {
      const asked = choices;
      const world = worldBuilderRequest(asked);
      // Ecosystem profiles select plants during Create. The map uses the
      // same water geometry and paint, including while a request is running.
      const key = JSON.stringify({ ...world, lakeEcosystem: undefined, riverEcosystem: undefined });
      const available = frame.isOpen && state !== null && state.missing.length === 0 && !state.restarting;
      if (available && key === activeKey) return;
      view.clearTimeout(timer);
      // A ready picture always describes the current choices, never the last request.
      previewer.cancel();
      const ticket = (wanted += 1);
      activeKey = available ? key : null;
      const cached = pictures.get(key);
      if (available && cached) {
        pictures.delete(key);
        pictures.set(key, cached);
        showPreview(cached, "ready");
        return;
      }
      root.dataset.previewState = "pending";
      if (!available) return;
      previewError.hidden = true;
      summary.textContent = "Önizleme hazırlanıyor…";
      notes.hidden = true;
      timer = view.setTimeout(() => {
        Promise.all([coverData(COVERS[asked.cover]), world.geology ? coverData(world.geology.profile) : undefined]).then(([cover, profile]) => {
          if (ticket !== wanted) return;
          previewer.request({ id: "preview", name: "Preview", ...world }, cover, profile);
        }).catch((error: unknown) => {
          if (ticket === wanted) previewFailed(error instanceof Error ? error.message : String(error));
        });
      }, delay);
    };

    const forms = new Map<HTMLElement, { key: string; form: FormView }>();
    const showForm = (host: HTMLElement, fields: FieldMap, value: Record<string, unknown>, onChange: (next: Record<string, unknown>) => void): void => {
      const key = JSON.stringify(formFields(fields));
      const shown = forms.get(host);
      if (shown?.key === key) {
        shown.form.update(value);
        return;
      }
      const form = createFormView({ document: doc, fields: formFields(fields), value, testIdPrefix: "world-builder", warn: (message) => options.status(message, "warning"), onChange: (changed) => onChange(changed.next) });
      host.replaceChildren(form.element);
      forms.set(host, { key, form });
    };
    const only = (fields: FieldMap): Record<string, unknown> => Object.fromEntries(Object.keys(fields).map((key) => [key, choices[key as keyof WorldBuilderChoices]]));
    const syncForms = (): void => {
      const apply = (next: Record<string, unknown>): void => change(next as Partial<WorldBuilderChoices>);
      const shape = shapeFields(choices);
      showForm(shapeHost, shape, only(shape), apply);
      const profiles = (type: string): Record<string, string> => ({ cover: "Cover Default", none: "None", ...Object.fromEntries(options.assets.ofType(type).map(({ guid, name }) => [
        guid, name === "MarshWetland" ? "Marsh & Wetland" : name.replace(/([a-z])([A-Z])/g, "$1 $2"),
      ])) });
      const lakeProfiles = profiles("forge.lakeEcosystemProfile"), riverProfiles = profiles("forge.riverEcosystemProfile");
      if (choices.lakes > 0 && !Object.hasOwn(lakeProfiles, choices.lakeEcosystem)) choices = { ...choices, lakeEcosystem: "cover" };
      if (choices.rivers > 0 && !Object.hasOwn(riverProfiles, choices.riverEcosystem)) choices = { ...choices, riverEcosystem: "cover" };
      const detail = detailFields(choices, lakeProfiles, riverProfiles);
      showForm(detailHost, detail, only(detail), apply);
      const layouts = choices.settlements.map((_, index) => choices.settlementLayouts?.[index] ?? "auto");
      const layoutLabels = { auto: "Auto", organic: "Organic", linear: "Linear", contourFollow: "Contour Following", grid: "Grid", radial: "Radial", hybrid: "Hybrid" };
      const available = availableSettlementLayouts(choices.landform);
      chips.replaceChildren(...choices.settlements.map((type, index) => {
        const chip = el("span", "random-world-chip", SETTLEMENT_LABELS[type], "random-world-settlement");
        const field = doc.createElement("select");
        field.setAttribute("aria-label", `Settlement Layout · ${SETTLEMENT_LABELS[type]} ${index + 1}`);
        field.dataset.testid = "world-builder-settlement-layout";
        for (const layout of available) {
          const option = doc.createElement("option");
          option.value = layout;
          option.textContent = layoutLabels[layout];
          field.append(option);
        }
        const current = layouts[index]!;
        field.value = available.some(layout => layout === current) ? current : "auto";
        field.addEventListener("change", () => {
          change({ settlementLayouts: layouts.map((layout, at) => at === index ? field.value as SettlementLayout : layout) });
        });
        const remove = button("×", "random-world-remove", "Yerleşimi çıkar", () => change({
          settlements: choices.settlements.filter((_, at) => at !== index),
          settlementLayouts: layouts.filter((_, at) => at !== index),
        }));
        remove.setAttribute("aria-label", `Remove ${SETTLEMENT_LABELS[type]}`);
        chip.append(field, remove);
        return chip;
      }));
      settlements.hidden = !choices.roads;
      layoutLabel.hidden = choices.settlements.length === 0;
      for (const { type, add } of addButtons) add.disabled = choices.settlements.length >= MAX_RANDOM_SETTLEMENTS
        || (type === "city" && !cityAllowed(choices.landform));
      waterNote.hidden = !asksForWater(choices);
    };
    const change = (patch: Partial<WorldBuilderChoices>): void => {
      choices = settleRandomWorldChoices({ ...choices, ...patch });
      if (patch.landform && choices.settlementLayouts) {
        const available = availableSettlementLayouts(choices.landform);
        choices = { ...choices, settlementLayouts: choices.settlementLayouts.map(layout =>
          available.some(option => option === layout) ? layout : "auto") };
      }
      remember(storage, CHOICES_KEY, JSON.stringify(choices));
      syncForms();
      syncTarget();
      schedulePreview(PREVIEW_DELAY);
    };

    const refreshState = async (): Promise<void> => {
      try {
        state = await api.state();
      } catch (error) {
        showError(error instanceof Error ? error.message : String(error));
        return;
      }
      syncTarget();
      schedulePreview(0);
    };

    const addPacks = async (): Promise<void> => {
      if (options.dirty()) {
        options.status("Sunucu yeniden başlarken editör kendini yeniler; önce kaydedin.", "warning");
        return;
      }
      addPack.disabled = true;
      try {
        await api.addPacks();
        remember(session, REOPEN_KEY, "1");
        state = { ...state!, missing: [], restarting: true };
        syncTarget();
        // Vite's client reloads the page when the server is back; this does it where it does not.
        for (;;) {
          await new Promise((done) => view.setTimeout(done, RESTART_POLL));
          const now = await api.state().catch(() => null);
          if (now && now.missing.length === 0 && !now.restarting) break;
        }
        view.location.reload();
      } catch (error) {
        addPack.disabled = false;
        showError(error instanceof Error ? error.message : String(error));
      }
    };

    const setProgress = (fraction: number, label: string): void => {
      progress.hidden = false;
      bar.value = fraction;
      progressLabel.textContent = label;
    };
    const createWorld = async (): Promise<void> => {
      if (building || !ready() || problem !== null) return;
      if (options.replaces() && !view.confirm(`Yeni dünya "${target}" level'ındaki tüm araziyi (sculpt, boya ve spline dahil), nesneleri ve boyanmış foliage'ı silip yerine kurulacak. Gökyüzü, ışık, ortam ve level ayarları korunur.\nDevam edilsin mi?`)) {
        root.dataset.createState = "cancelled";
        return;
      }
      const world = worldBuilderRequest(choices);
      building = true;
      root.dataset.createState = "building";
      showError(null);
      setProgress(0, "Kurucu başlatılıyor…");
      syncTarget();
      try {
        // The build reads the level on disk: unsaved scene settings must be there.
        if (options.dirty()) {
          const saved = await options.save();
          if (!saved.ok) throw new Error(saved.message);
        }
        const done = await api.build({ out: target, force: true, world }, (step) => setProgress((WORLD_BUILD_STEPS.indexOf(step) + 1) / (WORLD_BUILD_STEPS.length + 1), STEP_LABELS[step]));
        setProgress(1, `Bitti (${done.seconds} s): ${done.buildings} yapı, ${done.bridges} köprü, ${done.actors} aktör. Level açılıyor…`);
        root.dataset.createState = "done";
        // A new world opens looking over all of it, not at the ground at the origin.
        storeEditorCameraPose(storage, `${options.projectName}/${done.level}`, overviewCameraPose(worldExtent(world.size), groundHeight));
        remember(session, REPORT_KEY, JSON.stringify(done));
        options.openLevel(done.level, baseName(done.level), true);
      } catch (error) {
        root.dataset.createState = "error";
        progress.hidden = true;
        showError(`Dünya kurulamadı: ${error instanceof Error ? error.message : String(error)}`);
      } finally {
        building = false;
        syncTarget();
      }
    };

    syncForms();
    syncTarget();
    return {
      open() {
        frame.open();
        void refreshState();
      },
    };
  };

  let panel: { open(): void } | null = null;
  const open = (): void => {
    if (!panel && build) {
      panel = build();
      build = null;
    }
    panel?.open();
  };
  if (recall(session, REOPEN_KEY) !== null) {
    remember(session, REOPEN_KEY, null);
    open();
  }
  return { open };
}

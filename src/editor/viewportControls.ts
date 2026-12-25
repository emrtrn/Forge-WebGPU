// The viewport's view controls behind the shell's menus (plan phase 4 step 3;
// INV-A03, INV-A09): Camera and View Mode are the viewport's; Quality and the
// Show flags are kept here.
//
// - Quality (Forge's Quality menu, Unreal's Scalability): one choice for the
//   viewport and Play, written to the player's graphics preferences (the
//   game page's `forge.userSettings`, same origin): a profile is a manual
//   choice; Auto gives the choice back to Play's calibration, and the
//   viewport then draws at Ultra (Forge's applyEditorQuality).
// - Show: Grid (the drawing layer's), the Collision, AI Navigation and Lake
//   Ecosystem overlays, and under Stats FPS and one flag per section of the `?debug`
//   panel (inside the viewport). Every Show choice is saved in the page's
//   storage as it is made and comes back with the next editor page: a choice of
//   the person editing, never part of the level.

import { isStatsViewVisible, STATS_SECTION_LABELS, STATS_SECTIONS, type StatsSection, type StatsView } from "../engine/perf/statsView.ts";
import { QUALITY_LEVELS, resolveQualitySettings, type ProfileQualityLevel } from "../engine/perf/qualityProfiles.ts";
import { UserSettingsStore } from "../engine/persistence/userSettingsStore.ts";
import { CAMERA_VIEWS, type CameraView } from "../render/editor/editorCamera.ts";
import type { EditorHelperFlag } from "../render/editor/editorBinding.ts";
import { VIEW_MODES, type EditorViewport, type ViewMode } from "../render/editor/editorViewport.ts";
import type { DebugPanel } from "../render/viewer/debug/debugPanel.ts";
import { createLocalStorageAdapter } from "../runtime/persistence/localStorageAdapter.ts";
import type { MenuChoice, ViewportMenus } from "./shell/shell.ts";

const VIEW_LABELS: Readonly<Record<CameraView, string>> = { perspective: "Perspective", top: "Top", left: "Left", front: "Front" };
const MODE_LABELS: Readonly<Record<ViewMode, string>> = { lit: "Lit", wireframe: "Wireframe" };
// Cinematic is a manual preset, outside the ladder used by Play's calibration.
type QualityChoice = "auto" | ProfileQualityLevel;
const QUALITY_CHOICES: readonly QualityChoice[] = ["auto", "cinematic", ...QUALITY_LEVELS];
const QUALITY_LABELS: Record<QualityChoice, string> = { auto: "Auto", cinematic: "Cinematic", ultra: "Ultra", high: "High", medium: "Medium", low: "Low" };
/** The profile the viewport draws with under Auto (Forge). */
const AUTO_LEVEL = "ultra";
/** The Show choices made so far, by flag id; a flag never switched keeps its default. */
const SHOW_STORAGE_KEY = "forge.editor.showFlags";
const SECTION_FLAG_PREFIX = "stats-";
const FLAGS: readonly MenuChoice[] = [
  ["grid", "Grid"],
  ["collision", "Collision"],
  ["navigation", "AI Navigation"],
  ["lakeEcosystem", "Lake Ecosystem"],
  ["riverHabitat", "River Habitat"],
  ["fps", "FPS", "Stats"],
  ...STATS_SECTIONS.map((section) => [`${SECTION_FLAG_PREFIX}${section}`, STATS_SECTION_LABELS[section], "Stats"] as const),
];

const HELPER_FLAGS: readonly EditorHelperFlag[] = ["collision", "navigation", "lakeEcosystem", "riverHabitat"];
const isHelperFlag = (id: string): id is EditorHelperFlag => (HELPER_FLAGS as readonly string[]).includes(id);

function sectionOfFlag(id: string): StatsSection | undefined {
  return STATS_SECTIONS.find((section) => id === `${SECTION_FLAG_PREFIX}${section}`);
}

/** The saved choices; empty when there are none or they cannot be read. */
function readShowChoices(storage: Storage | null): Record<string, boolean> {
  try {
    const stored: unknown = JSON.parse(storage?.getItem(SHOW_STORAGE_KEY) ?? "{}");
    if (typeof stored !== "object" || stored === null) return {};
    return Object.fromEntries(Object.entries(stored).filter((entry): entry is [string, boolean] => typeof entry[1] === "boolean"));
  } catch {
    return {};
  }
}

export interface ViewportControlsOptions {
  readonly document: Document;
  readonly viewport: EditorViewport;
  /** The page's storage; null keeps the quality choice for this page only. */
  readonly storage: Storage | null;
  readonly status: (message: string, tone?: "info" | "warning" | "error") => void;
  /** Where the Stats panel sits. */
  readonly statsContainer: HTMLElement;
}

export function createViewportControls(options: ViewportControlsOptions): ViewportMenus {
  const { viewport } = options;
  let store: UserSettingsStore | null = null;
  try {
    store = options.storage ? new UserSettingsStore({ storage: createLocalStorageAdapter(options.storage) }) : null;
  } catch {
    store = null;
  }
  let choice: QualityChoice = (() => {
    const graphics = store?.read().graphics;
    return graphics?.manuallySelected && graphics.selectedQualityLevel !== "custom" ? graphics.selectedQualityLevel : "auto";
  })();
  const applyQuality = (): void => {
    const level = choice === "auto" ? AUTO_LEVEL : choice;
    viewport.setQuality({ settings: resolveQualitySettings(level), level, adaptive: false, reductionDepth: 0 });
  };
  applyQuality();

  let stats: DebugPanel | null = null;
  let statsView: StatsView = { fps: false, sections: new Set() };
  let statsLoading = false;
  /** Opens, rebuilds or closes the panel to match `statsView`. */
  const syncStats = (): void => {
    if (!isStatsViewVisible(statsView)) {
      stats?.dispose();
      stats = null;
      return;
    }
    if (stats) {
      stats.refresh();
      return;
    }
    if (statsLoading) return;
    statsLoading = true;
    void import("../render/viewer/debug/debugPanel.ts").then(({ attachDebugPanel }) => {
      statsLoading = false;
      // Turned off again while the panel was loading.
      if (!isStatsViewVisible(statsView) || stats) return;
      stats = attachDebugPanel(options.document, { host: () => viewport.host, view: () => statsView });
      options.statsContainer.append(stats.root);
    });
  };
  const setStatsView = (next: StatsView): void => {
    statsView = next;
    syncStats();
  };

  const showFlag = (id: string): boolean => {
    if (id === "grid") return viewport.gridVisible;
    if (id === "fps") return statsView.fps;
    const section = sectionOfFlag(id);
    if (section) return statsView.sections.has(section);
    return isHelperFlag(id) && viewport.helperVisible(id);
  };
  const applyShowFlag = (id: string, on: boolean): void => {
    const section = sectionOfFlag(id);
    if (id === "grid") viewport.setGridVisible(on);
    else if (id === "fps") setStatsView({ ...statsView, fps: on });
    else if (section) {
      const sections = new Set(statsView.sections);
      if (on) sections.add(section);
      else sections.delete(section);
      setStatsView({ ...statsView, sections });
    } else if (isHelperFlag(id)) viewport.setHelperVisible(id, on);
  };
  const showChoices = readShowChoices(options.storage);
  for (const [id] of FLAGS) {
    const saved = showChoices[id];
    if (saved !== undefined) applyShowFlag(id, saved);
  }

  return {
    views: CAMERA_VIEWS.map((view) => [view, VIEW_LABELS[view]] as const),
    view: () => viewport.view,
    setView: (view) => viewport.setView(view as CameraView),
    onViewChange: (listener) => viewport.onViewChange(listener),
    focusSelection: () => {
      if (!viewport.focusSelection()) options.status("No selected object to focus.", "warning");
    },
    viewModes: VIEW_MODES.map((mode) => [mode, MODE_LABELS[mode]] as const),
    viewMode: () => viewport.viewMode,
    setViewMode: (mode) => viewport.setViewMode(mode as ViewMode),
    onViewModeChange: (listener) => viewport.onViewModeChange(listener),
    qualities: QUALITY_CHOICES.map((level) => [level, QUALITY_LABELS[level]] as const),
    quality: () => choice,
    setQuality(next) {
      const selected = QUALITY_CHOICES.find((level) => level === next);
      if (!selected) return;
      choice = selected;
      if (store) {
        const graphics = store.read().graphics;
        if (choice !== "auto") {
          store.setGraphics({ ...graphics, selectedQualityLevel: choice, manuallySelected: true });
        } else if (graphics.selectedQualityLevel === "cinematic") {
          // A previously calibrated Play would otherwise keep Cinematic under Auto.
          store.setGraphics({ ...graphics, selectedQualityLevel: AUTO_LEVEL, manuallySelected: false, startupCalibrated: false });
        } else {
          store.setGraphics({ ...graphics, manuallySelected: false });
        }
      }
      applyQuality();
      options.status(`Graphics quality: ${next === "auto" ? "Auto (Play calibrates)" : next}.`);
    },
    flags: FLAGS,
    flag: showFlag,
    setFlag(id, on) {
      applyShowFlag(id, on);
      showChoices[id] = on;
      try {
        options.storage?.setItem(SHOW_STORAGE_KEY, JSON.stringify(showChoices));
      } catch {
        // A full or blocked store keeps the choice for this page only.
      }
    },
  };
}

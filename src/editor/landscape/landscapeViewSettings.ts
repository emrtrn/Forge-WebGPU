import { GEOLOGY_VIEWS } from "../../engine/terrain/geologyOverlay.ts";
import { createTerrainEditing, LANDSCAPE_VIEW_MODES } from "../../engine/terrain/terrainEditing.ts";

/** Only the editor preview choices survive reload. Brush settings and selections stay transient. */
export function createLandscapeEditing(storage: Pick<Storage, "getItem" | "setItem"> | null, levelKey: string) {
  const key = `forge.editor.landscape.view:${levelKey}`;
  const editing = createTerrainEditing();
  if (!storage) return editing;
  try {
    const saved = JSON.parse(storage.getItem(key) ?? "null");
    const viewMode = LANDSCAPE_VIEW_MODES.find((mode) => mode === saved?.viewMode);
    const geologyView = GEOLOGY_VIEWS.find((mode) => mode === saved?.geologyView);
    if (viewMode) editing.update({ viewMode });
    if (geologyView) editing.update({ geologyView });
  } catch { /* Storage may be disabled or contain stale data. */ }
  let previous = editing.settings;
  editing.onChange(() => {
    const { viewMode, geologyView } = editing.settings;
    if (viewMode === previous.viewMode && geologyView === previous.geologyView) return;
    previous = editing.settings;
    try { storage.setItem(key, JSON.stringify({ viewMode, geologyView })); } catch { /* Session only. */ }
  });
  return editing;
}

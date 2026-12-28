import {
  EDITOR_AUTO_PROFILE, isQualityLevel, resolveQualitySettings, type ProfileQualityLevel,
} from "../../engine/perf/qualityProfiles.ts";
import type { RuntimeQualityOptions } from "./runtimeQuality.ts";

/** Editor preview is deterministic. A menu override belongs to this tab only. */
export function createPlayQuality({ store, apply }: Pick<RuntimeQualityOptions, "store" | "apply">, preset: string | null) {
  const storedProfile = (): ProfileQualityLevel | null => {
    const g = store?.read().graphics;
    return g?.manuallySelected && g.selectedQualityLevel !== "custom" ? g.selectedQualityLevel : null;
  };
  let stored = storedProfile();
  let editor = isQualityLevel(preset) && preset !== "custom" ? preset : stored ?? EDITOR_AUTO_PROFILE;
  let level = editor;
  const push = () => apply({ level, settings: resolveQualitySettings(level), adaptive: false, reductionDepth: 0 });
  const select = (next: ProfileQualityLevel) => {
    if (level === next) return;
    level = next;
    push();
  };
  return {
    start: push,
    get editor() { return editor; },
    get level() { return level; },
    select,
    storageChanged() {
      const next = storedProfile();
      if (next === stored) return false;
      stored = next;
      editor = next ?? EDITOR_AUTO_PROFILE;
      select(editor);
      return true;
    },
  };
}

export type PlayQuality = ReturnType<typeof createPlayQuality>;

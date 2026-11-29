// What the stats panel shows: the FPS line on its own, and the readout's
// sections, each switched separately (the editor's Show menu). The `?debug`
// page shows all of it. A section that is off is not computed.

export const STATS_SECTIONS = ["performance", "rendering", "scene", "memory", "world"] as const;

export type StatsSection = (typeof STATS_SECTIONS)[number];

export const STATS_SECTION_LABELS: Readonly<Record<StatsSection, string>> = {
  performance: "Performance",
  rendering: "Rendering",
  scene: "Scene & Shadows",
  memory: "Memory",
  world: "World",
};

export interface StatsView {
  readonly fps: boolean;
  readonly sections: ReadonlySet<StatsSection>;
}

export const FULL_STATS_VIEW: StatsView = { fps: true, sections: new Set(STATS_SECTIONS) };

export function isStatsViewVisible(view: StatsView): boolean {
  return view.fps || view.sections.size > 0;
}

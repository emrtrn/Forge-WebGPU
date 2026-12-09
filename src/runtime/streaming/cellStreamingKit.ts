// Shared harness of the running-game cell streaming tests: a counter component, 100 m cells and a scripted frame loop.
import { defineComponent, defineFeature, num, type ActorDoc, type FeatureDef, type LevelId, type PlainActor } from "../../core/index.ts";
import { actorId, levelId } from "../../core/level/testKit.ts";
import type { BootOptions, BootRender, RunningGame } from "../boot.ts";
import type { CellSource } from "./cellStreaming.ts";

// A component with play state and a persisted transform: what the ledger keeps.
export const Counter = defineComponent("test.counter", 1, {}, { state: { hits: num({ min: 0, max: 100, default: 0 }) }, persistTransform: true });
export const components: FeatureDef = defineFeature({ id: "test.components", components: [Counter] });
const LEVEL: LevelId = levelId("9");

export const actor = (seed: string, x: number, z: number, parent: string | null = null): PlainActor => ({
  id: actorId(seed), name: seed, parent: parent === null ? null : actorId(parent), spatiallyLoaded: true,
  transform: { p: [x, 0, z], r: [0, 0, 0, 1], s: [1, 1, 1] }, class: null, components: { c: { type: "test.counter@1" } },
});

/** Cells of 100 m: 0_0 near the origin (a root and its child), 9_0 900 m east. */
export const CELLS: Record<string, ActorDoc[]> = {
  "0_0": [actor("a", 10, 10), actor("b", 1, 0, "a")],
  "9_0": [actor("c", 950, 10)],
};

export function harness(cells = CELLS) {
  let camera: [number, number] = [0, 0];
  let holds = 0;
  const frames: ((time: number) => void)[] = [];
  const source: CellSource = {
    cells: Object.keys(cells),
    read: async (key) => ({ payload: { actors: structuredClone(cells[key]!), bytes: 100 }, issues: [] }),
  };
  const render: BootRender = {
    init: async () => {},
    feature: () => defineFeature({ id: "test.render" }),
    frame: () => {},
    onLost: () => {},
    dispose: () => {},
    streamingSources: () => [{ position: camera }],
    busy: () => {
      holds += 1;
      return () => { holds -= 1; };
    },
  };
  const options: BootOptions = {
    features: [components],
    render,
    strict: true,
    loadLevel: async () => ({
      level: { schema: "forge.level/1", id: LEVEL, settings: { cellSize: 100, loadRange: 150 }, actors: [] },
      cells: source,
    }),
    screen: { info: () => {}, error: (view) => { throw new Error(view.message); }, clear: () => {} },
    scheduler: { request: (frame) => frames.push(frame), cancel: () => {} },
  };
  let time = 0;
  /** Frames until fetches have settled (they resolve between frames). */
  const run = async (count = 4, deltaMs = 16): Promise<void> => {
    for (let i = 0; i < count; i += 1) {
      const frame = frames.shift();
      if (!frame) throw new Error("no frame pending");
      time += deltaMs;
      frame(time);
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
  };
  return { options, run, move: (x: number, z: number) => { camera = [x, z]; }, holds: () => holds };
}

export const ids = (game: RunningGame): string[] => game.world.context.componentsOf("test.counter").map((entry) => entry.actor.name).sort();


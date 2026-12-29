/**
 * Rocks round a river's source: where one rises inside the map its water comes out from under boulders. A row of them
 * fills the head of the bed, a few stand on the bank behind, and two arms of ever smaller ones follow the banks down.
 */
import type { WaterCourse } from "../briefTerrain.ts";
import { stablePick } from "../generatedModels.ts";
import type { WorldPoint } from "../normalize.ts";
import { rockReach, rockRim, walkCourse, waterEdge, type RiverFallRock, type SampleHeight } from "./riverFallRocks.ts";
import { PILOT_TUNING } from "./temporarySteps.ts";

/** Boulder top above its origin at scale 1, metres (`ROCK_TOPS`): the lower of the usual ones. */
const ROCK_TOP = 0.9;
/** The head boulders stand this far out of the water, metres. */
const HEAD_RISE = 0.7;
/** Rocks along each bank: metres down from the source, and size. */
const ARMS = [[2.5, 1.5], [6, 1.15], [9, 0.8], [12.5, 0.6]] as const;

type Spot = { part: string; at: WorldPoint; scale: number; /** Highest ground its middle may stand on. */ sunk: number };

/** For the `courses` that rise inside the map (`risesInside`). */
export function planRiverSpringRocks(
  courses: readonly WaterCourse[],
  { seed, sampleHeight, skip }: {
    seed: number; sampleHeight: SampleHeight; skip: (rock: Pick<RiverFallRock, "at" | "scale">) => boolean;
  },
): RiverFallRock[] {
  const rocks: RiverFallRock[] = [];
  for (const course of courses) {
    const head = walkCourse(course, 0, 1, 0);
    if (!head) continue;
    const roll = (channel: string): number => stablePick(`rock-${course.id}-spring-${channel}/${seed}`);
    const at = (row: typeof head, u: number, v: number): WorldPoint => [row.x + row.flowX * u - row.flowZ * v, row.z + row.flowZ * u + row.flowX * v];
    const bed = sampleHeight(head.x, head.z) ?? head.surface - 1;
    // Deep enough in the bed to look rooted, high enough to stand out of the water.
    const big = Math.min(3, Math.max(1.8, (head.surface + HEAD_RISE - bed) / (ROCK_TOP - 0.2)));
    const spots: Spot[] = [];
    const across = 1.3 * course.width, count = Math.max(3, Math.ceil(across / (1.3 * rockReach(big))));
    for (let i = 0; i < count; i += 1) {
      const scale = big * (0.9 + 0.2 * roll(`head-${i}/scale`));
      const share = (i + 0.5) / count - 0.5, v = across * share + 0.6 * (roll(`head-${i}/out`) - 0.5);
      // The outer ones stand further down, round the head of the water.
      spots.push({ part: `head-${i + 1}`, at: at(head, 10 * share * share + 0.8 * (roll(`head-${i}/along`) - 0.7), v), scale, sunk: 0.25 });
    }
    for (const [i, share] of [-0.32, 0.36].entries()) {
      const scale = big * (0.75 + 0.35 * roll(`back-${i}/scale`));
      spots.push({ part: `back-${i + 1}`, at: at(head, -1.3 * rockReach(big) - 1.5 * roll(`back-${i}/along`), share * across), scale, sunk: 0.35 });
    }
    for (const side of [-1, 1]) for (const [i, [down, size]] of ARMS.entries()) {
      const name = `${side < 0 ? "left" : "right"}-${i + 1}`;
      const row = walkCourse(course, 0, 1, down + 1.2 * (roll(`${name}/along`) - 0.5));
      if (!row) continue;
      const scale = size * (0.85 + 0.3 * roll(`${name}/scale`));
      spots.push({ part: name, scale, sunk: 0.35,
        at: at(row, 0, side * (waterEdge(row, side, course.width, sampleHeight) + rockReach(scale) * (0.35 + 0.5 * roll(`${name}/out`)))) });
    }
    for (const { part, at: spot, scale: size, sunk } of spots) {
      const scale = Number(size.toFixed(2)), h = sampleHeight(...spot);
      if (h === null || skip({ at: spot, scale })) continue;
      const lowest = Math.min(h, ...rockRim(spot, 0.9 * scale).map((point) => sampleHeight(...point) ?? h));
      const id = `rock-${course.id}-spring-${part}`;
      rocks.push({ id, name: id, at: spot, scale, y: Math.min(h - sunk * scale, Math.max(h - 0.8 * scale, lowest - 0.1 * scale)),
        rotationYDeg: Math.round(360 * roll(`${part}/yaw`)), collision: scale >= PILOT_TUNING.rockCollisionScale,
        variant: scale < 1 ? "river" : "high", pick: roll(`${part}/model`) });
    }
  }
  return rocks;
}

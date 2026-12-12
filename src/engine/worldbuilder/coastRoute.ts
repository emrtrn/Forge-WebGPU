import { createCoastSampler } from "../terrain/coastSampler.ts";
import type { WorldBuild } from "./build/worldBuild.ts";

/** World XYZ waypoints for the CPU and browser walks on a complete cliff–platform–cove run. */
export function coastRoute(build: WorldBuild): [number, number, number][] {
  const coast = build.def.geology?.coast;
  if (!coast) return [];
  const sampler = createCoastSampler(coast.shoreSeed, coast, build.def.geology?.offset);
  const { segments, blend, cliff } = coast;
  for (const [i, shelf] of segments.entries()) {
    if (shelf.kind !== "platform") continue;
    const left = segments[i - 1], right = segments[i + 1];
    const direction = left?.kind === "cliff" ? 1 : -1;
    const wall = direction === 1 ? left : right, bay = direction === 1 ? right : left;
    if (wall?.kind !== "cliff" || bay?.kind !== "cove") continue;
    const join = direction === 1 ? shelf.from : shelf.to;
    const approach = blend / 2 + 24;
    const distance = approach + Math.abs((bay.from + bay.to) / 2 - join);
    const steps = Math.ceil(distance / 0.2);
    const route: [number, number, number][] = [];
    for (let j = 0; j <= steps; j++) {
      const travel = distance * j / steps;
      const s = join + direction * (travel - approach);
      const d = 15 + (cliff.faceWidth + cliff.crestWidth - 15) * Math.max(0, 1 - travel / 24);
      const [x, z] = sampler.shore(s, d);
      const y = build.sampleHeight(x, z);
      if (y === null) break;
      route.push([x, y, z]);
    }
    if (route.length === steps + 1) return route;
  }
  return [];
}

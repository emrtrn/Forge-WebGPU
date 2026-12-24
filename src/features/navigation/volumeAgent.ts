import type { SubsystemContext } from "../../core/index.ts";
import type { NavAgent } from "../../engine/navigation/navigationTypes.ts";
import { NavigationVolume } from "./schema.ts";

/** Who the level's navigation mesh is for: the first Navigation Volume says it. */
export function volumeAgent(world: Pick<SubsystemContext, "componentsOf">): NavAgent {
  const volume = world.componentsOf(NavigationVolume.name)[0]?.component;
  return { radius: (volume?.agentRadius as number | undefined) ?? 0.5, height: (volume?.agentHeight as number | undefined) ?? 1.8 };
}

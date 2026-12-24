import type { SubsystemContext } from "../../core/index.ts";
import type { NavAgent } from "../../engine/navigation/navigationTypes.ts";
import { NavigationVolume } from "./schema.ts";

/** Who the level's navigation mesh is for: the first Navigation Volume says it. */
export function volumeAgent(world: Pick<SubsystemContext, "componentsOf">): NavAgent {
  const volume = world.componentsOf(NavigationVolume.name)[0]?.component;
  const { agentRadius, agentHeight, agentStepHeight, agentMaxSlope } = NavigationVolume.fields;
  const value = (key: string, { default: fallback }: { readonly default: number }) => (volume?.[key] as number | undefined) ?? fallback;
  return {
    radius: value("agentRadius", agentRadius), height: value("agentHeight", agentHeight),
    // Without a step every slope is a wall: the mesh is made of voxels.
    stepHeight: value("agentStepHeight", agentStepHeight), maxSlopeAngleDeg: value("agentMaxSlope", agentMaxSlope),
  };
}

import type { ActorDoc, ActorId, ComponentMap, Vec3 } from "../../core/index.ts";

export function waterActor(kind: "lake" | "river" | "ocean", id: ActorId, name: string, worldPosition: Vec3,
  terrain: { readonly id: ActorId; readonly position: Vec3 }, data: Record<string, unknown>, locked = false): ActorDoc {
  const type = `forge.${kind}@${kind === "river" ? 2 : 1}`;
  return {
    id, name, class: null, parent: terrain.id, spatiallyLoaded: false,
    ...(locked ? { locked: true } : {}),
    transform: { p: [worldPosition[0] - terrain.position[0], worldPosition[1] - terrain.position[1], worldPosition[2] - terrain.position[2]], r: [0, 0, 0, 1], s: [1, 1, 1] },
    components: { water: { ...data, type, terrain: terrain.id } as ComponentMap[string] },
  };
}

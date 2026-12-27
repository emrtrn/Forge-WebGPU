// What a terrain's road structures are made of (PRI.10): the materials of its generated walls, barriers, culverts and
// steps, and the models of its bridges. A region profile names them, World Builder copies them into the terrain's
// definition; nothing in the engine knows a pack's asset.
import type { StructureMaterial } from "../procgen/structures/structureMesh.ts";

/** `fill` and `dark` may be left out: the ground's own colour and plain black. */
export const STRUCTURE_MATERIALS = ["stone", "masonry", "timber", "post", "steel", "concrete", "fill", "dark"] as const satisfies readonly StructureMaterial[];
export const BRIDGE_STYLES = ["concrete", "stone", "timber"] as const;
export type BridgeStyle = (typeof BRIDGE_STYLES)[number];
export const BRIDGE_PARTS = ["BayMid", "BayEdge", "PierMid", "PierEdge", "EndMid", "EndEdgeL", "EndEdgeR", "Rail", "RailEnd"] as const;
export type BridgePart = (typeof BRIDGE_PARTS)[number];

export interface RoadStructureSet {
  /** Material assets. */
  materials?: Partial<Record<StructureMaterial, string>>;
  /** Model assets: a style has all its parts (`tools/structures/README.md`). */
  bridges?: Partial<Record<BridgeStyle, Record<BridgePart, string>>>;
}

function group(value: unknown, keys: readonly string[], path: string): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error(`${path} must be an object`);
  const unknown = Object.keys(value).find((key) => !keys.includes(key));
  if (unknown !== undefined) throw new Error(`${path}.${unknown} is not known`);
  return value as Record<string, unknown>;
}

function assets(value: unknown, keys: readonly string[], path: string): Record<string, string> {
  return Object.fromEntries(Object.entries(group(value, keys, path)).map(([key, id]) => {
    if (typeof id !== "string" || !id) throw new Error(`${path}.${key} must be an asset id`);
    return [key, id];
  }));
}

export function normalizeRoadStructureSet(value: unknown, path: string): RoadStructureSet {
  const { materials, bridges } = group(value, ["materials", "bridges"], path);
  return {
    ...(materials === undefined ? {} : { materials: assets(materials, STRUCTURE_MATERIALS, `${path}.materials`) }),
    ...(bridges === undefined ? {} : { bridges: Object.fromEntries(Object.entries(group(bridges, BRIDGE_STYLES, `${path}.bridges`)).map(([style, parts]) => {
      const models = assets(parts, BRIDGE_PARTS, `${path}.bridges.${style}`);
      const missing = BRIDGE_PARTS.find((part) => !models[part]);
      if (missing) throw new Error(`${path}.bridges.${style}.${missing} is missing`);
      return [style, models as Record<BridgePart, string>];
    })) }),
  };
}

export function roadStructureAssetIds({ materials, bridges }: RoadStructureSet): { id: string; where: string }[] {
  const list = (parts: Partial<Record<string, string>>, path: string) => Object.entries(parts).map(([key, id]) => ({ id: id!, where: `${path}.${key}` }));
  return [...list(materials ?? {}, "materials"), ...Object.entries(bridges ?? {}).flatMap(([style, parts]) => list(parts, `bridges.${style}`))];
}

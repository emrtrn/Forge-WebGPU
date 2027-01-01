/**
 * What stands on a garden's planned places (PSL.14, `yards.ts`): the region profile's `gardens` name the recipes,
 * and every one of them takes its turn, so a street does not grow one crop. Trees and arbours stand upright; a
 * vegetable bed lies on the slope under it. Pure and deterministic.
 */
import type { LayoutPlacement } from "../forgeImport/placementSource.ts";
import { stablePick } from "./generatedModels.ts";
import { round, type WorldPoint } from "./normalize.ts";
import type { GardenKind } from "./regionProfile.ts";
import type { GeneratedPlacement } from "./stage.ts";
import { ARBOUR_SIZE, BED_SIZE, type Yard, type YardItem } from "./yards.ts";

/** Per recipe of a kind, the placement ids of its prototypes. */
export type GardenModels = Partial<Record<GardenKind, readonly (readonly string[])[]>>;

type Height = (x: number, z: number) => number | null;
type Rotation = [number, number, number];

const TREE_SCALE = [0.88, 1.12] as const;
/** As a square's trees (`settlementTrees.ts`). */
const SHADE_SCALE = [0.9, 1.2] as const;
/** A tree stands on the lowest ground this far round its trunk, metres. */
const TRUNK = 0.15;
/** The arbour's posts reach this far below its level (`props/garden.ts`), with a little to spare. */
const POST_FOOT = 0.3;
const POST_INSET = 0.2;
/** A bed rises at most this much for a hump inside it: its roots go 0.1 m down. */
const BED_LIFT = 0.06;
const WEAR = [0.3, 0.8] as const;
const DEGREES = 180 / Math.PI;

const between = ([from, to]: readonly [number, number], t: number): number => from + (to - from) * t;
const pickOf = <T>(list: readonly T[], t: number): T => list[Math.min(list.length - 1, Math.floor(t * list.length))]!;
/** Turns local X onto `along`. */
const yawOf = ([x, z]: WorldPoint): number => Math.atan2(-z, x) * DEGREES;

export function gardenPlacements(yards: readonly Yard[], models: GardenModels, seed: number, height: Height): GeneratedPlacement[] {
  const turns: Partial<Record<GardenKind, number>> = {};
  const next = (kind: GardenKind, id: string): string | null => {
    const recipes = models[kind];
    if (!recipes?.length) return null;
    const turn = turns[kind] ?? Math.floor(stablePick(`${seed}/garden/${kind}`) * recipes.length);
    turns[kind] = turn + 1;
    return pickOf(recipes[turn % recipes.length]!, stablePick(`${seed}/${id}/model`));
  };
  return yards.flatMap(({ lot, items }) => items.flatMap((item, i): GeneratedPlacement[] => {
    const id = `wb-yard-${lot}-${item.kind}-${i + 1}`, pick = (what: string): number => stablePick(`${seed}/${id}/${what}`);
    const put = (kind: GardenKind, name: string, own: string, at: Omit<LayoutPlacement, "id">): GeneratedPlacement[] => {
      const assetId = next(kind, own);
      return assetId === null ? [] : [{ assetId, placement: { id: own, name: `${name} ${lot}`, ...at } }];
    };
    const [x, z] = item.at;
    if (item.kind === "tree" || item.kind === "shade") {
      const shade = item.kind === "shade";
      const around = [[0, 0], [TRUNK, 0], [-TRUNK, 0], [0, TRUNK], [0, -TRUNK]].map(([u, v]) => height(x + u!, z + v!) ?? Infinity);
      const scale = round(between(shade ? SHADE_SCALE : TREE_SCALE, pick("scale")));
      return put(shade ? "shades" : "trees", shade ? "Shade tree" : "Fruit tree", id, {
        role: shade ? "vegetation.tree" : "vegetation.fruitTree", position: [round(x), round(Math.min(...around)), round(z)], rotation: [0, Math.round(pick("yaw") * 360), 0], scale: [scale, scale, scale],
      });
    }
    if (item.kind === "bed") {
      const { level, rotation } = bedPlane(item, height);
      return put("beds", "Vegetable bed", id, { role: "vegetation.vegetableBed", position: [round(x), round(level), round(z)], rotation });
    }
    if (item.kind === "bench" || item.kind === "crates") {
      const level = item.level ?? item.polygon.reduce((sum, p) => sum + (height(...p) ?? 0), 0) / item.polygon.length;
      const bench = item.kind === "bench";
      return put(bench ? "benches" : "crates", bench ? "Bench" : "Crates", id, {
        role: bench ? "prop.seat.bench" : "prop.crates", position: [round(x), round(level), round(z)], rotation: [0, yawOf(item.along), 0], wear: round(between(WEAR, pick("wear"))),
      });
    }
    const at = { position: [round(x), round(arbourLevel(item, height)), round(z)] as Rotation, rotation: [0, yawOf(item.along), 0] as Rotation };
    const arbour = put("arbours", "Arbour", id, { role: "prop.arbour", ...at, wear: round(between(WEAR, pick("wear"))) });
    return arbour.length ? [...arbour, ...put("vines", "Arbour vine", `${id}-vine`, { role: "vegetation.vine", ...at })] : [];
  }));
}

/** World point at local metres along (X) and across (Z) an item. */
const local = ({ at, along }: YardItem, x: number, z: number): WorldPoint => [at[0] + along[0] * x - along[1] * z, at[1] + along[1] * x + along[0] * z];

/** The level of an arbour's floor: the ground under it, lowered until every post stands in it. */
function arbourLevel(item: YardItem, height: Height): number {
  const a = ARBOUR_SIZE[1] / 2 - POST_INSET, b = ARBOUR_SIZE[0] / 2 - POST_INSET;
  const posts = [[-a, -b], [a, -b], [a, b], [-a, b]].map(([x, z]) => height(...local(item, x!, z!)) ?? 0);
  return Math.min(posts.reduce((sum, h) => sum + h, 0) / 4, Math.min(...posts) + POST_FOOT);
}

/** The plane nearest the ground under a bed, and its turn as XYZ degrees with local X along the rows. */
export function bedPlane(item: YardItem, height: Height): { level: number; rotation: Rotation } {
  const samples = [-1, -0.5, 0, 0.5, 1].flatMap(u => [-1, 0, 1].map((v) => {
    const x = u * BED_SIZE[1] / 2, z = v * BED_SIZE[0] / 2;
    return { x, z, h: height(...local(item, x, z)) ?? 0 };
  }));
  // The places are symmetric, so the least-squares slopes stand apart.
  const level = samples.reduce((sum, { h }) => sum + h, 0) / samples.length;
  const slope = (axis: "x" | "z") => samples.reduce((sum, s) => sum + s[axis] * s.h, 0) / samples.reduce((sum, s) => sum + s[axis] ** 2, 0);
  const sx = slope("x"), sz = slope("z"), hump = Math.max(...samples.map(({ x, z, h }) => h - level - sx * x - sz * z));
  const [ax, az] = item.along, across = [-az, ax] as const;
  const length = Math.hypot(1, sx, sz);
  // The up axis is the plane's normal; X' follows the rows up the slope, Z' closes the frame.
  const up = [(-sx * ax - sz * across[0]) / length, 1 / length, (-sx * az - sz * across[1]) / length] as const;
  const run = Math.hypot(1, sx), row = [ax / run, sx / run, az / run] as const;
  const side = [row[1] * up[2] - row[2] * up[1], row[2] * up[0] - row[0] * up[2], row[0] * up[1] - row[1] * up[0]] as const;
  const rotation: Rotation = [
    Math.atan2(-side[1], side[2]) * DEGREES,
    Math.asin(Math.max(-1, Math.min(1, side[0]))) * DEGREES,
    Math.atan2(-up[0], row[0]) * DEGREES,
  ];
  return { level: level + Math.min(BED_LIFT, hump), rotation };
}

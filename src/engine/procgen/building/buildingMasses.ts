/**
 * The masses of a building (buildings plan §6.2, PB5): its body, and the wings of
 * an L, T or U plan. Wings as high as the body share its walls and its roof;
 * lower ones are blocks of their own that lean on it. The outline of the whole is
 * always the recipe's width and depth, which is what a lot is chosen by.
 */
import type { RandomStream } from "../random.ts";
import type { Pair, Rect } from "./buildingKit.ts";
import type { BuildingRecipeDocument, PlanShape, RoofType } from "./buildingRecipe.ts";
import { planOutline, type PlanEdge } from "./planOutline.ts";

/** What a roof's edge is where it has no eave. */
export type RoofEnd = "gable" | "wall";

export interface BuildingBlock {
  readonly rects: readonly Rect[];
  readonly storeys: number;
  readonly roof: RoofType;
  readonly edges: readonly PlanEdge[];
  /** By index of `edges`. A plain rectangle's roof decides its gables by itself. */
  readonly ends: ReadonlyMap<number, RoofEnd>;
}

/** The body first, then its lower wings. */
export function buildingBlocks(doc: BuildingRecipeDocument, shape: PlanShape, plan: Rect, storeys: number, roof: RoofType, random: RandomStream, warnings: string[]): BuildingBlock[] {
  if (shape === "rect") return [{ rects: [plan], storeys, roof, edges: planOutline([plan]), ends: new Map() }];
  const { wing } = doc, [x0, x1, z0, z1] = plan, between = ([lo, hi]: Pair, t: number): number => Number((lo + (hi - lo) * t).toFixed(1));
  const drawn = [random.next(), random.next(), random.next()] as const, end = wing.end === "varied" ? (drawn[2] < 0.5 ? "left" : "right") : wing.end;
  const wide = between(wing.width, drawn[0]), deep = between(wing.depth, drawn[1]), beside = wing.side === "side" && shape !== "u";
  const most = beside ? (x1 - x0 - 3) / (shape === "t" ? 2 : 1) : (x1 - x0 - 2) / (shape === "u" ? 2 : 1);
  const w = Math.min(wide, most), d = Math.min(deep, z1 - z0 - 3);
  if (w < 2 || d < 0.5) throw new Error(`a ${x1 - x0} × ${z1 - z0} m plan has no room for a wing of ${wide} × ${deep} m`);
  if (w < wide || d < deep) warnings.push(`the wing is ${w.toFixed(1)} × ${d.toFixed(1)} m: the plan has no room for ${wide} × ${deep} m`);
  const spans: Pair[] = shape === "t" && !beside ? [[(x0 + x1 - w) / 2, (x0 + x1 + w) / 2]]
    : shape === "l" ? [end === "left" ? [x0, x0 + w] : [x1 - w, x1]] : [[x0, x0 + w], [x1 - w, x1]];
  const body: Rect = beside ? [spans[0]![0] === x0 ? spans[0]![1] : x0, spans.at(-1)![1] === x1 ? spans.at(-1)![0] : x1, z0, z1] : wing.side === "back" ? [x0, x1, z0 + d, z1] : [x0, x1, z0, z1 - d];
  const wings = spans.map(([a, b]): Rect => (beside ? [a, b, z0, z1 - d] : wing.side === "back" ? [a, b, z0, z0 + d] : [a, b, z1 - d, z1]));
  // The body's ridge runs past its wings, and theirs into it.
  const gables = (edges: readonly PlanEdge[], rects: ReadonlyArray<{ rect: Rect; along: boolean }>): Array<[number, RoofEnd]> => edges.flatMap((edge, i): Array<[number, RoofEnd]> =>
    rects.some(({ rect, along }) => along === (edge.name === "left" || edge.name === "right") && samePlace(edge, planOutline([rect]).find(({ name }) => name === edge.name)!)) ? [[i, "gable"]] : []);

  if (wing.lower <= 0 || storeys < 2) {
    const rects = [body, ...wings], edges = planOutline(rects);
    if (roof === "shed") warnings.push("a shed roof has no L, T or U plan: the building takes a gable roof");
    return [{ rects, storeys, roof: roof === "shed" ? "gable" : roof, edges, ends: new Map(roof === "gable" || roof === "shed" ? gables(edges, [{ rect: body, along: !beside }, ...wings.map((rect) => ({ rect, along: beside }))]) : []) }];
  }
  const own = wing.roof === "main" ? roof : wing.roof;
  return [
    { rects: [body], storeys, roof, edges: planOutline([body]), ends: new Map() },
    ...wings.map((rect): BuildingBlock => {
      const edges = planOutline([rect]), wall = edges.findIndex((edge) => (beside ? edge.name === (rect[0] < body[0] ? "right" : "left") : edge.name === (wing.side === "back" ? "front" : "back")));
      const ends = new Map<number, RoofEnd>(own === "shed" ? [[(wall + 1) % 4, "gable"], [(wall + 3) % 4, "gable"]] : own === "gable" ? [[(wall + 2) % 4, "gable"]] : []);
      return { rects: [rect], storeys: Math.max(1, storeys - wing.lower), roof: own, edges, ends: ends.set(wall, "wall") };
    }),
  ];
}

const samePlace = (p: PlanEdge, q: PlanEdge): boolean => Math.abs(p.a[0] - q.a[0]) + Math.abs(p.a[1] - q.a[1]) + Math.abs(p.b[0] - q.b[0]) + Math.abs(p.b[1] - q.b[1]) < 1e-6;

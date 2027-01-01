/**
 * `yards` stage (PSL.14), after the fences: the painted ground round every building, and in each fenced garden the
 * path, its steps and its stones (`yards.ts`). Only briefs with `yards` run it.
 */
import type { LayoutPlacement } from "../../forgeImport/placementSource.ts";
import { pavingAssetId } from "../../forgeImport/placements.ts";
import { PAVING_SIZE } from "../../procgen/structures/paving.ts";
import { modelsByAsset } from "../buildingModels.ts";
import type { DistanceSource } from "../field.ts";
import { planFence, type FencePiece } from "../fences.ts";
import { buildingFootprint } from "../furniture.ts";
import { gardenPlacements } from "../gardenModels.ts";
import { stablePick } from "../generatedModels.ts";
import { mergedPolygon } from "../landUse.ts";
import { streetLines } from "../masks.ts";
import { round, type WorldPoint } from "../normalize.ts";
import type { GeneratedPlacement, StageInput, StageOutput, WorldStage, YardSurface } from "../stage.ts";
import { planRearYard, WALK_LIFT, type RearYard, type RowPart } from "../rearYard.ts";
import { isPassage, PASSAGE_WIDTH } from "../shopRow.ts";
import { planYards, type Yard, type YardLot } from "../yards.ts";
import { stairPlacement } from "./buildings.ts";
import { fencePlacement, fencePlacementPrefix, lotObstacles } from "./fences.ts";

/** Trodden soil along a garden house's walls, metres. */
const HOUSE_EDGE = [0.8, 1.2] as const;
const SOIL_FADE = 0.5;
const PATH_FADE = 0.35;
const BED_FADE = 0.2;
/** Stones above the ground they lie on, and the trodden ground past them on either side, metres. */
const STONE_LIFT = WALK_LIFT;
const STONE_EDGE = 0.1;
const ITEM_NAMES = { arbour: "arbour", shade: "shade tree", bench: "bench", crates: "stacks of crates" } as const;
const FENCE_WEAR = [0.3, 0.8] as const;
/** Things further from a lot than this cannot matter to it, metres. */
const REACH = 3;

type Fence = StageInput["layout"]["instances"][number]["placements"][number];

export const yardsStage: WorldStage = {
  id: "yards",
  label: "Yards",
  run(input: StageInput): StageOutput {
    const { recipe, profile, layout } = input;
    const { pads, parcels } = recipe.generated;
    const models = modelsByAsset(input.buildingModels), { entrances, obstacles } = lotObstacles(input);
    const roads = streetLines(input).lines.map((line): DistanceSource => ({ kind: "polyline", points: line.points, radii: line.halfWidths }));
    const placed = new Map(layout.instances.flatMap(({ assetId, placements }) => placements.flatMap(placement =>
      placement.id === undefined ? [] : [[placement.id, { assetId, placement }] as const])));
    const ground: YardSurface[] = [], own = new Set<string>(), lots: YardLot[] = [], settlement = new Map<string, string>();
    for (const host of parcels) {
      if (host.partOf !== undefined || host.role === undefined || host.placement === undefined || !profile?.roles[host.role]?.fence) continue;
      const house = placed.get(host.placement), door = entrances.get(host.placement);
      const outline = mergedPolygon(parcels.filter(({ id, partOf }) => id === host.id || partOf === host.id));
      if (!house || !door || !outline) continue;
      const { center, face, footprint } = buildingFootprint(house.assetId, house.placement, models.get(house.assetId));
      const edge = HOUSE_EDGE[0] + (HOUSE_EDGE[1] - HOUSE_EDGE[0]) * stablePick(`${recipe.seed}/yard/${host.id}/edge`);
      const pad = pads.filter(({ id, building }) => (building ?? id) === host.placement), soil = grown(footprint, center, face, edge);
      // Terraces and walled pads fill the ground their walls hold.
      if (pad.length === 1 && !pad[0]!.walls?.length) {
        own.add(pad[0]!.id);
        ground.push({ id: `soil-${host.id}`, surface: "soil", fade: SOIL_FADE, polygon: soil });
      }
      const near = (points: readonly WorldPoint[], room: number) => boxesMeet(points, outline, room);
      settlement.set(host.id, host.settlement);
      lots.push({
        id: host.id, outline, quarter: host.quarter !== undefined, face, soil, door, stairs: pad.some(({ stairs }) => !!stairs?.length),
        gate: gateOf(placed.get(`${fencePlacementPrefix(host.id)}-1`)?.placement, door),
        obstacles: [
          ...roads.filter(road => road.kind === "polyline" && near(road.points, REACH + Math.max(...road.radii ?? [0]))),
          ...obstacles.filter(polygon => near(polygon, REACH)).map((polygon): DistanceSource => ({ kind: "polygon", polygon })),
          ...pads.filter(({ polygon, id }) => !own.has(id) && near(polygon, REACH)).map(({ polygon }): DistanceSource => ({ kind: "polygon", polygon })),
        ],
      });
    }
    const yards = planYards(lots, recipe.seed, input.sampleHeight), placements: GeneratedPlacement[] = [];
    for (const { lot, path, items } of yards) {
      for (const [i, { kind, polygon }] of items.entries()) if (kind === "bed") ground.push({ id: `bed-${lot}-${i + 1}`, surface: "soil", fade: BED_FADE, polygon });
      if (!path) continue;
      ground.push({ id: `path-${lot}`, surface: "path", fade: PATH_FADE, polygon: path.outline });
      const id = `wb-yard-${lot}`;
      path.flights.forEach((flight, i) => {
        const steps = stairPlacement(`${id}-steps-${i + 1}`, `Garden steps ${lot}`, { ...flight });
        if (steps) placements.push(steps);
      });
      const stone = profile?.paving?.path;
      if (stone && path.surface === "stone") path.stretches.forEach((stretch, i) => placements.push(stones(`${id}-path-${i + 1}`, `Garden path ${lot}`, stretch, stone, input.sampleHeight)));
    }
    const rears = rearYards(input, placed, roads, obstacles), paved = profile?.paving?.path ?? profile?.paving?.surface;
    for (const { lot, yard, fence } of rears) {
      ground.push({ id: `rear-${lot}`, surface: "soil", fade: SOIL_FADE, polygon: yard.soil });
      if (paved) placements.push(stones(`wb-yard-${lot}-walk`, `Rear yard ${lot}`, yard.walk, paved, yard.walkHeight));
      if (fence) placements.push(fence);
    }
    placements.push(...gardenPlacements([...yards, ...rears.map(({ lot, yard: { items } }): Yard => ({ lot, path: null, items }))], input.gardenModels ?? {}, recipe.seed, input.sampleHeight));
    return {
      placements,
      yards: {
        ground: [
          ...pads.filter(({ id }) => !own.has(id)).map(({ id, polygon }): YardSurface => ({ id: `pad-${id}`, surface: "soil", polygon, fade: SOIL_FADE })),
          ...ground,
        ].map(area => ({ ...area, polygon: area.polygon.map(([x, z]): WorldPoint => [round(x), round(z)]) })),
        lawns: [...lots, ...rears.map(({ yard }) => yard)].map(({ outline }) => outline.map(([x, z]): WorldPoint => [round(x), round(z)])),
        gardens: yards,
      },
      warnings: [
        ...[...new Set(settlement.values())].map(id => `settlement ${id}: ${summary(yards.filter(({ lot }) => settlement.get(lot) === id), !!profile?.paving?.path)}`),
        ...rears.map(({ lot, settlement: id, yard: { items } }) => `settlement ${id}: a yard behind the row on ${lot} with ${Object.entries(ITEM_NAMES).map(([kind, name]) => `${items.filter(item => item.kind === kind).length} ${name}`).join(", ")}`),
      ],
    };
  },
};

type Placed = ReadonlyMap<string, { assetId: string; placement: Fence }>;
interface PlacedRear { lot: string; settlement: string; yard: RearYard; fence?: GeneratedPlacement }

/** The yard behind every row that has a passage, and its fence. */
function rearYards(input: StageInput, placed: Placed, roads: readonly DistanceSource[], obstacles: readonly (readonly WorldPoint[])[]): PlacedRear[] {
  const { recipe, profile, gardenModels } = input, { parcels } = recipe.generated;
  const style = gardenModels?.fences?.flat().find(id => input.fenceStyles?.has(id)), measures = style === undefined ? undefined : input.fenceStyles!.get(style)!;
  return parcels.flatMap((host): PlacedRear[] => {
    if (host.partOf !== undefined || host.placement === undefined || !profile?.roles[host.role ?? ""]?.attached) return [];
    const parts = rowParts(input, host.placement, placed), outline = mergedPolygon(parcels.filter(({ id, partOf }) => id === host.id || partOf === host.id));
    if (!parts || !outline) return [];
    const near = (points: readonly WorldPoint[], room: number) => boxesMeet(points, outline, room);
    const streets = roads.filter(road => road.kind === "polyline" && near(road.points, REACH + Math.max(...road.radii ?? [0]))), things = obstacles.filter(polygon => near(polygon, REACH));
    const yard = planRearYard({
      id: host.id, outline, parts, seed: recipe.seed, height: input.sampleHeight,
      obstacles: [...streets, ...things.map((polygon): DistanceSource => ({ kind: "polygon", polygon }))],
    });
    if (!yard) return [];
    const at = { lot: host.id, settlement: host.settlement, yard };
    if (style === undefined || !measures) return [at];
    const spec = { role: "prop.fence.yard", height: measures.height, gap: PASSAGE_WIDTH };
    const planned = planFence({
      outline: yard.outline, spec, thickness: measures.depth, bay: measures.bay, entrance: yard.entrance, roads: streets, obstacles: things, laid: fencePieces(placed),
      blockedAt: () => false, sampleHeight: input.sampleHeight,
    });
    const id = `wb-yard-${host.id}-fence`, wear = round(FENCE_WEAR[0] + (FENCE_WEAR[1] - FENCE_WEAR[0]) * stablePick(`${recipe.seed}/${id}/wear`));
    return [planned.points.length === 0 ? at : { ...at, fence: fencePlacement(id, host.id, spec, planned, style, measures, wear) }];
  });
}

/** The shops of a row and its passage, from left to right; null without a passage. */
function rowParts(input: StageInput, row: string, placed: Placed): RowPart[] | null {
  const pads = input.recipe.generated.pads.filter(({ id, building }) => (building ?? id) === row), models = modelsByAsset(input.buildingModels);
  const way = pads.find(({ id }) => isPassage(id)), paving = way && placed.get(`${way.id}-paving`)?.placement;
  if (!way || !paving?.points) return null;
  const [left, right, backRight, backLeft] = way.polygon as [WorldPoint, WorldPoint, WorldPoint, WorldPoint], width = Math.hypot(right[0] - left[0], right[1] - left[1]);
  const along: WorldPoint = [(right[0] - left[0]) / width, (right[1] - left[1]) / width], order = ([x, z]: WorldPoint) => (x - left[0]) * along[0] + (z - left[1]) * along[1];
  const shops = pads.flatMap((pad) => {
    const shop = pad === way ? undefined : placed.get(pad.id);
    if (!shop) return [];
    const { center, face, footprint, halfDepth } = buildingFootprint(shop.assetId, shop.placement, models.get(shop.assetId)), x: WorldPoint = [face[1], -face[0]];
    const half = Math.max(...footprint.map(([px, pz]) => (px - center[0]) * x[0] + (pz - center[1]) * x[1]));
    const corner = (side: number): WorldPoint => [center[0] + face[0] * halfDepth + x[0] * side * half, center[1] + face[1] * halfDepth + x[1] * side * half];
    return [{ front: [corner(-1), corner(1)] as const, depth: 2 * halfDepth, order: order(center) }];
  }).sort((a, b) => a.order - b.order);
  const next = shops.findIndex(shop => shop.order > width / 2);
  if (next < 1) return null;
  const front = [shops[next - 1]!.front[1], shops[next]!.front[0]] as const, inward: WorldPoint = [along[1], -along[0]];
  const level = (corner: number): number => paving.position[1] + paving.points![corner]!.at[1] - STONE_LIFT;
  const depth = Math.min(...([[front[0], backLeft], [front[1], backRight]] as const).map(([a, b]) => (b[0] - a[0]) * inward[0] + (b[1] - a[1]) * inward[1]));
  return [...shops.slice(0, next), { front, depth, passage: [level(3), level(2)] as const }, ...shops.slice(next)];
}

/** The panels that stand already, in the ground plan. */
function fencePieces(placed: Placed): FencePiece[] {
  return [...placed].flatMap(([id, { placement: { position: [x, , z], points } }]) => (!id.startsWith(fencePlacementPrefix("")) || !points ? [] : points.flatMap(({ at, next }, i): FencePiece[] => {
    const to = points[(i + 1) % points.length]!.at;
    return next === "panel" ? [{ a: [x + at[0], z + at[2]], b: [x + to[0], z + to[2]] }] : [];
  })));
}

function summary(yards: readonly Yard[], paved: boolean): string {
  const paths = yards.flatMap(({ path }) => path ?? []), count = (kind: string) => yards.filter(({ items }) => items.some(item => item.kind === kind)).length;
  return `${yards.length} gardens, ${paths.length} with a path (${paved ? paths.filter(({ surface }) => surface === "stone").length : 0} of stone, ${paths.filter(({ flights }) => flights.length > 0).length} with steps); `
    + `fruit trees in ${count("tree")}, a vegetable bed in ${count("bed")}, an arbour in ${count("arbour")}, grass alone in ${yards.filter(({ items }) => items.length === 0).length}`;
}

/** The corners of a footprint pushed out along its own sides. */
function grown(footprint: readonly WorldPoint[], [cx, cz]: WorldPoint, [fx, fz]: WorldPoint, by: number): WorldPoint[] {
  return footprint.map(([x, z]): WorldPoint => {
    const along = Math.sign((x - cx) * fx + (z - cz) * fz) * by, across = Math.sign((x - cx) * fz - (z - cz) * fx) * by;
    return [x + fx * along + fz * across, z + fz * along - fx * across];
  });
}

/** The middle of a fence's gate; without one, the gap nearest the door, where its entrance was left open. */
function gateOf(fence: Fence | undefined, door: WorldPoint): WorldPoint | null {
  const points = fence?.points;
  if (!fence || !points) return null;
  const [x, , z] = fence.position;
  const middles = (kind: string) => points.flatMap(({ at: a, next }, i): WorldPoint[] => {
    const { at: b } = points[(i + 1) % points.length]!;
    return next === kind ? [[x + (a[0] + b[0]) / 2, z + (a[2] + b[2]) / 2]] : [];
  }).sort((a, b) => Math.hypot(a[0] - door[0], a[1] - door[1]) - Math.hypot(b[0] - door[0], b[1] - door[1]));
  return middles("gate")[0] ?? middles("open")[0] ?? null;
}

function boxesMeet(a: readonly WorldPoint[], b: readonly WorldPoint[], room: number): boolean {
  return [0, 1].every(k => Math.min(...a.map(p => p[k]!)) - room <= Math.max(...b.map(p => p[k]!)) && Math.max(...a.map(p => p[k]!)) + room >= Math.min(...b.map(p => p[k]!)));
}

/** Flat stones along a stretch, on the ground under either side and clear of a hump between them. */
function stones(id: string, name: string, stretch: readonly (readonly [WorldPoint, WorldPoint])[], material: string, height: StageInput["sampleHeight"]): GeneratedPlacement {
  const inset = ([a, b]: readonly [WorldPoint, WorldPoint]): readonly [WorldPoint, WorldPoint] => {
    const t = STONE_EDGE / (Math.hypot(b[0] - a[0], b[1] - a[1]) || 1);
    return [[a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], [b[0] + (a[0] - b[0]) * t, b[1] + (a[1] - b[1]) * t]];
  };
  const sides = stretch.map(inset).map(([left, right]) => {
    const [a, b] = [height(...left) ?? 0, height(...right) ?? 0];
    const hump = Math.max(0, ...[0.25, 0.5, 0.75].map(t => (height(left[0] + (right[0] - left[0]) * t, left[1] + (right[1] - left[1]) * t) ?? -Infinity) - a - (b - a) * t));
    return [[left[0], a + hump, left[1]], [right[0], b + hump, right[1]]] as const;
  });
  const corners = [...sides.map(([left]) => left), ...sides.map(([, right]) => right).reverse()], [x, level, z] = corners[0]!;
  const placement: LayoutPlacement & { id: string } = {
    id, role: "structure.paving", name, position: [round(x), round(level + STONE_LIFT), round(z)], rotation: [0, 0, 0], scale: [...PAVING_SIZE],
    points: corners.map(at => ({ at: [round(at[0] - x), round(at[1] - level), round(at[2] - z)], next: "open" })),
  };
  return { assetId: pavingAssetId(material, material), placement };
}

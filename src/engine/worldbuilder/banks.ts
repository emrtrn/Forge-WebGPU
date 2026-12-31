/**
 * Soft banks behind and beside a settlement's buildings (PSL.12): the pads as the terrain bakes them, and the ground
 * they leave, which the buildings stage reads before the bake to see where a bank had no room and a wall still has to
 * stand. The shape of a bank is `terrain/padBanks.ts`.
 */
import { edgeDistance, padLevels, type TerrainPad } from "../terrain/terrainPads.ts";
import { PAD_FALLOFF, setSharedLevel, type PlannedBuilding } from "./buildings.ts";
import { edgeHeights, MAX_BANKED_EARTHWORK, padLevel, streetAtDoor, type DoorBand } from "./doorLevel.ts";
import type { WorldPoint } from "./normalize.ts";
import type { GeneratedPad } from "./recipe.ts";
import { groundMargins, roadHold } from "./roadSections.ts";
import type { StageInput } from "./stage.ts";

type Height = StageInput["sampleHeight"];

/** A recipe's pad as the terrain bakes it. */
export function terrainPad({ polygon, height, falloff, bank }: Pick<GeneratedPad, "polygon" | "height" | "falloff" | "bank">): TerrainPad {
  return { polygon, height, falloff: falloff ?? PAD_FALLOFF, ...(bank === undefined ? {} : { bank: bank > 0 ? { front: bank } : {} }) };
}

/** `ground` (the roads are in it) once these pads are baked beside those roads. */
export function gradedGround({ terrains, profile }: Pick<StageInput, "terrains" | "profile">, pads: readonly Parameters<typeof terrainPad>[0][], ground: Height): Height {
  if (pads.length === 0) return ground;
  const spacing = Math.max(1, ...terrains.map((terrain) => terrain.spacing ?? 1));
  const hold = roadHold(terrains.flatMap(({ splines }) => splines).filter((spline) => spline.coordinateSpace === "world"), groundMargins(profile), spacing);
  const levels = padLevels(pads.map(terrainPad), spacing, hold);
  return (x, z) => {
    const height = ground(x, z);
    return height === null ? null : levels(x, z, height) ?? height;
  };
}

/** Pads this close share the slope between them, metres; a steeper one than this is eased out of their levels. */
const NEIGHBOUR = 8, NEIGHBOUR_GRADE = 0.33;
const PASSES = 8;

export interface EasedBuilding {
  building: PlannedBuilding;
  band: DoorBand | undefined;
  /** Its level stands: a pad kept from the last run, or one that shares its level with an overlapping one. */
  fixed: boolean;
}

/**
 * Two houses side by side on a climbing street: where the ground between them would be steep, each moves towards the
 * other inside its own door band. A house keeps its level when it has no room to move.
 */
export function easeNeighbours(buildings: readonly EasedBuilding[], sample: Height): void {
  const movable = buildings.map(({ building, band, fixed }) => {
    const street = fixed || !band || !building.approach ? null : streetAtDoor(building.approach);
    return street === null ? null : { street, band: band!, edges: edgeHeights(building.pad.polygon, sample) };
  });
  const pairs = buildings.flatMap(({ building: { pad: { polygon } } }, i) => buildings.slice(i + 1).flatMap(({ building: other }, k) => {
    const gap = padGap(polygon, other.pad.polygon);
    return gap > 0 && gap < NEIGHBOUR ? [{ i, j: i + 1 + k, gap }] : [];
  }));
  /** Moves a level towards `level` as far as its band and the earthwork allow. */
  const move = (index: number, level: number): void => {
    const own = movable[index], { building } = buildings[index]!;
    if (!own) return;
    const next = padLevel(level, own.street, own.band, own.edges, MAX_BANKED_EARTHWORK);
    const allowed = Math.max(...own.edges.map((y) => Math.abs(y - next))) <= MAX_BANKED_EARTHWORK;
    if (allowed && Math.abs(next - building.pad.height) > 0.001) setSharedLevel(building, Number(next.toFixed(3)), sample);
  };
  for (let pass = 0; pass < PASSES; pass += 1) {
    for (const { i, j, gap } of pairs) {
      const [a, b] = [buildings[i]!.building.pad.height, buildings[j]!.building.pad.height];
      const excess = Math.abs(b - a) - NEIGHBOUR_GRADE * gap;
      if (excess <= 0) continue;
      const step = Math.sign(b - a) * excess / 2;
      move(i, a + step);
      move(j, b - step);
    }
  }
}

function padGap(a: readonly WorldPoint[], b: readonly WorldPoint[]): number {
  return Math.min(...a.map(([x, z]) => edgeDistance(x, z, b)), ...b.map(([x, z]) => edgeDistance(x, z, a)));
}

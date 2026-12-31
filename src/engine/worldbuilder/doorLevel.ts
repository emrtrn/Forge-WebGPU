/** Entrance levels relative to the finished street. All distances are in metres. */
import type { EntranceRequest } from "./entrance.ts";
import { round, type WorldPoint } from "./normalize.ts";
import type { BuildingRoleSpec } from "./regionProfile.ts";
import type { LandUse } from "./vocabulary.ts";

/** One storey of exposed cut or fill at the pad edge. */
export const MAX_EARTHWORK = 3.5;
/** The same at the edge of a pad with a soft bank (PSL.12), where no wall shows it. */
export const MAX_BANKED_EARTHWORK = 4.5;
export type DoorBand = NonNullable<BuildingRoleSpec["doorLevel"]>;
const DEFAULTS: Partial<Record<LandUse, DoorBand>> = {
  commercial: { below: 0, above: 0 },
  civic: { below: 0, above: 0.6 },
  residential: { below: 0.6, above: 0.6 },
};

/** An old quarter's houses stand on their lane: there is no front yard to take up a step. */
const QUARTER_BAND: DoorBand = { below: 0.1, above: 0.1 };

export function doorBand(landUse: LandUse, spec?: BuildingRoleSpec, inQuarter = false): DoorBand | undefined {
  return spec?.doorLevel ?? (inQuarter ? QUARTER_BAND : DEFAULTS[landUse]);
}

/** Use the recipe's millimetre precision so a flush door stays flush after save and reload. */
export function streetAtDoor({ at, outward, room, ground }: Pick<EntranceRequest, "at" | "outward" | "room" | "ground">): number | null {
  const street = ground(at[0] + outward[0] * room, at[1] + outward[1] * room);
  return street === null ? null : round(street);
}

export function edgeHeights(polygon: readonly WorldPoint[], sample: EntranceRequest["ground"]): number[] {
  const heights: number[] = [];
  polygon.forEach(([x, z], i) => {
    const [u, v] = polygon[(i + 1) % polygon.length]!;
    for (const y of [sample(x, z), sample((x + u) / 2, (z + v) / 2)]) if (y !== null) heights.push(y);
  });
  return heights;
}

export function padLevel(mean: number, street: number, band: DoorBand, heights: readonly number[], most = MAX_EARTHWORK): number {
  const target = round(Math.max(street - band.below, Math.min(street + band.above, mean)));
  if (target === mean || !heights.length) return mean;
  const low = Math.min(...heights), high = Math.max(...heights);
  // A steep site may already exceed the budget. Keep the mean feasible and round limits inwards.
  const limit = Math.max(most, mean - low, high - mean);
  const min = Math.ceil((high - limit) * 1000 - 1e-8) / 1000;
  const max = Math.floor((low + limit) * 1000 + 1e-8) / 1000;
  return Math.max(min, Math.min(max, target));
}

export interface SettlementDoor {
  role: string;
  band: DoorBand;
  approach: EntranceRequest;
}

/** Report both sides separately when a role has doors above and below its band. */
export function doorWarning(doors: readonly SettlementDoor[]): string | null {
  const misses = new Map<string, { count: number; below: number; above: number }>();
  let total = 0;
  for (const { role, band, approach } of doors) {
    const street = streetAtDoor(approach);
    if (street === null) continue;
    const delta = round(approach.level - street);
    if (delta >= -band.below && delta <= band.above) continue;
    const group = misses.get(role) ?? { count: 0, below: 0, above: 0 };
    group.count++;
    total++;
    group.below = Math.max(group.below, -delta);
    group.above = Math.max(group.above, delta);
    misses.set(role, group);
  }
  if (!total) return null;
  const groups = [...misses].map(([role, { count, below, above }]) => {
    const offsets = [below && `${below.toFixed(1)} m below`, above && `${above.toFixed(1)} m above`].filter(Boolean);
    return `${count} ${role} (up to ${offsets.join(" and ")})`;
  });
  return `${total} door${total === 1 ? "" : "s"} off the street's level: ${groups.join(", ")}`;
}

/**
 * The paved ground between a sidewalk and the shopfront behind it (PSL.9d). The
 * shop's floor is level and its street is not, so the paving follows the street:
 * two patches meet in front of the door, the only place where both agree. Pure
 * and deterministic.
 */
import type { Vec3 } from "../../core/index.ts";
import { PAVING_SIZE } from "../procgen/structures/paving.ts";
import type { LayoutPlacement } from "../forgeImport/placementSource.ts";
import { pavingAssetId } from "../forgeImport/placements.ts";
import type { PlannedBuilding } from "./buildings.ts";
import type { StreetLine } from "./masks.ts";
import { round, type WorldPoint } from "./normalize.ts";
import type { RegionProfile } from "./regionProfile.ts";
import type { RowPassage } from "./shopRow.ts";
import type { GeneratedPlacement } from "./stage.ts";

/** Farther than this the sidewalk is another street's, metres. */
const REACH = 8;
/** Above the sidewalk and the baked ground, which a terrain triangle may cross by a few centimetres. */
const LIFT = 0.03;
/** Under the building's face, so a set-back shopfront stands on paving too. */
const UNDER_FRONT = 0.3;
/** Over the sidewalk's edge, so no ground shows between them. */
const OVER_EDGE = 0.02;
/** Where the street lies below the pad, the pad's blend holds the ground about this much of the way up at its edge. */
const PAD_SHARE = 0.6;
/** Smallest patch along the front, metres. */
const LEAST = 0.5;
const STEP = 0.05;

interface Station { outer: Vec3; inner: Vec3 }

/** The first point along `outward` on a sidewalk's outer edge, at the sidewalk's level; null when none is in reach. */
export function sidewalkEdge([x, z]: WorldPoint, [ox, oz]: WorldPoint, lines: readonly StreetLine[], roadEdge = false, reach = REACH): Vec3 | null {
  const legs = lines.flatMap(({ points, heights, walks, halfWidths }) => points.slice(1).flatMap((b, i) => {
    const walk = walks?.[i];
    if (!heights || (!roadEdge && walk?.to === undefined)) return [];
    const edge = walk?.to ?? halfWidths[i]!;
    return [{ a: points[i]!, b, from: heights[i]!, to: heights[i + 1]!, edge, end: walk?.to ?? halfWidths[i + 1]!, rise: walk?.height ?? 0 }];
  })).filter(({ a, b, edge }) => Math.min(Math.hypot(a[0] - x, a[1] - z), Math.hypot(b[0] - x, b[1] - z)) <= reach + edge + Math.hypot(b[0] - a[0], b[1] - a[1]));
  for (let d = 0; d <= reach; d += STEP) {
    const px = x + ox * d, pz = z + oz * d;
    let best = Infinity, hit: Vec3 | null = null;
    for (const { a, b, from, to, edge, end, rise } of legs) {
      const dx = b[0] - a[0], dz = b[1] - a[1];
      const t = Math.max(0, Math.min(1, ((px - a[0]) * dx + (pz - a[1]) * dz) / (dx * dx + dz * dz || 1)));
      const distance = Math.hypot(px - a[0] - dx * t, pz - a[1] - dz * t);
      if (distance > edge + t * (end - edge) - OVER_EDGE || distance >= best) continue;
      best = distance;
      hit = [px, from + (to - from) * t + rise, pz];
      if (!roadEdge) return hit;
    }
    if (hit) return hit;
  }
  return null;
}

/** The forecourt of a shop entered without steps, as `structure:paving` placements; empty where its street has no sidewalk. */
export function forecourt(id: string, name: string, building: PlannedBuilding, lines: readonly StreetLine[], paving: RegionProfile["paving"]): GeneratedPlacement[] {
  const [left, right] = building.pad.polygon as [WorldPoint, WorldPoint];
  const outward: WorldPoint = [-building.frame.inward[0], -building.frame.inward[1]];
  const station = ([x, z]: WorldPoint): Station | null => {
    const edge = sidewalkEdge([x, z], outward, lines);
    if (!edge) return null;
    const street = edge[1], level = Math.max(street, street + (building.pad.height - street) * PAD_SHARE);
    return {
      outer: [edge[0], street + LIFT, edge[2]],
      inner: [x - outward[0] * UNDER_FRONT, level + LIFT, z - outward[1] * UNDER_FRONT],
    };
  };
  const door = station(building.entrance);
  if (!door) return [];
  const yaw = Math.atan2(left[1] - right[1], right[0] - left[0]);
  const c = Math.cos(yaw), s = Math.sin(yaw), from = door.outer;
  const local = ([x, y, z]: Vec3): Vec3 => [
    round((x - from[0]) * c - (z - from[2]) * s), round(y - from[1]), round((x - from[0]) * s + (z - from[2]) * c),
  ];
  return [left, right].flatMap((corner, side): GeneratedPlacement[] => {
    const end = station(corner);
    if (!end || Math.hypot(corner[0] - building.entrance[0], corner[1] - building.entrance[1]) < LEAST) return [];
    // Both patches begin at the door, so their stones line up there.
    const placement: LayoutPlacement & { id: string } = {
      id: `${id}-forecourt-${side}`, role: "structure.paving", name: `${name} forecourt`,
      position: [round(from[0]), round(from[1]), round(from[2])], rotation: [0, yaw * 180 / Math.PI, 0], scale: [...PAVING_SIZE],
      points: [
        { at: [0, 0, 0], next: "open" }, { at: local(end.outer), next: "panel" },
        { at: local(end.inner), next: "open" }, { at: local(door.inner), next: "open" },
      ],
    };
    return [{ assetId: pavingAssetId(paving?.surface ?? null, paving?.kerb ?? null), placement }];
  });
}

/** The paving of a passage through a row of shops: from the sidewalk to the ground behind, as high as the shop on either side. */
export function passagePaving(id: string, name: string, { pad, inward, levels }: RowPassage, lines: readonly StreetLine[], paving: RegionProfile["paving"]): GeneratedPlacement[] {
  const [left, right, backRight, backLeft] = pad.polygon as [WorldPoint, WorldPoint, WorldPoint, WorldPoint];
  const outward: WorldPoint = [-inward[0], -inward[1]], edges = [left, right].map((corner) => sidewalkEdge(corner, outward, lines));
  const yaw = Math.atan2(left[1] - right[1], right[0] - left[0]), c = Math.cos(yaw), s = Math.sin(yaw);
  const at = ([x, z]: WorldPoint, y: number): Vec3 => [round((x - left[0]) * c - (z - left[1]) * s), round(y - levels[0]), round((x - left[0]) * s + (z - left[1]) * c)];
  const patch = (part: string, corners: readonly Vec3[], open: number): GeneratedPlacement => {
    const placement: LayoutPlacement & { id: string } = {
      id: `${id}-${part}`, role: "structure.paving", name: `${name} passage`,
      position: [round(left[0]), round(levels[0] + LIFT), round(left[1])], rotation: [0, yaw * 180 / Math.PI, 0], scale: [...PAVING_SIZE],
      points: corners.map((corner, i) => ({ at: corner, next: i === open ? "panel" : "open" })),
    };
    return { assetId: pavingAssetId(paving?.surface ?? null, paving?.kerb ?? null), placement };
  };
  // Where the street stands above a shop's floor, the threshold does too.
  const front = [0, 1].map((side) => Math.max(levels[side]!, edges[side]?.[1] ?? -Infinity)) as [number, number];
  const [a, b] = [at(left, front[0]), at(right, front[1])];
  return [
    ...(edges[0] && edges[1] ? [patch("threshold", [at([edges[0][0], edges[0][2]], edges[0][1]), at([edges[1][0], edges[1][2]], edges[1][1]), b, a], -1)] : []),
    // The kerb closes the far end, where the ground goes on.
    patch("paving", [a, b, at(backRight, levels[1]), at(backLeft, levels[0])], 2),
  ];
}

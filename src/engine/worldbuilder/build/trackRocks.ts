import type { AssetId } from "../../../core/index.ts";
import { splineToPolyline, type ForgeLandscapeSplineSegment } from "../../terrain/landscape.ts";
import type { WorldTerrainSpline } from "../../terrain/terrainTypes.ts";
import { stablePick } from "../generatedModels.ts";
import type { WorldPoint } from "../normalize.ts";
import { circumradius } from "../route.ts";
import { PILOT_TUNING, seatedRockHeight } from "./temporarySteps.ts";

export interface TrackRock {
  id: string;
  name: string;
  at: WorldPoint;
  y: number;
  rotationYDeg: number;
  scale: number;
  collision: boolean;
  assetId: AssetId;
}

type SampleHeight = (x: number, z: number) => number | null;
type RockySection = { corridor: number; ground: number };
type Roll = (channel: string) => number;

interface TrackRockOptions {
  seed: number;
  /** Rocky module asset id to carriageway corridor and levelled ground widths, in metres. */
  rocky: ReadonlyMap<string, RockySection>;
  models: readonly AssetId[];
  tops: ReadonlyMap<AssetId, number>;
  sampleHeight: SampleHeight;
  skip: (rock: Pick<TrackRock, "at" | "scale">) => boolean;
}

interface RockyPiece {
  start: WorldPoint;
  tangent: WorldPoint;
  from: number;
  to: number;
  section: RockySection;
}

const END_ROOM = 4;
const MAX_GRADE = Math.tan(14 * Math.PI / 180);
const MIN_TURN_RADIUS = 12;
const WHEEL_ROOM = 5;
const reach = (scale: number): number => 1.4 * scale;
const roundedScale = (scale: number): number => Number(scale.toFixed(2));
const between = (min: number, max: number, t: number): number => min + (max - min) * t;

function rockyStretches(road: WorldTerrainSpline, rocky: TrackRockOptions["rocky"]): RockyPiece[][] {
  if (!road.segments.some(({ mesh }) => mesh?.enabled && rocky.has(mesh.assetId))) return [];
  const stretches: RockyPiece[][] = [];
  let stretch: RockyPiece[] | undefined;
  let previous: ForgeLandscapeSplineSegment | undefined;
  for (const { segment, start, end } of splineToPolyline(road)) {
    const section = segment.mesh?.enabled && !segment.deck ? rocky.get(segment.mesh.assetId) : undefined;
    if (!section || (previous !== segment && previous?.endPointId !== segment.startPointId)) stretch = undefined;
    previous = segment;
    if (!section) continue;
    const [x, , z] = start.position;
    const dx = end.position[0] - x, dz = end.position[2] - z;
    const length = Math.hypot(dx, dz);
    if (length <= 1e-6) continue;
    if (!stretch) {
      stretch = [];
      stretches.push(stretch);
    }
    const from = stretch.at(-1)?.to ?? 0;
    stretch.push({ start: [x, z], tangent: [dx / length, dz / length], from, to: from + length, section });
  }
  return stretches;
}

function frameAt(stretch: readonly RockyPiece[], distance: number) {
  let low = 0, high = stretch.length - 1;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (distance > stretch[middle]!.to) low = middle + 1;
    else high = middle;
  }
  const { start: [x, z], tangent: [tx, tz], from, section } = stretch[low]!;
  const along = distance - from;
  const offset = (u: number): WorldPoint => [x + tx * along + tz * u, z + tz * along - tx * u];
  return { offset, section };
}

function passable(stretch: readonly RockyPiece[], distance: number, centre: WorldPoint, sampleHeight: SampleHeight): boolean {
  const point = (along: number) => frameAt(stretch, distance + along).offset(0);
  const low = sampleHeight(...point(-3)), high = sampleHeight(...point(3));
  if (low === null || high === null || Math.abs(high - low) > 6 * MAX_GRADE) return false;
  const before = point(-4), after = point(4);
  const radius = circumradius(before, centre, after);
  // A collinear reversal has no circumcircle but is still a tight turn.
  if (radius === Infinity) {
    return (centre[0] - before[0]) * (after[0] - centre[0]) + (centre[1] - before[1]) * (after[1] - centre[1]) > 0;
  }
  return radius >= MIN_TURN_RADIUS;
}

const ZONES = {
  wheel: { from: 0.65, to: 1.25, minScale: 0.14, maxScale: 0.3, minShow: 0.05, maxShow: 0.12 },
  middle: { from: 0, to: 0.4, minScale: 0.14, maxScale: 0.3, minShow: 0.07, maxShow: 0.18 },
  margin: { from: 1.5, minScale: 0.2, maxScale: 0.4, minShow: 0.10, maxShow: 0.28 },
} as const;

function roadStoneHeight(
  at: WorldPoint, ground: number, scale: number, top: number, show: number,
  minShow: number, maxShow: number, sampleHeight: SampleHeight,
): number {
  let highest = ground;
  for (let i = 0; i < 8; i += 1) {
    const angle = i * Math.PI / 4;
    highest = Math.max(highest, sampleHeight(at[0] + Math.cos(angle) * reach(scale), at[1] + Math.sin(angle) * reach(scale)) ?? ground);
  }
  const anchor = highest - ground + show <= maxShow ? highest : ground;
  // World placements save millimetres. Round the bounds inward to keep the
  // entire visible-height interval, including the minimum above the ground.
  const scaledTop = top * scale;
  const minY = Math.ceil(1000 * (ground + Math.max(minShow, 0.1 * scaledTop) - scaledTop) + 1e-9);
  const maxY = Math.floor(1000 * (ground + maxShow - scaledTop) - 1e-9);
  const targetY = Math.round(1000 * (anchor + show - scaledTop));
  return Math.min(maxY, Math.max(minY, targetY)) / 1000;
}

const rockRoll = (id: string, seed: number): Roll => channel => stablePick(`${id}/${channel}/${seed}`);

function addRoadStones(
  rocks: TrackRock[], stretch: readonly RockyPiece[], prefix: string,
  known: readonly { assetId: AssetId; top: number }[], { seed, sampleHeight }: TrackRockOptions,
): void {
  if (!known.length) return;
  const end = stretch.at(-1)!.to - END_ROOM;
  let left = -Infinity, right = -Infinity;
  let distance = END_ROOM;
  for (let n = 1; distance <= end; n += 1) {
    const id = `${prefix}-in-${n}`;
    const roll = rockRoll(id, seed);
    const along = distance;
    distance += between(3.5, 6, roll("step"));
    const frame = frameAt(stretch, along);
    if (!passable(stretch, along, frame.offset(0), sampleHeight)) continue;

    const pick = roll("zone");
    const zone = pick < 0.35 ? "wheel" : pick < 0.6 ? "middle" : "margin";
    const { from, minScale, maxScale, minShow, maxShow } = ZONES[zone];
    const to = zone === "margin" ? frame.section.corridor / 2 - 0.5 : ZONES[zone].to;
    if (to < from) continue;
    const side = roll("side") < 0.5 ? -1 : 1;
    // Allow for millimetre rounding at both placements.
    if (zone === "wheel" && along - (side < 0 ? right : left) < WHEEL_ROOM + 0.002) continue;
    const [x, z] = frame.offset(side * between(from, to, roll("offset")));
    const at: WorldPoint = [Number(x.toFixed(3)), Number(z.toFixed(3))];
    const ground = sampleHeight(...at);
    if (ground === null) continue;
    const { assetId, top } = known[Math.floor(roll("model") * known.length)]!;
    const show = between(minShow, maxShow, roll("show"));
    const scale = Math.min(roundedScale(between(minScale, maxScale, roll("scale"))), Math.floor(1000 * show / top) / 100);
    if (scale <= 0) continue;
    const y = roadStoneHeight(at, ground, scale, top, show, minShow, maxShow, sampleHeight);
    rocks.push({ id, name: id, at, y, scale, rotationYDeg: Math.round(360 * roll("yaw")), collision: true, assetId });
    if (zone === "wheel") {
      if (side < 0) left = along;
      else right = along;
    }
  }
}

function addRoadsideBoulders(
  rocks: TrackRock[], stretch: readonly RockyPiece[], prefix: string, { seed, models, sampleHeight, skip }: TrackRockOptions,
): void {
  const end = stretch.at(-1)!.to - END_ROOM;
  for (const side of ["left", "right"] as const) {
    const sidePrefix = `${prefix}-${side}`;
    const sign = side === "left" ? -1 : 1;
    let distance = END_ROOM + 7 * rockRoll(sidePrefix, seed)("start");
    for (let n = 1; distance <= end; n += 1) {
      const id = `${sidePrefix}-${n}`;
      const roll = rockRoll(id, seed);
      const frame = frameAt(stretch, distance);
      distance += between(7, 14, roll("step"));

      const scale = roundedScale(between(0.35, 1.1, roll("scale") ** 2));
      const at = frame.offset(sign * (frame.section.ground / 2 + reach(scale) + between(0.2, 2.5, roll("offset"))));
      const ground = sampleHeight(...at);
      if (ground === null || skip({ at, scale })) continue;
      const y = seatedRockHeight(sampleHeight, at, ground, scale);
      const assetId = models[Math.floor(roll("model") * models.length)]!;
      rocks.push({ id, name: id, at, y, scale, rotationYDeg: Math.round(360 * roll("yaw")),
        collision: scale >= PILOT_TUNING.rockCollisionScale, assetId });
    }
  }
}

export function planTrackRocks(roads: readonly WorldTerrainSpline[], options: TrackRockOptions): TrackRock[] {
  if (!options.models.length || !options.rocky.size) return [];
  const known = options.models.flatMap(assetId => {
    const top = options.tops.get(assetId);
    return top !== undefined && Number.isFinite(top) && top > 0 ? [{ assetId, top }] : [];
  });
  const rocks: TrackRock[] = [];
  for (const road of roads) {
    for (const [i, stretch] of rockyStretches(road, options.rocky).entries()) {
      const prefix = `rock-${road.id}-${i + 1}`;
      addRoadStones(rocks, stretch, prefix, known, options);
      addRoadsideBoulders(rocks, stretch, prefix, options);
    }
  }
  return rocks;
}

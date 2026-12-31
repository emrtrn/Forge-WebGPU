// Ported from Forge WebGL engine/worldbuilder/buildings.ts @ forge-webgl-final (04b5fb23); docs/PORT_LOG.md §2.
/**
 * Building placeholders and pads, L6 (World Builder plan v0.4 §13.4, §13.5;
 * T40 placeholder, T21 pad data).
 *
 * One box per role-holding lot (a host parcel and the parcels merged into it):
 *
 * - footprint: the lot's frontage less side clearance and its depth less the
 *   land use's setback and a rear clearance, fitted into the role's footprint
 *   range (seeded inside it); a lot too small squeezes it and says so;
 * - placed `setback` behind the lot's front edge, centred on the front, with
 *   its entrance (local +Z) facing the street;
 * - height: storeys (seeded in the role's range) × storey height; an open role
 *   (`storeys [0, 0]`, a square) is a thin slab;
 * - colour: the role's `placeholderColor`, else its land use's colour.
 *
 * Each building gets a pad: the footprint plus a margin (towards the street no
 * more than the setback), starting at the mean ground height under the footprint.
 * With road sections it moves towards the role's door band as far as cut and
 * fill allow. The pad is checked against street carriageways, and
 * the footprint shrinks as far as 50% before the lot is skipped. On a bent lot
 * the rectangle can reach over the lot line: it steps back and shrinks the same
 * way to stay off the pads already placed, and overlaps one only when nothing fits.
 * A role with models (`buildingModels.ts`) shows one of them unscaled instead of
 * a box: a seeded pick among those that fit the lot, a smaller one where the box
 * would shrink, and the lot is skipped when none stays off the streets and the
 * pads already placed. Its footprint is the model's, so the pad fits it.
 * On a slope the building steps back inside its lot until a flight of steps
 * fits between the road and the pad (`entrance.ts`).
 * The pad is data; the editor's Apply Pads bakes it (decision 19). The box stands
 * `FOUNDATION` below the pad level, not on the ground: after the bake its
 * corners are at the pad level, and a box measured from the ground would move,
 * so the stage would no longer be up to date with its own pads. Before the
 * bake a box on a slope shows a gap of up to its grading on the low side.
 *
 * Pure and deterministic. Dependency-free.
 */
import { flightAt, gradedYard, STAIR_MAX_ANGLE_DEG, streetRoom, type EntranceRequest, type RoadLine } from "./entrance.ts";
import { atEntrance, modelFits, modelOrder, type BuildingModel } from "./buildingModels.ts";
import { edgeHeights, MAX_BANKED_EARTHWORK, MAX_EARTHWORK, padLevel, streetAtDoor, type DoorBand } from "./doorLevel.ts";
import { mergedPolygon, quarterRoom, REAR_CLEARANCE, SIDE_CLEARANCE } from "./landUse.ts";
import type { WorldPoint } from "./normalize.ts";
import { polygonsOverlap } from "./parcels.ts";
import type { BuildingRoleSpec, ParcelSpec } from "./regionProfile.ts";
import { corridorTest, polygonHitsCorridor } from "./streetCorridor.ts";
import { retainPad, STAIR_ANGLE_DEG, terracePad, WALL_FALLOFF, wallFootprint, type PadFrame } from "./terraces.ts";
import type { LandUse } from "./vocabulary.ts";

/** Placeholder colour per land use (§13.4 table); a fork's profile overrides per role. */
export const LAND_USE_COLORS: Record<LandUse, string> = {
  residential: "#f2b880",
  commercial: "#3f7fd6",
  civic: "#8e5cc8",
  industrial: "#8a8f96",
  agricultural: "#e6c83c",
  open: "#9fd67f",
  transport: "#4a4f57",
};

/** Pad extends this far beyond the footprint, metres. */
export const PAD_MARGIN = 1.5;
/** Pad blends into the terrain over this distance beyond its margin, metres. */
export const PAD_FALLOFF = 4;
/** The box reaches this far below its pad level, metres. */
export const FOUNDATION = 0.5;
/** Thickness of an open role's slab, metres. */
export const SLAB_HEIGHT = 0.2;
/** Width of the opening at a lot's street entrance, metres (an open lot's is wider). */
export const ENTRANCE_WIDTH = 3;
export const OPEN_ENTRANCE_WIDTH = 6;
/** A street farther than this past the setback is not the one the lot fronts, metres. */
export const STREET_REACH = 10;
/** A building steps back by this much per try to make room for its steps, metres. */
const STEP_BACK = 0.5;
/** Kept between a pad and one placed before it, metres. */
const PAD_GAP = 0.5;
/** Footprint when the profile does not describe the role, metres. */
const DEFAULT_FOOTPRINT = { width: [8, 12] as [number, number], depth: [8, 11] as [number, number] };

export interface BuildingRequest {
  /** The lot: host first, then the parcels merged into it, in street order. */
  lot: ReadonlyArray<{ polygon: readonly WorldPoint[]; quarter?: string }>;
  landUse: LandUse;
  spec: BuildingRoleSpec | undefined;
  parcel: ParcelSpec | undefined;
  corridors?: readonly RoadLine[];
  /** Pads already placed. */
  taken?: ReadonlyArray<readonly WorldPoint[]>;
  /** The ground once the roads are baked (`roadGround`); with it, entrances are fitted to the street. */
  roadGround?: (x: number, z: number) => number | null;
  doorLevel?: DoorBand;
  previousPad?: PlannedBuilding["pad"];
  /** `wallBlend` of the terrain. */
  blend?: number;
  /** The pad runs into the ground by a soft bank (PSL.12), so its level is not held back for a wall. */
  banked?: boolean;
  /** A retaining wall beside the pad may not stand on a road either. */
  wallsOffRoads?: boolean;
  random: () => number;
  sampleHeight: (x: number, z: number) => number | null;
  /** The role's models; `pick` is 0..1, `avoid` the models next door (`modelOrder`). */
  models?: { list: readonly BuildingModel[]; pick: number; avoid?: readonly string[] };
}

export interface PlannedBuilding {
  /** The model that stands here, `width` × `depth` is its footprint; absent: a box. */
  model?: BuildingModel;
  center: WorldPoint;
  /** Yaw in degrees: local +Z (the entrance) faces the street. */
  yawDeg: number;
  width: number;
  depth: number;
  /** Height above the pad, metres (slab thickness for open roles). */
  height: number;
  storeys: number;
  /** Bottom of the box: `FOUNDATION` below the pad. */
  base: number;
  color: string;
  pad: { polygon: WorldPoint[]; height: number };
  /** The pad rectangle (`front` towards the street). */
  frame: PadFrame;
  /** On the pad's street edge, in front of the model's main entrance; in its middle for a box. */
  entrance: WorldPoint;
  /** The way to the realised street in front; absent when there is none. `level` is the planned one. */
  approach?: EntranceRequest;
  /** Edges of the pad a neighbour in the same row adjoins (`shopRow.ts`). */
  joined?: readonly number[];
  /** Largest height the pad cuts or fills at a footprint corner, metres. */
  grading: number;
  /** The lot or corridor clearance forces a footprint below the role's minimum, or no model fits the lot. */
  squeezed: boolean;
}

export function lotFrame(lot: BuildingRequest["lot"]) {
  const outline = mergedPolygon(lot) ?? [...lot[0]!.polygon];
  if (outline.length < 4 || outline.length % 2 !== 0) return null;
  const half = outline.length / 2;
  const front = outline.slice(0, half);
  const back = outline.slice(half).reverse();
  const frontage = polylineLength(front);
  const mid = alongAt(front, frontage / 2);
  const backMid = alongAt(back, polylineLength(back) / 2);
  // Inward: across the street-side tangent, towards the back edge.
  let inward: WorldPoint = [-mid.tangent[1], mid.tangent[0]];
  if (dot(inward, [backMid.point[0] - mid.point[0], backMid.point[1] - mid.point[1]]) < 0) inward = [-inward[0], -inward[1]];
  const lotDepth = Math.min(distance(front[0]!, back[0]!), distance(front[half - 1]!, back[half - 1]!));
  return { frontage: lot[0]!.quarter === undefined ? frontage : quarterRoom(frontage, polylineLength(back), lotDepth), mid, inward, lotDepth };
}

export function planBuilding(request: BuildingRequest): PlannedBuilding | null {
  const frame = lotFrame(request.lot);
  if (!frame) return null;
  const { frontage, mid, inward, lotDepth } = frame;
  const { corridors, roadGround, blend = WALL_FALLOFF, taken = [], doorLevel, previousPad } = request;
  const outward: WorldPoint = [-inward[0], -inward[1]];

  const footprint = request.spec?.footprint ?? DEFAULT_FOOTPRINT;
  const setback = request.parcel?.setback ?? 0;
  const roomWidth = frontage - 2 * SIDE_CLEARANCE;
  const roomDepth = lotDepth - setback - REAR_CLEARANCE;
  const width = fit(footprint.width, roomWidth, request.random);
  const depth = fit(footprint.depth, roomDepth, request.random);
  if (width <= 0 || depth <= 0) return null;
  const lotSqueezed = roomWidth < footprint.width[0] || roomDepth < footprint.depth[0];

  const [low, high] = request.spec?.storeys ?? [1, 1];
  const drawn = low + Math.floor(request.random() * (high - low + 1));
  // The random stream above is drawn for a model too, so the other lots' boxes do not depend on it.
  const { models } = request;
  const storeys = models ? Math.max(1, drawn) : drawn;
  const height = storeys === 0 ? SLAB_HEIGHT : storeys * (request.spec?.storeyHeight ?? 3);

  // Entrance (+Z) faces the street, i.e. against `inward`.
  const yawDeg = (Math.atan2(-inward[0], -inward[1]) * 180) / Math.PI;
  const frontMargin = Math.min(PAD_MARGIN, setback);

  const buildable = { width: roomWidth, depth: roomDepth };
  /** Footprints to try, best first: smaller models, or the box shrunk. */
  const sizes: Size[] = models
    ? modelOrder(models.list, buildable, models.pick, models.avoid).map((model) => ({ width: model.width, depth: model.depth, squeezed: !modelFits(model, buildable), model }))
    : [1, 0.9, 0.8, 0.7, 0.6, 0.5].map((scale) => ({
      width: width * scale, depth: depth * scale,
      squeezed: lotSqueezed || (scale < 1 && (width * scale < footprint.width[0] || depth * scale < footprint.depth[0])),
    }));

  function atSize({ width: scaledWidth, depth: scaledDepth, squeezed, model }: Size, gap = 0, margin = 0, steppedRoom?: number): PlannedBuilding | null {
    const center: WorldPoint = [
      mid.point[0] + inward[0] * (setback + gap + margin + scaledDepth / 2),
      mid.point[1] + inward[1] * (setback + gap + margin + scaledDepth / 2),
    ];
    // The quarter points sit at the pad level after baking, even when the corners blend into the falloff.
    const probes = rectangle(center, mid.tangent, inward, scaledWidth / 4, scaledDepth / 4, scaledDepth / 4).map(([x, z]) => request.sampleHeight(x, z));
    const corners = rectangle(center, mid.tangent, inward, scaledWidth / 2, scaledDepth / 2, scaledDepth / 2).map(([x, z]) => request.sampleHeight(x, z));
    if (probes.some((ground) => ground === null) || corners.some((ground) => ground === null)) return null;
    const mean = round((probes as number[]).reduce((sum, value) => sum + value, 0) / probes.length, 2);
    const halfAlong = scaledWidth / 2 + PAD_MARGIN;
    const padFront = scaledDepth / 2 + frontMargin + margin;
    const padBack = scaledDepth / 2 + PAD_MARGIN;
    const polygon = rectangle(center, mid.tangent, inward, halfAlong, padFront, padBack)
      .map(([x, z]): WorldPoint => [round(x, 3), round(z, 3)]);
    const entrance = atEntrance([center[0] - inward[0] * padFront, center[1] - inward[1] * padFront], outward, model, halfAlong - ENTRANCE_WIDTH / 2)
      .map((value) => round(value, 3)) as WorldPoint;
    const room = steppedRoom ?? (corridors && roadGround ? streetRoom(polygon[0]!, polygon[1]!, outward, corridors, setback + STREET_REACH) : null);
    let padHeight = mean;
    if (room !== null && roadGround && doorLevel) {
      const street = streetAtDoor({ at: entrance, outward, room, ground: roadGround });
      if (previousPad && JSON.stringify(previousPad.polygon) === JSON.stringify(polygon)) padHeight = previousPad.height;
      else if (street !== null) padHeight = padLevel(mean, street, doorLevel, edgeHeights(polygon, request.sampleHeight),
        request.banked && storeys > 0 ? MAX_BANKED_EARTHWORK : MAX_EARTHWORK);
    }
    const grading = Math.max(...(corners as number[]).map((value) => Math.abs(value - padHeight)));
    const padFrame = { center, along: mid.tangent, inward, halfAlong, front: padFront, back: padBack };
    // An open lot is entered on its first terrace.
    const terrace = room !== null && storeys === 0 ? terracePad(padFrame, request.sampleHeight)?.terraces[0] : undefined;
    return {
      ...(model ? { model } : {}),
      center,
      yawDeg,
      width: scaledWidth,
      depth: scaledDepth,
      height,
      storeys,
      base: round(padHeight - FOUNDATION, doorLevel && room !== null ? 3 : 2),
      color: request.spec?.placeholderColor ?? LAND_USE_COLORS[request.landUse],
      pad: { polygon, height: padHeight },
      frame: padFrame,
      entrance,
      grading: round(grading, 2),
      squeezed,
      ...(room === null ? {} : { approach: {
        at: entrance, outward, level: terrace?.level ?? padHeight, room, blend, ground: roadGround!,
        width: storeys === 0 ? OPEN_ENTRANCE_WIDTH : ENTRANCE_WIDTH,
        inside: terrace ? distance(terrace.polygon[0]!, terrace.polygon[3]!) : frontMargin + margin,
      } }),
    };
  }

  const building = atSize(sizes[0]!);
  if (!corridors || (!building && !models)) return building;
  const hitsStreet = corridorTest(corridors);
  const onStreet = ({ pad }: PlannedBuilding): boolean => hitsStreet(pad.polygon);
  const onPad = ({ frame: { center, halfAlong, front, back } }: PlannedBuilding): boolean => taken.some((pad) =>
    polygonsOverlap(rectangle(center, mid.tangent, inward, halfAlong + PAD_GAP, front + PAD_GAP, back + PAD_GAP), pad));
  const wallOnStreet = ({ pad, approach }: PlannedBuilding): boolean => {
    if ((request.landUse === "open" && storeys === 0 && approach) || !request.wallsOffRoads || (request.banked && storeys > 0) || !roadGround || !polygonHitsCorridor(pad.polygon, corridors, WALL_FALLOFF)) return false;
    return retainPad(pad.polygon, pad.height, roadGround, [], [], blend).walls.some((wall) => hitsStreet(wallFootprint(wall)));
  };
  // Baking can make an earlier step fit. Reconstruct the old step from the rear edge
  // and try both ways of distributing it between the gap and the front margin.
  if (previousPad?.polygon.length === 4 && doorLevel) {
    const rear = previousPad.polygon[2]!;
    for (const size of sizes) {
      const plain = size === sizes[0] ? building : atSize(size);
      if (!plain?.approach) continue;
      const [x, z] = plain.pad.polygon[2]!;
      const back = Math.round(dot([rear[0] - x, rear[1] - z], inward) / STEP_BACK) * STEP_BACK;
      if (back < 0 || back > Math.max(0, roomDepth - size.depth)) continue;
      const { room } = plain.approach;
      for (const gap of [back, Math.min(back, Math.max(0, blend - room))]) {
        const saved = back === 0 ? plain : atSize(size, gap, back - gap, room + gap);
        if (saved && JSON.stringify(saved.pad.polygon) === JSON.stringify(previousPad.polygon)
          && !onStreet(saved) && !(models && onPad(saved))) return saved;
      }
    }
  }
  const search = (blocked: (candidate: PlannedBuilding) => boolean): PlannedBuilding | null => {
    let fallback: PlannedBuilding | null = null;
    for (const size of sizes) {
      const plain = size === sizes[0] ? building : atSize(size);
      if (!plain) continue;
      if (!plain.approach) {
        if (!blocked(plain)) return fallback ?? plain;
        continue;
      }
      // The square fits its own apron. A house flight fitted to today's ground would move it after baking.
      if (request.wallsOffRoads && request.landUse === "open" && storeys === 0) {
        const spare = Math.max(0, lotDepth - setback - REAR_CLEARANCE - plain.depth);
        for (let gap = 0; gap <= spare; gap += STEP_BACK) {
          const candidate = gap ? atSize(size, gap) : plain;
          if (!candidate?.approach || blocked(candidate)) continue;
          fallback ??= candidate;
          // Leave a landing even on a level street. A square uses the whole pad up to its front.
          if (candidate.approach.room >= PAD_MARGIN) return candidate;
        }
        continue;
      }
      const { room } = plain.approach;
      const spare = Math.max(0, lotDepth - setback - REAR_CLEARANCE - plain.depth);
      for (const angle of [STAIR_ANGLE_DEG, STAIR_MAX_ANGLE_DEG]) {
        let down = false;
        for (let back = 0; back <= spare; back += STEP_BACK) {
          // A street above the pad needs only the pad's blend outside; the rest of the flight lies in its front margin.
          const gap = down ? Math.min(back, Math.max(0, blend - room)) : back;
          const candidate = back === 0 ? plain : atSize(size, gap, back - gap, room + gap);
          if (!candidate || blocked(candidate)) continue;
          const flight = flightAt(request.banked && storeys > 0 ? gradedYard(candidate.approach!) : candidate.approach!, angle);
          if (flight.fits) return candidate;
          fallback ??= candidate;
          down = flight.down;
        }
      }
    }
    return fallback;
  };
  return (request.wallsOffRoads ? search((candidate) => onStreet(candidate) || onPad(candidate) || wallOnStreet(candidate)) : null)
    ?? (taken.length > 0 ? search((candidate) => onStreet(candidate) || onPad(candidate)) : null)
    // A box may overlap a pad when nothing else fits; a model never does.
    ?? (models && taken.length > 0 ? null : search(onStreet));
}

interface Size {
  width: number;
  depth: number;
  squeezed: boolean;
  model?: BuildingModel;
}

/** A neighbour may force a new common level after the footprint is fixed. */
export function setSharedLevel(building: PlannedBuilding, level: number, sample: BuildingRequest["sampleHeight"]): void {
  const { center, width, depth, frame, approach } = building;
  const corners = rectangle(center, frame.along, frame.inward, width / 2, depth / 2, depth / 2);
  building.pad.height = level;
  building.base = round(level - FOUNDATION, 3);
  building.grading = round(Math.max(...corners.map(([x, z]) => Math.abs((sample(x, z) ?? level) - level))), 2);
  if (approach) approach.level = level;
}

/** A size in `range`, seeded, no larger than `room`; `room` itself when the range does not fit. */
function fit(range: [number, number], room: number, random: () => number): number {
  const draw = range[0] + (range[1] - range[0]) * random();
  return round(Math.min(draw, room), 2);
}

/** Corners from front-left around `center`: `front` towards the street, `back` away from it. */
function rectangle(center: WorldPoint, along: WorldPoint, inward: WorldPoint, halfAlong: number, front: number, back: number): WorldPoint[] {
  const at = (a: number, b: number): WorldPoint => [
    center[0] + along[0] * a + inward[0] * b,
    center[1] + along[1] * a + inward[1] * b,
  ];
  return [at(-halfAlong, -front), at(halfAlong, -front), at(halfAlong, back), at(-halfAlong, back)];
}

function alongAt(points: readonly WorldPoint[], s: number): { point: WorldPoint; tangent: WorldPoint } {
  let remaining = s;
  for (let index = 1; index < points.length; index += 1) {
    const a = points[index - 1]!;
    const b = points[index]!;
    const span = distance(a, b);
    if (remaining <= span || index === points.length - 1) {
      const t = span === 0 ? 0 : Math.min(1, remaining / span);
      const length = span || 1;
      return { point: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], tangent: [(b[0] - a[0]) / length, (b[1] - a[1]) / length] };
    }
    remaining -= span;
  }
  return { point: points[0]!, tangent: [1, 0] };
}

function polylineLength(points: readonly WorldPoint[]): number {
  let length = 0;
  for (let index = 1; index < points.length; index += 1) length += distance(points[index - 1]!, points[index]!);
  return length;
}

function dot(a: WorldPoint, b: WorldPoint): number {
  return a[0] * b[0] + a[1] * b[1];
}

function distance(a: WorldPoint, b: WorldPoint): number {
  return Math.hypot(b[0] - a[0], b[1] - a[1]);
}

function round(value: number, digits: number): number {
  return Number(value.toFixed(digits));
}

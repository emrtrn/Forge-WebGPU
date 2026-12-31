/**
 * An attached row (settlement plan PSL.13): the buildings of a role with `attached` stand wall to wall along the whole
 * front of its lot, as a market street does. The fronts follow the street as straight facets that share their
 * corners, each floor is level with the sidewalk at its own door, and one passage leads to the ground behind.
 *
 * A model stands beside its neighbours with its blind walls; one with a door on its right or left (a corner building,
 * `ModelFootprint.open`) only where nothing adjoins: at an end of the row or at the passage. Each pad ends where the
 * next one begins, on the line that halves the bend between two fronts, so two levels meet under the party wall.
 * Pure and deterministic.
 */
import { atEntrance, type BuildingModel } from "./buildingModels.ts";
import { ENTRANCE_WIDTH, FOUNDATION, LAND_USE_COLORS, lotFrame, PAD_MARGIN, STREET_REACH, type BuildingRequest, type PlannedBuilding } from "./buildings.ts";
import { edgeHeights, MAX_BANKED_EARTHWORK, padLevel, streetAtDoor } from "./doorLevel.ts";
import { streetRoom } from "./entrance.ts";
import { mergedPolygon, SIDE_CLEARANCE } from "./landUse.ts";
import { round, type WorldPoint } from "./normalize.ts";
import { mulberry32, polygonsOverlap } from "./parcels.ts";
import type { BuildingRoleSpec } from "./regionProfile.ts";
import { corridorTest } from "./streetCorridor.ts";

/** Between two buildings, to the ground behind the row, metres. */
export const PASSAGE_WIDTH = 3;
/** A row with a passage has at least this front, metres. */
const PASSAGE_FROM = 34;
/** The ground under a passage lies this far below its paving's lower side, metres. */
const PASSAGE_BED = 0.15;
/** Seeded rows drawn; the one that fills its front best stands. */
const TRIES = 160;

export interface RowRequest extends Pick<BuildingRequest, "lot" | "landUse" | "spec" | "parcel" | "corridors" | "taken" | "roadGround" | "doorLevel" | "blend" | "sampleHeight"> {
  models?: readonly BuildingModel[];
  seed: number;
  /** The level of a pad with this outline in the last run. */
  previous?: (polygon: readonly WorldPoint[]) => number | undefined;
}

export interface PlannedRow {
  /** From left to right as seen from the street. */
  buildings: PlannedBuilding[];
  passages: RowPassage[];
}

/** Paved ground between two buildings, from the left one's level to the right one's. */
export interface RowPassage {
  /** A little below both: a terrain cell is as wide as the passage, and the paving has to cover it. */
  pad: PlannedBuilding["pad"];
  inward: WorldPoint;
  /** Of the building on its left and on its right. */
  levels: [number, number];
}

/** One building the row may hold. `open`: the side nothing may adjoin. */
interface Kind { width: number; depth: number; storeys: number; open?: BuildingModel["open"]; model?: BuildingModel }
type Piece = Kind | "passage";

/** Id of the pad under the n-th passage of a lot; its paving's ids begin with it. */
export const passageId = (lot: string, n: number): string => `${lot}-passage-${n}`;
export const isPassage = (pad: string): boolean => /-passage-\d+$/.test(pad);

const widthOf = (piece: Piece): number => (piece === "passage" ? PASSAGE_WIDTH : piece.width);

/** Boxes of one to so many storeys, the taller the wider, where the role has no models. */
function boxes(spec: BuildingRoleSpec | undefined): Kind[] {
  const [low, high] = spec?.storeys ?? [1, 3], [shallow, deep] = spec?.footprint.depth ?? [8, 10];
  return Array.from({ length: Math.max(1, high - Math.max(1, low) + 1) }, (_, i): Kind => {
    const storeys = Math.max(1, low) + i;
    return { width: 3.5 + 2 * storeys, depth: high > low ? shallow + (deep - shallow) * i / Math.max(1, high - low) : deep, storeys };
  });
}

/** The pieces of a row at most `room` long: no kind beside itself, all of them about as often, little front left over. */
export function rowPieces(kinds: readonly Kind[], room: number, seed: number): Piece[] {
  const random = mulberry32(seed), inner = kinds.filter(({ open }) => open === undefined);
  const least = Math.min(...inner.map(({ width }) => width)), passage = room >= PASSAGE_FROM;
  let best: Piece[] = [], bestScore = Infinity;
  if (inner.length === 0) return best;
  for (let attempt = 0; attempt < TRIES; attempt += 1) {
    const split = passage ? room * (0.35 + 0.3 * random()) : Infinity;
    const pieces: Piece[] = [], counts = new Map<Kind, number>();
    let used = 0, crossed = !passage;
    /** Closes a stretch: a corner building at its right end, where one fits. */
    const close = (): void => {
      const corner = kinds.filter(({ open, width }) => open === "right" && used + width <= room);
      const kind = corner[Math.floor(random() * corner.length)];
      if (kind) { pieces.push(kind); used += kind.width; }
    };
    const corners = kinds.filter(({ open }) => open === "right").map(({ width }) => width), kept = corners.length ? Math.min(...corners) : 0;
    for (;;) {
      if (!crossed && used + kept >= split) {
        close();
        pieces.push("passage");
        used += PASSAGE_WIDTH;
        crossed = true;
      }
      const last = pieces.at(-1), before = pieces.at(-2);
      const fitting = inner.filter((kind) => kind !== last && used + kind.width + kept <= room);
      // Two apart the same again reads as a pattern.
      const fresh = fitting.filter((kind) => kind !== before), pool = fresh.length ? fresh : fitting;
      const kind = pool[Math.floor(random() * pool.length)];
      if (!kind) {
        if (inner.length === 1 && last !== "passage" && used + least + kept <= room) { pieces.push(inner[0]!); used += least; continue; }
        break;
      }
      pieces.push(kind);
      used += kind.width;
      counts.set(kind, (counts.get(kind) ?? 0) + 1);
    }
    close();
    if (!crossed || used > room || pieces.at(-1) === "passage") continue;
    const shares = inner.map((kind) => counts.get(kind) ?? 0);
    const score = room - used + 1.5 * (Math.max(...shares) - Math.min(...shares));
    if (score < bestScore) { best = pieces; bestScore = score; }
  }
  return best;
}

export function planRow(request: RowRequest): PlannedRow {
  const { lot, spec, landUse, corridors, roadGround, doorLevel, taken = [], sampleHeight, blend } = request;
  const outline = mergedPolygon(lot), whole = outline && lotFrame(lot);
  if (!outline || !whole) return { buildings: [], passages: [] };
  const setback = request.parcel?.setback ?? 0, frontMargin = Math.min(PAD_MARGIN, setback);
  // From left to right as seen from the street: along a building's local +X.
  let front = outline.slice(0, outline.length / 2);
  if (whole.mid.tangent[0] * -whole.inward[1] + whole.mid.tangent[1] * whole.inward[0] < 0) front = [...front].reverse();
  const length = front.slice(1).reduce((sum, point, i) => sum + distance(front[i]!, point), 0);
  const kinds: Kind[] = request.models?.length ? request.models.map((model) => ({
    width: model.width, depth: model.depth, storeys: Math.max(1, spec?.storeys[1] ?? 1), model, ...(model.open ? { open: model.open } : {}),
  })) : boxes(spec);
  const room = Math.min(length - 2 * SIDE_CLEARANCE, spec?.footprint.width[1] ?? Infinity);
  const pieces = rowPieces(kinds, room, request.seed);
  const total = pieces.reduce((sum, piece) => sum + widthOf(piece), 0);

  // Every front is a chord of the lot's line, so two neighbours share a corner whatever the bend.
  const at: WorldPoint[] = [along(front, (length - total) / 2)];
  for (const piece of pieces) {
    const next = chord(front, at.at(-1)!, widthOf(piece));
    if (!next) break;
    at.push(next);
  }
  const placed = at.slice(1).map((b, i) => {
    const a = at[i]!, span = distance(a, b), x: WorldPoint = [(b[0] - a[0]) / span, (b[1] - a[1]) / span];
    return { piece: pieces[i]!, a, b, along: x, inward: [x[1], -x[0]] as WorldPoint };
  });
  const hitsStreet = corridors ? corridorTest(corridors) : () => false;
  const stands = placed.map(() => true);
  /** A pad's outline: to the halving line at a neighbour, `PAD_MARGIN` past a free end. */
  const padOf = (i: number): WorldPoint[] => {
    const { piece, a, b, along: x, inward } = placed[i]!;
    const depth = (piece === "passage" ? Math.max(...[i - 1, i + 1].map((k) => { const other = placed[k]?.piece; return other && other !== "passage" ? other.depth : 0; })) : piece.depth) + setback;
    const corner = (point: WorldPoint, k: number, s: number, d: number): WorldPoint => {
      const other = stands[k] ? placed[k] : undefined;
      if (!other) return [point[0] + x[0] * s * PAD_MARGIN + inward[0] * d, point[1] + x[1] * s * PAD_MARGIN + inward[1] * d];
      const sum: WorldPoint = [inward[0] + other.inward[0], inward[1] + other.inward[1]], share = d / (sum[0] * inward[0] + sum[1] * inward[1]);
      return [point[0] + sum[0] * share, point[1] + sum[1] * share];
    };
    const near = setback - frontMargin, far = depth + PAD_MARGIN;
    return [corner(a, i - 1, -1, near), corner(b, i + 1, 1, near), corner(b, i + 1, 1, far), corner(a, i - 1, -1, far)].map(([px, pz]) => [round(px), round(pz)]);
  };
  // What stands in the way of one building leaves a gap there; a passage needs a building on both sides.
  for (let i = 0; i < placed.length; i += 1) {
    const polygon = padOf(i);
    if (hitsStreet(polygon) || taken.some((other) => polygonsOverlap(polygon, other)) || polygon.some(([x, z]) => sampleHeight(x, z) === null)) stands[i] = false;
  }
  placed.forEach(({ piece }, i) => { if (piece === "passage" && !(stands[i - 1] && stands[i + 1])) stands[i] = false; });

  const row: PlannedRow = { buildings: [], passages: [] }, levels = new Map<number, number>();
  placed.forEach(({ piece, a, b, along: x, inward }, i) => {
    if (!stands[i] || piece === "passage") return;
    const outward: WorldPoint = [-inward[0], -inward[1]], polygon = padOf(i), middle: WorldPoint = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    const { model } = piece, near = setback - frontMargin;
    const entrance = atEntrance([middle[0] + inward[0] * near, middle[1] + inward[1] * near], outward, model, widthOf(piece) / 2).map(round) as WorldPoint;
    const reach = corridors && roadGround ? streetRoom(polygon[0]!, polygon[1]!, outward, corridors, setback + STREET_REACH) : null;
    const heights = edgeHeights(polygon, sampleHeight), mean = round(heights.reduce((sum, y) => sum + y, 0) / heights.length);
    const street = reach === null ? null : streetAtDoor({ at: entrance, outward, room: reach, ground: roadGround! });
    const level = request.previous?.(polygon) ?? (street === null || !doorLevel ? mean : padLevel(mean, street, doorLevel, heights, MAX_BANKED_EARTHWORK));
    const { depth } = piece;
    const center: WorldPoint = [middle[0] + inward[0] * (setback + depth / 2), middle[1] + inward[1] * (setback + depth / 2)];
    const frame = { center, along: x, inward, halfAlong: widthOf(piece) / 2, front: depth / 2 + frontMargin, back: depth / 2 + PAD_MARGIN };
    levels.set(i, level);
    row.buildings.push({
      ...(model ? { model } : {}), center, yawDeg: (Math.atan2(outward[0], outward[1]) * 180) / Math.PI,
      width: piece.width, depth, height: piece.storeys * (spec?.storeyHeight ?? 3), storeys: piece.storeys,
      base: round(level - FOUNDATION), color: spec?.placeholderColor ?? LAND_USE_COLORS[landUse],
      pad: { polygon, height: level }, frame, entrance, grading: Number(Math.max(...heights.map((y) => Math.abs(y - level))).toFixed(2)), squeezed: false,
      // Edges of the pad: 1 is the right one, 3 the left.
      joined: [...(stands[i + 1] ? [1] : []), ...(stands[i - 1] ? [3] : [])],
      ...(reach === null ? {} : { approach: { at: entrance, outward, level, room: reach, blend: blend ?? 0, ground: roadGround!, width: Math.min(ENTRANCE_WIDTH, piece.width - 1), inside: frontMargin } }),
    });
  });
  placed.forEach(({ piece, inward }, i) => {
    if (!stands[i] || piece !== "passage") return;
    const sides: [number, number] = [levels.get(i - 1)!, levels.get(i + 1)!];
    row.passages.push({ pad: { polygon: padOf(i), height: round(Math.min(...sides) - PASSAGE_BED) }, inward, levels: sides });
  });
  return row;
}

const distance = (a: WorldPoint, b: WorldPoint): number => Math.hypot(b[0] - a[0], b[1] - a[1]);

function along(points: readonly WorldPoint[], s: number): WorldPoint {
  let left = Math.max(0, s);
  for (let i = 1; i < points.length; i += 1) {
    const [a, b] = [points[i - 1]!, points[i]!], span = distance(a, b);
    if (left <= span) return [a[0] + (b[0] - a[0]) * left / span, a[1] + (b[1] - a[1]) * left / span];
    left -= span;
  }
  return points.at(-1)!;
}

/** The next point of the line `reach` metres from `from`, a point on it; null past its end. */
function chord(points: readonly WorldPoint[], from: WorldPoint, reach: number): WorldPoint | null {
  let started = false;
  for (let i = 1; i < points.length; i += 1) {
    const [a, b] = [points[i - 1]!, points[i]!], span = distance(a, b);
    if (span < 1e-6) continue;
    const x: WorldPoint = [(b[0] - a[0]) / span, (b[1] - a[1]) / span], rel: WorldPoint = [from[0] - a[0], from[1] - a[1]];
    const s = rel[0] * x[0] + rel[1] * x[1], off = Math.abs(rel[0] * x[1] - rel[1] * x[0]);
    if (!started && !(off < 1e-3 && s > -1e-3 && s < span + 1e-3)) continue;
    started = true;
    const t = s + Math.sqrt(Math.max(0, reach * reach - off * off));
    if (off <= reach && t <= span + 1e-6) return [a[0] + x[0] * t, a[1] + x[1] * t];
  }
  return null;
}

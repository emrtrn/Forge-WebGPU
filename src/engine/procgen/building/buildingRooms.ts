// PB6: the rooms behind a building's windows. A wall's bays are shared out into
// rooms once, for all its storeys: a kitchen stands over a kitchen, as the pipes
// and the bearing walls of a real block have it. The shader varies the storeys
// (`render/materials/interiorWindow.ts`): colours, furniture, curtains, light.
// The four corners of a pane survive welding because the part and window id are
// in the vertex key. This works after mirroring, independently of the
// orientation, crop and flip of the existing trim UVs.
import { BUILDING_PARTS, TRIM, type BuildingSlotMesh, type Pair, type Rect } from "./buildingKit.ts";

/** Who lives behind the glass: decides the light's hours and whether curtains close. */
export const INTERIOR_USES = ["home", "shop", "work", "stair"] as const;
export type InteriorUse = (typeof INTERIOR_USES)[number];

/** A kind of room, drawn in one to four neighbouring rows of the interior atlas; a room takes one of them. */
export interface InteriorRoom {
  readonly name: string;
  readonly row: number;
  readonly rows: number;
  readonly use: InteriorUse;
  /** Drawn for a room of about 7.5 m instead of 5.25 m. */
  readonly wide: boolean;
}

/** A room of the plan between two places on its wall. */
export interface PlanRoom { readonly u0: number; readonly u1: number; readonly kind: InteriorRoom }

export interface RoomOpening {
  readonly rect: Rect;
  readonly floor: number;
  readonly height: number;
  /** Openings with the same `room` and `floor` look into one box. */
  readonly room: PlanRoom;
}

export const INTERIOR_ROWS = 32;
/** Length unit of a room's box in the vertex data, metres, and the most it can hold. */
const UNIT = 0.05, WIDEST = 255, HIGHEST = 127;
/** Unit of a pane's width, which sets how many folds its curtain has. */
const PANE = 0.2;

/**
 * Shares a wall's bays out into rooms of at most `most` bays. The kinds follow
 * each other from the staircase outwards, so the flats on its two sides mirror
 * each other; without one they start at the left. `turn` is the first kind.
 */
export function planRooms(
  bays: ReadonlyArray<{ readonly u: number }>, pitch: number, half: number, stairBay: number,
  kinds: readonly InteriorRoom[], stair: InteriorRoom | null, most: number, turn = 0,
): PlanRoom[] {
  const rooms: PlanRoom[] = [], edge = (i: number): number => (i <= 0 ? -half : i >= bays.length ? half : bays[i]!.u - pitch / 2);
  const share = (from: number, to: number, outwards: -1 | 1): void => {
    const length = to - from, count = Math.ceil(length / Math.max(1, most));
    if (kinds.length) for (let i = 0; i < count; i += 1) {
      const a = Math.round(length * i / count), b = Math.round(length * (i + 1) / count);
      const [lo, hi] = outwards > 0 ? [from + a, from + b] : [to - b, to - a];
      rooms.push({ u0: edge(lo), u1: edge(hi), kind: kinds[(turn + i) % kinds.length]! });
    }
  };
  if (stairBay < 0 || stairBay >= bays.length) share(0, bays.length, 1);
  else {
    share(0, stairBay, -1);
    share(stairBay + 1, bays.length, 1);
    if (stair) rooms.push({ u0: bays[stairBay]!.u - pitch / 2, u1: bays[stairBay]!.u + pitch / 2, kind: stair });
  }
  return rooms.sort((a, b) => a.u0 - b.u0);
}

/** The plan's room at `u`; storeys that jut out have other bays, the plan stays. */
export const roomAt = (rooms: readonly PlanRoom[], u: number): PlanRoom | undefined => rooms.find(({ u0, u1 }) => u >= u0 - 1e-6 && u <= u1 + 1e-6);

/** Per vertex: metres from the room's left and floor; the kind, width and height
 * in one integer; the room's number, pane width, pane, use and `wide` in another. The signs of
 * the last two encode pane U and V at the vertex; decode before interpolation.
 * Zero data means ordinary trim.
 */
export function withRooms(slot: BuildingSlotMesh, openings: ReadonlyMap<number, RoomOpening>, mirror: boolean): BuildingSlotMesh {
  if (slot.slot !== TRIM || !openings.size) return slot;
  const { parts, mesh: { positions, normals } } = slot;
  const panes = new Map<number, number[]>();
  for (let i = 0; i * 2 < parts.length; i++) {
    const id = parts[2 * i + 1]!, opening = openings.get(id);
    if (parts[2 * i] !== BUILDING_PARTS.glass || !opening) continue;
    // The glass of a closed-in balcony carries its door's number.
    const y = positions[3 * i + 1]!;
    if (Math.abs(y - opening.rect[2]) > 1e-3 && Math.abs(y - opening.rect[3]) > 1e-3) continue;
    const pane = panes.get(id) ?? [];
    pane.push(i);
    panes.set(id, pane);
  }
  if (!panes.size) return slot;
  const rooms = new Float32Array(parts.length * 2), boxes = new Map<PlanRoom, Map<number, number[]>>();
  for (const id of [...panes.keys()].sort((a, b) => a - b)) {
    const { room, floor } = openings.get(id)!, storeys = boxes.get(room) ?? new Map<number, number[]>();
    storeys.set(floor, [...storeys.get(floor) ?? [], id]);
    boxes.set(room, storeys);
  }
  let number = 0;
  for (const [room, storeys] of boxes) for (const [floor, ids] of storeys) {
    number += 1;
    const rects = ids.map((id) => openings.get(id)!.rect), { kind } = room;
    const [left, right]: Pair = [Math.min(room.u0, ...rects.map((rect) => rect[0] - 0.1)), Math.max(room.u1, ...rects.map((rect) => rect[1] + 0.1))];
    // A strip of stair glass passes several storeys; the shader repeats the box.
    const height = kind.use === "stair" ? openings.get(ids[0]!)!.height : Math.max(openings.get(ids[0]!)!.height, ...rects.map((rect) => rect[3] - floor + 0.1));
    const w = Math.min(WIDEST, Math.ceil((right - left) / UNIT)), h = Math.min(HIGHEST, Math.round(height / UNIT));
    const size = ((kind.row * 4 + Math.max(1, Math.min(4, kind.rows)) - 1) * 256 + w) * 128 + h;
    ids.forEach((id, order) => {
      const pane = panes.get(id)!, [u0, u1, y0, y1] = openings.get(id)!.rect;
      const along = (i: number): number => positions[i * 3]! * normals[i * 3 + 2]! - positions[i * 3 + 2]! * normals[i * 3]!;
      const low = Math.min(...pane.map(along));
      const key = (number * 16 + Math.max(1, Math.min(15, Math.round((u1 - u0) / PANE)))) * 32 + Math.min(3, order) * 8 + INTERIOR_USES.indexOf(kind.use) * 2 + (kind.wide ? 1 : 0);
      for (const i of pane) {
        const u = along(i) - low, y = positions[3 * i + 1]!;
        rooms[4 * i] = (mirror ? right - u1 : u0 - left) + u;
        rooms[4 * i + 1] = y - floor;
        rooms[4 * i + 2] = u > (u1 - u0) / 2 ? size : -size;
        rooms[4 * i + 3] = y > (y0 + y1) / 2 ? key : -key;
      }
    });
  }
  return { ...slot, rooms };
}

/** What `withRooms` wrote at a vertex. */
export function decodeRoom(rooms: ArrayLike<number>, i: number): { x: number; y: number; row: number; rows: number; width: number; height: number; room: number; paneWidth: number; pane: number; use: InteriorUse; wide: boolean; corner: Pair } | null {
  const [x, y, z, w] = [rooms[4 * i]!, rooms[4 * i + 1]!, rooms[4 * i + 2]!, rooms[4 * i + 3]!];
  if (w === 0) return null;
  const size = Math.abs(z), key = Math.abs(w), kind = Math.floor(size / 32768);
  return {
    x, y, row: Math.floor(kind / 4), rows: kind % 4 + 1, width: Math.floor(size / 128) % 256 * UNIT, height: size % 128 * UNIT,
    room: Math.floor(key / 512), paneWidth: Math.floor(key / 32) % 16 * PANE, pane: Math.floor(key / 8) % 4, use: INTERIOR_USES[Math.floor(key / 2) % 4]!, wide: key % 2 === 1, corner: [z > 0 ? 1 : 0, w > 0 ? 1 : 0],
  };
}

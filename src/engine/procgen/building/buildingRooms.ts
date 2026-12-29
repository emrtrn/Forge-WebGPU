// PB6: geometry of a virtual room. Only ordinary, open windows and shop fronts
// are registered. The four corners of a pane survive welding because the part
// and window id are in the vertex key. This works after mirroring, independently
// of the orientation, crop and flip of the existing trim UVs.
import { BUILDING_PARTS, TRIM, type BuildingSlotMesh, type Rect } from "./buildingKit.ts";

export interface RoomOpening {
  readonly rect: Rect;
  readonly floor: number;
  readonly height: number;
  readonly shop: boolean;
}

/** Per vertex: metres from the room's left and floor, then width and height
 * in cm in one integer, then room id with pane index and shop/curtain bits. The signs of the
 * last two fields encode pane U and V at the vertex; decode before interpolation.
 * The room is at most 3 bays wide. Zero data means ordinary trim.
 */
export function withRooms(slot: BuildingSlotMesh, openings: ReadonlyMap<number, RoomOpening>, mirror: boolean): BuildingSlotMesh {
  if (slot.slot !== TRIM || !openings.size) return slot;
  const { parts, mesh: { positions, normals }, uvs } = slot;
  const panes = new Map<number, number[]>();
  for (let i = 0; i * 2 < parts.length; i++) {
    const id = parts[2 * i + 1]!;
    if (parts[2 * i] !== BUILDING_PARTS.glass || !openings.has(id)) continue;
    const pane = panes.get(id) ?? [];
    pane.push(i);
    panes.set(id, pane);
  }
  if (!panes.size) return slot;
  const rooms = new Float32Array(parts.length * 2);
  // Consecutive bay numbers are adjacent on one wall of one storey.
  // A missing bay (including a shutter) always starts a new group.
  const ids = [...panes.keys()].sort((a, b) => a - b);
  for (let k = 0; k < ids.length;) {
    const first = ids[k++]!, start = openings.get(first)!, group = [first];
    if (!start.shop) {
      const limit = first % 3 === 0 ? 3 : 2;
      while (group.length < limit && ids[k] === first + group.length && !openings.get(ids[k]!)!.shop) group.push(ids[k++]!);
    }
    const left = start.rect[0] - 0.55, right = openings.get(group.at(-1)!)!.rect[1] + 0.55;
    const height = Math.max(start.height, start.rect[3] - start.floor + 0.1);
    const size = Math.ceil((right - left) * 100) * 1000 + Math.ceil(height * 100);
    for (const id of group) {
      const pane = panes.get(id)!, { rect: [u0, u1, y0, y1] } = openings.get(id)!;
      const along = (i: number) => positions[i * 3]! * normals[i * 3 + 2]! - positions[i * 3 + 2]! * normals[i * 3]!;
      const low = Math.min(...pane.map(along));
      const curtain = pane.some((i) => uvs[i * 2 + 1] !== uvs[pane[0]! * 2 + 1]);
      const key = first * 16 + (id - first) * 4 + (start.shop ? 1 : 0) + (curtain ? 2 : 0);
      for (const i of pane) {
        const u = along(i) - low, y = positions[3 * i + 1]!;
        rooms[4 * i] = (mirror ? right - u1 : u0 - left) + u;
        rooms[4 * i + 1] = y - start.floor;
        rooms[4 * i + 2] = u > (u1 - u0) / 2 ? size : -size;
        rooms[4 * i + 3] = y > (y0 + y1) / 2 ? key : -key;
      }
    }
  }
  return { ...slot, rooms };
}

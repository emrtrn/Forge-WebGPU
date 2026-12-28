/**
 * One prototype of a building recipe (buildings plan §6.2): a rectangular plan of
 * up to four storeys with a skirt below the ground, a facade of bays filled by the
 * recipe's rules, a main door in a bay of the front, balconies, a jetty and a
 * roof. The body, each bay, the roof and the entrance draw from their own random
 * streams, so a change in one leaves the others. The pivot is the middle of the
 * plan on the ground; the front is +Z. No scaling and no booleans: the wall is a
 * grid with holes.
 */
import { createStream, type RandomStream } from "../random.ts";
import type { MeshBounds } from "../mesh.ts";
import { BuildingKit, FACE_NAMES, WALL, type BuildingSlotMesh, type FaceName, type Pair, type Rect, type Side } from "./buildingKit.ts";
import { balconyHole, drawBalcony, drawDoor, drawStairWindow, drawSteps, drawStrut, drawWindow, stepsReach, type DoorPlace } from "./buildingOpenings.ts";
import { buildingVariantKey, type BuildingElement, type BuildingRecipeDocument, type BuildingStyle, type BuildingVariant, type FacadeRule, type RoofType, type WindowSpec } from "./buildingRecipe.ts";
import { drawDownpipe, drawRoof, ridgeAlongWidth, sideOf } from "./buildingRoof.ts";
import type { Vec3 } from "../vector.ts";

/** Triangles a prototype should keep under, by storeys (plan §8); past `BUILDING_LIMIT` nothing is written. */
export const buildingBudget = (storeys: number): number => (storeys > 2 ? 8000 : 6000);
export const BUILDING_LIMIT = 16_000;
const MAX_BAYS = 24, MAX_STOREYS = 4;
/** Steps at the door may reach this far: World Builder's pad ends there. */
const FRONT_ROOM = 1.5;

export interface BuildingBox { readonly shape: "box"; readonly size: Vec3; readonly center: Vec3; readonly rotation: Vec3 }
export interface BuildingEntrance { readonly position: Vec3; readonly yaw: number; readonly width: number }

export interface GeneratedBuilding {
  readonly key: string;
  readonly slots: readonly BuildingSlotMesh[];
  readonly bounds: MeshBounds;
  readonly triangles: number;
  readonly vertices: number;
  /** The plan's outline on the ground: no eaves, balconies, steps or jetty. */
  readonly width: number;
  readonly depth: number;
  readonly height: number;
  readonly storeys: number;
  readonly roof: RoofType;
  readonly collision: readonly BuildingBox[];
  /** The main door first. */
  readonly entrances: readonly BuildingEntrance[];
  readonly warnings: readonly string[];
}

interface Bay { readonly u: number; readonly index: number; readonly count: number }
interface Storey { readonly index: number; readonly floor: number; readonly height: number; readonly band: string }
/** One wall plane and the storeys it carries. */
interface Wall { readonly name: FaceName; readonly side: Side; readonly half: number; readonly bays: readonly Bay[]; readonly storeys: readonly Storey[] }

const round = (value: number, digits = 2): number => Number(value.toFixed(digits));

export function generateBuilding(doc: BuildingRecipeDocument, style: BuildingStyle, variant: BuildingVariant): GeneratedBuilding {
  const stream = (path: string): RandomStream => createStream(variant.seed, `building/${path}`);
  const kit = new BuildingKit(style, stream("grain")), warnings: string[] = [];
  const body = stream("body"), drawn = { width: body.next(), depth: body.next(), storeys: body.next() };
  const between = ([lo, hi]: Pair, t: number): number => round(Math.min(lo, hi) + Math.abs(hi - lo) * t, 1);
  const width = variant.width > 0 ? variant.width : between(doc.footprint.width, drawn.width);
  const depth = variant.depth > 0 ? variant.depth : between(doc.footprint.depth, drawn.depth);
  const [least, most] = [Math.min(...doc.storeys.count), Math.max(...doc.storeys.count)];
  const count = Math.min(MAX_STOREYS, variant.storeys > 0 ? variant.storeys : Math.min(most, least + Math.floor(drawn.storeys * (most - least + 1))));
  const { floor, skirt } = doc.foundation, plinth = floor > 0 ? Math.min(doc.foundation.plinth, floor) : doc.foundation.plinth;
  const storeys = Array.from({ length: count }, (_, index): Storey => ({
    index, floor: index === 0 ? floor : floor + doc.storeys.ground + (index - 1) * doc.storeys.upper,
    height: index === 0 ? doc.storeys.ground : doc.storeys.upper, band: index === 0 ? doc.walls.ground : doc.walls.upper,
  }));
  const last = storeys[count - 1]!, top = last.floor + last.height, curtains = style.curtains.length;

  const plan: Rect = [-width / 2, width / 2, -depth / 2, depth / 2];
  const { jetty } = doc, jettied = jetty.kind === "full" && count > 1 && jetty.front + jetty.sides > 0;
  const upperPlan: Rect = jettied ? [plan[0] - jetty.sides, plan[1] + jetty.sides, plan[2], plan[3] + jetty.front] : plan;
  const wallsOf = (outline: Rect, carried: readonly Storey[]): Wall[] => FACE_NAMES.map((name) => {
    const { side, half } = sideOf(name, outline);
    return { name, side, half, bays: baysOf(2 * half, doc.facade), storeys: carried };
  });
  const walls = jettied ? [...wallsOf(plan, storeys.slice(0, 1)), ...wallsOf(upperPlan, storeys.slice(1))] : wallsOf(plan, storeys);
  const front = walls[0]!;

  // ---- the entrance
  const entry = stream("entrance"), choice = variant.door === "recipe" ? doc.door.position : variant.door;
  const n = front.bays.length;
  const pick = choice === "varied" ? (["left", "centre", "right"] as const)[entry.int(0, 2)]! : choice;
  // Beside an even front's middle, on either side.
  const doorBay = pick === "left" ? 0 : pick === "right" ? n - 1 : n % 2 ? (n - 1) / 2 : n / 2 - entry.int(0, 1);
  const secondBay = doc.door.second > 0 && n > 1 ? (doorBay < n / 2 ? n - 1 : 0) : -1;
  const sill = Math.max(0, Math.min(floor, doc.door.sill));
  if (stepsReach(sill) > FRONT_ROOM) warnings.push(`the door's steps reach ${round(stepsReach(sill))} m from the wall; a lot's front leaves ${FRONT_ROOM} m`);
  const leaf = doc.door.leaves[entry.int(0, doc.door.leaves.length - 1)] ?? doc.door.frame;
  const ceiling = storeys[0]!.floor + storeys[0]!.height - 0.3;
  const place = (bay: number, wide: number, high: number): DoorPlace => {
    const room = 2 * (front.half - 0.35), w = Math.min(wide, room), { u } = front.bays[bay]!;
    // A door wider than its bay keeps off the corners.
    return { u: Math.max(-front.half + 0.35 + w / 2, Math.min(front.half - 0.35 - w / 2, u)), width: w, y0: sill, y1: Math.min(sill + high, ceiling) };
  };
  const doors = [place(doorBay, doc.door.width, doc.door.height), ...(secondBay >= 0 ? [place(secondBay, doc.door.second, Math.min(doc.door.height, 2.15))] : [])];

  // ---- what each bay holds
  const element = (wall: Wall, storey: Storey, bay: Bay): BuildingElement => {
    const random = stream(`bay/${wall.name}/${storey.index}/${bay.index}`), mirrored = stream(`bay/${wall.name}/${storey.index}/${Math.min(bay.index, bay.count - 1 - bay.index)}/pair`);
    for (const rule of doc.facade.rules) {
      const chance = rule.symmetric ? mirrored.next() : random.next();
      if (matches(rule, wall.name, storey.index, count, bay) && chance < rule.chance) return rule.element;
    }
    return "wall";
  };
  const building = stream("building"), shutters = building.next() < doc.window.shutters, bars = doc.balcony.rail === "varied" ? building.next() < 0.5 : doc.balcony.rail === "bars";
  const timber = doc.timber.band, posts = doc.timber.posts;

  // ---- walls
  const oriel = jetty.kind === "oriel" && count > 1 && jetty.front > 0 ? orielSpan(front, doorBay) : null;
  const holesOf = new Map<Wall, Rect[]>();
  walls.forEach((wall) => {
    const { name, side, half } = wall, ground = wall.storeys[0]!.index === 0, holes: Rect[] = [], draw: Array<() => void> = [], shelters: Pair[] = [];
    /** A balcony over the door is its canopy. */
    const sheltered = ({ u, width: wide }: DoorPlace): boolean => shelters.some(([a, b]) => Math.min(b, u + wide / 2 + 0.4) - Math.max(a, u - wide / 2 - 0.4) > 0.3);
    if (name === "front" && ground) doors.forEach((door) => {
      holes.push([door.u - door.width / 2, door.u + door.width / 2, door.y0, door.y1]);
      draw.push(() => { drawDoor(kit, doc, side, door, doc.walls.ground, leaf, sheltered(door) ? 0 : doc.door.canopy); drawSteps(kit, doc, side, door); });
    });
    // Stairs behind the wall over the main door take that bay on every storey.
    const stair = name === "front" && !jettied && !oriel && count > 1 ? doc.facade.stair : "none";
    const over = Math.max(doors[0]!.y1 + 0.55, storeys[Math.min(1, count - 1)]!.floor - 0.15), stairWidth = Math.min(1.24, doc.facade.bay - 0.5);
    if (stair === "strip") {
      const rect: Rect = [doors[0]!.u - stairWidth / 2, doors[0]!.u + stairWidth / 2, over, top - 0.7];
      holes.push(rect);
      draw.push(() => drawStairWindow(kit, doc, side, rect, doc.walls.upper));
    }
    for (const storey of wall.storeys) for (const bay of wall.bays) {
      const id = 1 + bay.index + 100 * storey.index + 1000 * FACE_NAMES.indexOf(name);
      const cell = (work: () => void) => (): void => {
        kit.random = stream(`cell/${name}/${storey.index}/${bay.index}`);
        kit.as("wall", work, { window: id });
      };
      if (stair !== "none" && bay.index === doorBay) {
        const rect: Rect = [bay.u - stairWidth / 2, bay.u + stairWidth / 2, Math.max(over, storey.floor - 0.1), storey.floor + 1.7];
        if (stair === "windows" && storey.index > 0) { holes.push(rect); draw.push(cell(() => drawStairWindow(kit, doc, side, rect, storey.band))); }
        continue;
      }
      if (oriel && name === "front" && storey.index > 0 && bay.index >= oriel.from && bay.index <= oriel.to) continue;
      const kind = element(wall, storey, bay);
      if (kind === "wall") continue;
      const crowded = (rect: Rect): boolean => name === "front" && storey.index === 0 && doors.some((door) =>
        Math.abs((rect[0] + rect[1]) / 2 - door.u) < (rect[1] - rect[0] + door.width) / 2 + 0.3);
      if (kind === "balcony") {
        const wide = Math.min(doc.balcony.width, doc.facade.bay - 0.2), hole = balconyHole(doc, bay.u, wide, storey.floor, storey.height);
        if (crowded(hole)) continue;
        holes.push(hole);
        if (storey.index === 1 && doc.balcony.depth > 0) shelters.push([bay.u - wide / 2, bay.u + wide / 2]);
        draw.push(cell(() => drawBalcony(kit, doc, side, bay.u, wide, storey.floor, storey.height, storey.band, bars, curtains)));
        continue;
      }
      const spec: WindowSpec = storey.index === 0 && doc.groundWindow.enabled && name === "front" ? { ...doc.window, ...doc.groundWindow } : doc.window;
      const rect = windowRect(spec, bay.u, storey, doc.facade.bay);
      if (crowded(rect)) continue;
      holes.push(rect);
      draw.push(cell(() => drawWindow(kit, doc, side, rect, spec, storey.band, curtains, shutters && spec.width === doc.window.width)));
    }
    if (ground && doc.foundation.windows && floor - plinth > 0.75) for (const bay of wall.bays) {
      const rect: Rect = [bay.u - 0.5, bay.u + 0.5, floor - 0.72, floor - 0.2];
      if (name === "front" && doors.some((door) => Math.abs(bay.u - door.u) < door.width / 2 + 1.1)) continue;
      holes.push(rect);
      draw.push(() => {
        kit.random = stream(`cell/${name}/cellar/${bay.index}`);
        kit.as("wall", () => drawWindow(kit, doc, side, rect, { ...doc.window, lights: 2, bars: 0, reveal: 0.13 }, doc.walls.base, curtains, false), { window: 1 + bay.index + 900 + 1000 * FACE_NAMES.indexOf(name) });
      });
    }
    if (oriel && name === "front") holes.push([oriel.u0, oriel.u1, storeys[1]!.floor, top]);
    const rows = [
      ...(ground ? [{ name: doc.walls.plinth, y0: -skirt, y1: plinth, phase: -skirt, part: "foundation" as const }] : []),
      ...(ground && floor > plinth ? [{ name: doc.walls.base, y0: plinth, y1: floor }] : []),
      ...wall.storeys.map((storey) => ({ name: storey.band, y0: storey.index === 0 ? Math.max(storey.floor, plinth) : storey.floor, y1: storey.floor + storey.height, phase: storey.floor })),
    ].filter(({ y0, y1 }) => y1 - y0 > 1e-6);
    kit.wall(side, -half, half, rows, holes);
    draw.forEach((one) => one());
    holesOf.set(wall, holes);
  });
  if (oriel) drawOriel(kit, doc, front, storeys, top, oriel, curtains, stream, ridgeAlongWidth(doc, plan));

  // ---- timber
  kit.random = stream("timber");
  if (jettied) drawJetty(kit, doc, plan, upperPlan, walls.slice(0, 4), walls.slice(4), holesOf);
  if (posts) for (const wall of walls) {
    if (wall.storeys[0]!.index === 0 && jettied) continue;
    const { side, half, name, bays } = wall, wide = name === "front" || name === "back", e = wide ? 0.03 : 0, y0 = wall.storeys[0]!.floor + 0.07;
    kit.as("addition", () => {
      const between = wide ? bays.slice(1).map((bay, i): Pair => { const u = (bay.u + bays[i]!.u) / 2; return [u - 0.08, u + 0.08]; }) : [];
      for (const [u0, u1] of [[-half - e, -half + 0.19], [half - 0.19, half + e], ...between] as Pair[]) {
        // Corner posts meet the posts on the next wall; keep those joints square.
        const bevel = kit.wears && u0 > -half + 0.19 && u1 < half - 0.19 ? 0.015 : 0;
        for (const [a, b] of clear(y0, top - 0.16, holesOf.get(wall)!.filter((hole) => hole[0] < u1 && hole[1] > u0).map((hole): Pair => [hole[2] - 0.1, hole[3] + 0.1]))) kit.bar(timber, side, [u0, u1, a, b], 0, 0.03, "bt", true, bevel);
      }
      kit.bar(timber, side, [-half - e, half + e, top - 0.16, top], 0, 0.04, "t");
      for (const storey of wall.storeys) if (storey.index > 1 || (storey.index === 1 && !jettied)) {
        for (const [a, b] of clear(-half - e, half + e, holesOf.get(wall)!.filter((hole) => hole[2] < storey.floor + 0.08 && hole[3] > storey.floor - 0.08).map((hole): Pair => [hole[0], hole[1]]))) kit.bar(timber, side, [a, b, storey.floor - 0.09, storey.floor + 0.09], 0, 0.035);
      }
    });
  }
  if (doc.timber.lacing > 0) for (const wall of walls.filter((one) => one.storeys[0]!.index === 0)) {
    const { side, half } = wall, ceilingY = storeys[0]!.floor + storeys[0]!.height;
    kit.as("addition", () => {
      for (let y = doc.timber.lacing; y < ceilingY - 0.4; y += doc.timber.lacing) {
        const open = holesOf.get(wall)!.filter((hole) => hole[2] - 0.12 < y + 0.1 && hole[3] + 0.12 > y).map((hole): Pair => [hole[0] - 0.2, hole[1] + 0.2]);
        for (const [a, b] of clear(-half - 0.025, half + 0.025, open)) kit.bar(timber, side, [a, b, y, y + 0.1], 0, 0.025);
      }
    });
  }

  // ---- roof
  const roof = variant.roof === "recipe" ? doc.roof.type : variant.roof;
  const height = drawRoof(kit, doc, { type: roof, walls: upperPlan, top, band: doc.walls.upper, phase: last.floor }, stream("roof"));
  if (doc.roof.gutter && roof !== "flat" && roof !== "shed" && (roof === "hip" || ridgeAlongWidth(doc, upperPlan))) {
    const { side, half } = sideOf("front", upperPlan);
    drawDownpipe(kit, side, (doorBay < n / 2 ? 1 : -1) * (half - 0.13), roof === "hip" ? top + 0.05 : top - Math.tan(doc.roof.pitch * Math.PI / 180) * doc.roof.eave + 0.13, doc.roof.eave);
  }

  const slots = kit.build(variant.mirror, kit.wears), flip = variant.mirror ? -1 : 1;
  const bounds: { min: [number, number, number]; max: [number, number, number] } = { min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] };
  for (const { mesh } of slots) for (let i = 0; i < mesh.positions.length; i += 1) {
    const axis = i % 3, value = mesh.positions[i]!;
    if (value < bounds.min[axis]!) bounds.min[axis] = value;
    if (value > bounds.max[axis]!) bounds.max[axis] = value;
  }
  const triangles = slots.reduce((sum, { mesh }) => sum + mesh.indices.length / 3, 0);
  if (triangles > BUILDING_LIMIT) throw new Error(`${buildingVariantKey(variant)}: ${triangles} triangles is over the limit of ${BUILDING_LIMIT}; use fewer bays, bars or tiles`);
  if (triangles > buildingBudget(count)) warnings.push(`${triangles} triangles is over the budget of ${buildingBudget(count)}`);
  return {
    key: buildingVariantKey(variant), slots, bounds, triangles, vertices: slots.reduce((sum, { mesh }) => sum + mesh.positions.length / 3, 0),
    width, depth, height: round(height), storeys: count, roof,
    collision: [{ shape: "box", size: [width, round(top + skirt), depth], center: [0, round((top - skirt) / 2, 3), 0], rotation: [0, 0, 0] }],
    entrances: doors.map((door) => ({ position: [round(door.u * flip, 3) || 0, round(door.y0), round(depth / 2, 3)], yaw: 0, width: round(door.width) })),
    warnings,
  };
}

/** Bays of the recipe's width about the wall's middle; what is left over goes to the corners. */
function baysOf(length: number, { bay, corner }: BuildingRecipeDocument["facade"]): Bay[] {
  const count = Math.max(1, Math.min(MAX_BAYS, Math.floor((length - 2 * corner) / bay + 1e-6)));
  return Array.from({ length: count }, (_, index) => ({ index, count, u: (index - (count - 1) / 2) * bay }));
}

function matches({ storeys, face, every, offset, symmetric }: FacadeRule, name: FaceName, storey: number, count: number, { index, count: bays }: Bay): boolean {
  if (storeys === "ground" ? storey !== 0 : storeys === "upper" ? storey === 0 : storeys === "top" && storey !== count - 1) return false;
  if (face !== "all" && face !== (name === "left" || name === "right" ? "side" : name)) return false;
  const at = symmetric ? Math.min(index, bays - 1 - index) : index;
  return every <= 1 ? at >= offset : at >= offset && (at - offset) % every === 0;
}

function windowRect(spec: WindowSpec, u: number, storey: Storey, bay: number): Rect {
  const half = Math.min(spec.width, bay - 0.35) / 2, y0 = storey.floor + spec.sill;
  return [u - half, u + half, y0, Math.min(y0 + spec.height, storey.floor + storey.height - 0.2)];
}

/** What is left of a..b without the given spans. */
function clear(a: number, b: number, taken: readonly Pair[]): Pair[] {
  let free: Pair[] = [[a, b]];
  for (const [lo, hi] of taken) free = free.flatMap(([p, q]): Pair[] => [[p, Math.min(q, lo)], [Math.max(p, hi), q]]);
  return free.filter(([p, q]) => q - p > 0.15);
}

/** The upper floors jut over the ground floor: beam, underside and struts. */
function drawJetty(kit: BuildingKit, doc: BuildingRecipeDocument, plan: Rect, upper: Rect, below: readonly Wall[], above: readonly Wall[], holesOf: ReadonlyMap<Wall, readonly Rect[]>): void {
  const { band } = doc.timber, f1 = above[0]!.storeys[0]!.floor, y = f1 - 0.2;
  kit.as("addition", () => {
    kit.level(band, [upper[0], upper[1], plan[3], upper[3]], y, false);
    if (doc.jetty.sides > 0) for (const [x0, x1] of [[upper[0], plan[0]], [plan[1], upper[1]]] as const) kit.level(band, [x0, x1, plan[2], plan[3]], y, false, true);
  }, { inner: true });
  kit.as("addition", () => {
    for (const { side, half, name } of above) {
      const wide = name === "front" || name === "back";
      kit.bar(band, side, [-half - (wide ? 0.035 : 0), half + (wide ? 0.035 : 0), y, f1 + 0.07], -0.2, 0.035, wide ? "" : "lr");
    }
  });
  if (!doc.jetty.struts) return;
  for (const wall of below) {
    const out = wall.name === "front" ? doc.jetty.front : wall.name === "back" ? 0 : doc.jetty.sides;
    if (out < 0.2) continue;
    const { side, half, bays } = wall, foot = f1 - 1.18, holes = holesOf.get(wall)!;
    const at = [-half + 0.14, half - 0.14, ...bays.slice(1).map((bay, i) => (bay.u + bays[i]!.u) / 2)];
    for (const u of at) if (!holes.some((hole) => u > hole[0] - 0.3 && u < hole[1] + 0.3 && hole[3] > foot - 0.1)) drawStrut(kit, band, side, u, foot, y + 0.03, out);
  }
}

interface Oriel { readonly from: number; readonly to: number; readonly u0: number; readonly u1: number }

/** The bays an oriel takes: over the door, or the middle of the front; never the whole front. */
function orielSpan({ bays, half }: Wall, door: number): Oriel | null {
  const n = bays.length;
  if (n < 2) return null;
  const wide = n >= 5 ? 3 : n >= 4 ? 2 : 1, from = Math.max(0, Math.min(n - wide, door - Math.floor(wide / 2))), to = from + wide - 1;
  const pitch = bays[1]!.u - bays[0]!.u;
  return { from, to, u0: Math.max(-half + 0.15, bays[from]!.u - pitch / 2), u1: Math.min(half - 0.15, bays[to]!.u + pitch / 2) };
}

function drawOriel(
  kit: BuildingKit, doc: BuildingRecipeDocument, wall: Wall, storeys: readonly Storey[], top: number, { from, to, u0, u1 }: Oriel,
  curtains: number, stream: (path: string) => RandomStream, eavesInFront: boolean,
): void {
  const { band, posts } = doc.timber, upper = storeys.slice(1), base = upper[0]!.floor;
  // Under the eaves, whatever the recipe says.
  const out = Math.min(doc.jetty.front, Math.max(0.2, doc.roof.eave - 0.12)), face = wall.side.out(out);
  const crown = doc.roof.type === "hip" || !eavesInFront ? top : top - Math.tan(doc.roof.pitch * Math.PI / 180) * out;
  const rows = upper.map((storey) => ({ name: storey.band, y0: storey.floor, y1: Math.min(crown, storey.floor + storey.height), phase: storey.floor }));
  const windows = upper.flatMap((storey) => wall.bays.slice(from, to + 1).map((bay) => ({ storey, bay, rect: windowRect(doc.window, bay.u, storey, doc.facade.bay) })))
    .filter(({ rect }) => rect[3] < crown - 0.1);
  kit.wall(face, u0, u1, rows, windows.map(({ rect }) => rect));
  for (const { storey, bay, rect } of windows) {
    kit.random = stream(`cell/oriel/${storey.index}/${bay.index}`);
    kit.as("wall", () => drawWindow(kit, doc, face, rect, doc.window, storey.band, curtains, false), { window: 1 + bay.index + 100 * storey.index + 5000 });
  }
  for (const [u, s] of [[u0, -1], [u1, 1]] as const) for (const row of rows) {
    const points = [wall.side.p(u, row.y0, 0), wall.side.p(u, row.y0, out), wall.side.p(u, row.y1, out), wall.side.p(u, row.y1, 0)];
    kit.polygon(row.name, s < 0 ? points : points.reverse(), (point) => [point[2], point[1] - row.y0]);
  }
  kit.random = stream("oriel");
  kit.as("addition", () => {
    kit.polygon(band, [wall.side.p(u0, base - 0.18, 0), wall.side.p(u1, base - 0.18, 0), wall.side.p(u1, base - 0.18, out), wall.side.p(u0, base - 0.18, out)], (_, i) => [i === 0 || i === 3 ? u0 : u1, i > 1 ? out : 0]);
    kit.box(band, wall.side.p((u0 + u1) / 2, base - 0.05, out / 2), [wall.side.u, [0, 1, 0], wall.side.n], [u1 - u0 + 0.07, 0.27, out + 0.07], "b-");
    if (posts) for (const u of [u0 - 0.03, u1 - 0.13]) kit.bar(band, face, [u, u + 0.16, base + 0.08, crown], 0, 0.03, "bt", true, kit.wears ? 0.015 : 0);
  });
  if (doc.jetty.struts) for (const u of [u0 + 0.14, u1 - 0.14]) drawStrut(kit, band, wall.side, u, base - 0.95, base - 0.16, out);
}

export const slotMaterials = (style: BuildingStyle, slots: readonly BuildingSlotMesh[]): Array<string | null> =>
  slots.map(({ slot }) => (slot === WALL ? style.materials.wall : slot === 1 ? style.materials.roof : style.materials.trim));

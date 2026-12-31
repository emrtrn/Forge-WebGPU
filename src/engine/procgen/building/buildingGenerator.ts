/**
 * One prototype of a building recipe (buildings plan §6.2): a plan of one or more
 * masses (`buildingMasses.ts`) of up to four storeys with a skirt below the ground,
 * a facade of bays filled by the recipe's rules, a main door in a bay of the front,
 * shop fronts, balconies, a jetty, a porch and a roof. The body, each bay, the roof and the entrance draw from their own random
 * streams, so a change in one leaves the others. The pivot is the middle of the
 * plan on the ground; the front is +Z. No scaling and no booleans: the wall is a
 * grid with holes.
 */
import { createStream, type RandomStream } from "../random.ts";
import type { MeshBounds } from "../mesh.ts";
import { BuildingKit, WALL, type BuildingSlotMesh, type FaceName, type Pair, type Rect, type Side } from "./buildingKit.ts";
import { balconyDoor, balconyHole, drawBalcony, drawDoor, drawStairWindow, drawSteps, drawStrut, drawWindow, stepsReach, type DoorPlace } from "./buildingOpenings.ts";
import { buildingVariantKey, isAttached, type BuildingElement, type BuildingRecipeDocument, type BuildingStyle, type BuildingVariant, type FacadeRule, type RoofType, type WindowSpec } from "./buildingRecipe.ts";
import { drawJoinedRoof, edgeSide, roofOnWall, type JoinedRoof } from "./buildingJoinedRoof.ts";
import { buildingBlocks, type BuildingBlock } from "./buildingMasses.ts";
import { drawPorch } from "./buildingPorch.ts";
import { chimneys, drawDownpipe, drawRoof, ridgeAlongWidth } from "./buildingRoof.ts";
import { drawShop } from "./buildingShop.ts";
import { planRooms, roomAt, withRooms, type InteriorRoom, type PlanRoom, type RoomOpening } from "./buildingRooms.ts";
import { convexStart, planDifference, planOutline, type PlanEdge } from "./planOutline.ts";
import type { Vec3 } from "../vector.ts";

/** Triangles a prototype should keep under, by storeys (plan §8): a house's tiled eaves cost more than a block's bare ones. Past `BUILDING_LIMIT` nothing is written. */
export const buildingBudget = (storeys: number): number => (storeys > 2 ? 8000 : 9000);
export const BUILDING_LIMIT = 16_000;
const MAX_BAYS = 24, MAX_STOREYS = 4;
/** A door and a window beside it, metres. */
const SHOP_LEAST = 2.2;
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
interface Wall {
  readonly name: FaceName; readonly side: Side; readonly half: number; readonly bays: readonly Bay[]; readonly storeys: readonly Storey[];
  /** Names its random streams: the face, numbered from the second wall that looks that way. */
  readonly id: string;
  readonly index: number;
  /** Storeys and height of its block. */
  readonly count: number;
  readonly top: number;
  /** Lower wings that stand against it. */
  readonly leans: readonly Lean[];
}
/** From u0 to u1 the wall is another block's inside up to `top`; `line` is that block's roof on it. */
interface Lean { readonly u0: number; readonly u1: number; readonly top: number; readonly line: readonly Pair[] }

const round = (value: number, digits = 2): number => Number(value.toFixed(digits));

export function generateBuilding(doc: BuildingRecipeDocument, style: BuildingStyle, variant: BuildingVariant): GeneratedBuilding {
  const stream = (path: string): RandomStream => createStream(variant.seed, `building/${path}`);
  const kit = new BuildingKit(style, stream("grain")), warnings: string[] = [];
  const size = stream("body"), drawn = { width: size.next(), depth: size.next(), storeys: size.next() };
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
  // Rooms behind the glass, if the style has them and the recipe names its own.
  const kindsOf = (names: readonly string[] | undefined): InteriorRoom[] => (names ?? []).flatMap((name) => {
    const kind = style.interiors?.find((one) => one.name === name);
    if (!kind && style.interiors?.length) warnings.push(`the style has no interior "${name}"`);
    return kind ? [kind] : [];
  });
  const furnished = Boolean(style.materials.interiorTrim), roomKinds = furnished && doc.rooms
    ? { front: kindsOf(doc.rooms.front), other: kindsOf(doc.rooms.other), shop: kindsOf(doc.rooms.shop), stair: kindsOf(doc.rooms.stair ? [doc.rooms.stair] : [])[0] ?? null } : null;
  const openings = roomKinds ? new Map<number, RoomOpening>() : null;

  // A porch at the side takes its strip of the plan.
  const porchSide = doc.porch?.kind === "side" ? stream("porch").int(0, 1) : -1, shape = variant.shape === undefined || variant.shape === "recipe" ? doc.footprint.shape ?? "rect" : variant.shape;
  const plan: Rect = [-width / 2 + (porchSide === 0 ? doc.porch.depth : 0), width / 2 - (porchSide === 1 ? doc.porch.depth : 0), -depth / 2, depth / 2];
  const asked = variant.roof === "recipe" ? doc.roof.type : variant.roof, roof = asked === "hip" && (doc.attached ?? "none") !== "none" ? "gable" : asked, blocks = buildingBlocks(doc, shape, plan, count, roof, stream("wing"), warnings), body = blocks[0]!;
  const { jetty } = doc, jettied = jetty.kind === "full" && count > 1 && jetty.front + jetty.sides > 0 && blocks.length === 1;
  if (jetty.kind === "full" && blocks.length > 1) warnings.push("a building with a lower wing has no jetty");
  const jut = ([x0, x1, z0, z1]: Rect): Rect => [x0 - jetty.sides, x1 + jetty.sides, z0, z1 + jetty.front];
  const upperRects = jettied ? body.rects.map(jut) : body.rects, upperEdges = jettied ? planOutline(upperRects) : body.edges;
  const topOf = ({ storeys: high }: BuildingBlock): number => storeys[high - 1]!.floor + storeys[high - 1]!.height;
  const roofs = blocks.map((block, i): JoinedRoof => ({
    type: block.roof, edges: i === 0 ? upperEdges : block.edges, ends: block.ends, rects: i === 0 ? upperRects : block.rects, top: topOf(block), band: doc.walls.upper, phase: storeys[block.storeys - 1]!.floor, against: i === 0 ? [] : body.rects,
  }));
  const seen = new Map<string, number>();
  const wallsOf = (block: BuildingBlock, edges: readonly PlanEdge[], carried: readonly Storey[], first: number): Wall[] => edges.flatMap((edge, i): Wall[] => {
    if (block.ends.get(i) === "wall") return [];
    const { name } = edge, { side, half } = edgeSide(edge), key = `${name}/${carried[0]!.index}`, number = (seen.get(key) ?? 0) + 1, index = first + i;
    seen.set(key, number);
    const leans = block !== body ? [] : blocks.slice(1).flatMap((wing, k): Lean[] => {
      const at = [...wing.ends].find(([, end]) => end === "wall")![0], other = edgeSide(wing.edges[at]!), middle = other.side.p(0, 0), own = side.p(0, 0);
      const away = [0, 2].reduce((sum, axis) => sum + (middle[axis]! - own[axis]!) * side.n[axis]!, 0), u = [0, 2].reduce((sum, axis) => sum + (middle[axis]! - own[axis]!) * side.u[axis]!, 0);
      if (Math.abs(away) > 1e-6 || other.side.n[0] !== -side.n[0] || other.side.n[2] !== -side.n[2]) return [];
      return [{ u0: u - other.half, u1: u + other.half, top: topOf(wing), line: roofOnWall(doc, roofs[k + 1]!, at).map(([v, y]): Pair => [u - v, y]).reverse() }];
    });
    // A short wall between two masses stays plain.
    const bays = isAttached(doc, name) || edges.length > 4 && 2 * half < Math.max(doc.facade.bay * 0.8, doc.window.width + 0.7) ? [] : baysOf(2 * half, doc.facade);
    return [{ name, side, half, bays, storeys: carried, id: number > 1 ? `${name}${number}` : name, index: index < 5 ? index : index + 1, count: block.storeys, top: topOf(block), leans }];
  });
  const walls = jettied ? [...wallsOf(body, body.edges, storeys.slice(0, 1), 0), ...wallsOf(body, upperEdges, storeys.slice(1), 0)]
    : blocks.flatMap((block, i) => wallsOf(block, block.edges, storeys.slice(0, block.storeys), i === 0 ? 0 : body.edges.length + 4 * (i - 1)));

  // ---- the entrance
  /** The front's bays from left to right, whichever mass they belong to. */
  const fronts = walls.filter(({ name, storeys: [first] }) => name === "front" && first!.index === 0).flatMap((wall) => wall.bays.filter(({ u }) => !wall.leans.some(({ u0, u1 }) => u > u0 - 0.6 && u < u1 + 0.6)).map((bay) => ({ wall, bay })))
    .sort((a, b) => a.wall.side.p(a.bay.u, 0)[0] - b.wall.side.p(b.bay.u, 0)[0]);
  const entry = stream("entrance"), choice = variant.door === "recipe" ? doc.door.position : variant.door;
  const n = fronts.length;
  if (n === 0) throw new Error("no wall of the front has room for a door");
  const pick = choice === "varied" ? (["left", "centre", "right"] as const)[entry.int(0, 2)]! : choice;
  // Beside an even front's middle, on either side.
  const doorBay = pick === "none" ? -1 : pick === "left" ? 0 : pick === "right" ? n - 1 : n % 2 ? (n - 1) / 2 : n / 2 - entry.int(0, 1);
  const secondBay = doorBay >= 0 && doc.door.second > 0 && n > 1 ? (doorBay < n / 2 ? n - 1 : 0) : -1;
  const sill = Math.max(0, Math.min(floor, doc.door.sill));
  if (stepsReach(sill) > FRONT_ROOM) warnings.push(`the door's steps reach ${round(stepsReach(sill))} m from the wall; a lot's front leaves ${FRONT_ROOM} m`);
  const leaf = doc.door.leaves[entry.int(0, doc.door.leaves.length - 1)] ?? doc.door.frame;
  const ceiling = storeys[0]!.floor + storeys[0]!.height - 0.3;
  const place = (at: number, wide: number, high: number): DoorPlace & { readonly wall: Wall; readonly bay: number } => {
    const { wall, bay: { u, index } } = fronts[at]!, room = 2 * (wall.half - 0.35), w = Math.min(wide, room);
    // A door wider than its bay keeps off the corners.
    return { wall, bay: index, u: Math.max(-wall.half + 0.35 + w / 2, Math.min(wall.half - 0.35 - w / 2, u)), width: w, y0: sill, y1: Math.min(sill + high, ceiling) };
  };
  const doors = [...(doorBay >= 0 ? [place(doorBay, doc.door.width, doc.door.height)] : []), ...(secondBay >= 0 ? [place(secondBay, doc.door.second, Math.min(doc.door.height, 2.15))] : [])];
  // Without a door of its own nothing is drawn or kept free at the place of the main one.
  const main = doors[0] ?? { ...place(0, 0, 0), bay: -1 }, front = main.wall, onDoor = (wall: Wall): boolean => wall === front || (jettied && wall.id === front.id);
  const frontPorch = doorBay >= 0 && (doc.porch?.kind === "door" || doc.porch?.kind === "front"), shops: Array<{ wall: Wall; place: DoorPlace }> = [];

  // ---- what each bay holds
  const element = (wall: Wall, storey: Storey, bay: Bay, shop: boolean): BuildingElement => {
    const random = stream(`bay/${wall.id}/${storey.index}/${bay.index}`), mirrored = stream(`bay/${wall.id}/${storey.index}/${Math.min(bay.index, bay.count - 1 - bay.index)}/pair`);
    for (const rule of doc.facade.rules) {
      const chance = rule.symmetric ? mirrored.next() : random.next();
      if (matches(rule, wall.name, storey.index, wall.count, bay) && chance < rule.chance && (shop || rule.element !== "shop")) return rule.element;
    }
    return "wall";
  };
  // One plan for all storeys of a wall: a jetty's walls share their number with the ones below.
  const plans = new Map<number, PlanRoom[]>();
  if (roomKinds) for (const wall of [...walls].sort((a, b) => b.bays.length - a.bays.length)) {
    if (plans.has(wall.index)) continue;
    const stairs = wall === front && !jettied && jetty.kind !== "oriel" && wall.count > 1 && doc.facade.stair !== "none";
    const other = wall.name === "front" || !roomKinds.other.length;
    plans.set(wall.index, planRooms(wall.bays, doc.facade.bay, wall.half, stairs ? main.bay : -1, other ? roomKinds.front : roomKinds.other, roomKinds.stair, doc.rooms!.bays, other ? 0 : wall.index));
  }
  const open = (id: number, wall: Wall, u: number, rect: Rect, floor: number, height: number): void => {
    const room = openings && roomAt(plans.get(wall.index) ?? [], u);
    if (room) openings!.set(id, { rect, floor, height, room });
  };
  const building = stream("building"), shutters = building.next() < doc.window.shutters, bars = doc.balcony.rail === "varied" ? building.next() < 0.5 : doc.balcony.rail === "bars";
  const timber = doc.timber.band, posts = doc.timber.posts;

  // ---- walls
  const oriel = jetty.kind === "oriel" && count > 1 && jetty.front > 0 ? orielSpan(front, main.bay) : null;
  const holesOf = new Map<Wall, Rect[]>();
  walls.forEach((wall) => {
    const { name, id: key, side, half, leans, top: wallTop } = wall, ground = wall.storeys[0]!.index === 0, onFront = onDoor(wall), holes: Rect[] = [], draw: Array<() => void> = [], shelters: Pair[] = [];
    /** A balcony over the door is its canopy. */
    const sheltered = ({ u, width: wide }: DoorPlace): boolean => shelters.some(([a, b]) => Math.min(b, u + wide / 2 + 0.4) - Math.max(a, u - wide / 2 - 0.4) > 0.3);
    leans.forEach(({ u0, u1, top: high }) => holes.push([u0, u1, -skirt, high]));
    /** Whether a lower wing or its roof is in the way, and up to where. */
    const leaning = (rect: Rect): boolean => leans.some(({ u0, u1, top: high, line }) => rect[2] < roofLine(line, rect[0] - 0.1, rect[1] + 0.1) + 0.12 && ((rect[0] < u1 + 0.1 && rect[1] > u0 - 0.1) || rect[3] > high - 0.5));
    if (ground) doors.filter((door) => door.wall === wall).forEach((door) => {
      holes.push([door.u - door.width / 2, door.u + door.width / 2, door.y0, door.y1]);
      draw.push(() => { drawDoor(kit, doc, side, door, doc.walls.ground, leaf, sheltered(door) || (door === main && frontPorch) || (wall.top < top && door.y1 > wall.top - 0.8) ? 0 : doc.door.canopy); drawSteps(kit, doc, side, door); });
    });
    // Stairs behind the wall over the main door take that bay on every storey.
    const stair = wall === front && doorBay >= 0 && !jettied && !oriel && wall.count > 1 ? doc.facade.stair : "none";
    const over = Math.max(main.y1 + 0.55, storeys[Math.min(1, wall.count - 1)]!.floor - 0.15), stairWidth = Math.min(1.24, doc.facade.bay - 0.5);
    if (stair === "strip") {
      const rect: Rect = [main.u - stairWidth / 2, main.u + stairWidth / 2, over, wallTop - 0.7];
      holes.push(rect);
      const id = 1 + main.bay + 1000 * wall.index;
      open(id, wall, main.u, rect, rect[2] - 0.4, doc.storeys.upper);
      const strip = (): void => drawStairWindow(kit, doc, side, rect, doc.walls.upper);
      draw.push(openings ? () => kit.as("wall", strip, { window: id }) : strip);
    }
    const shopBays = ground ? shopRuns(wall, (bay) => !(onFront && bay.index === main.bay) && element(wall, wall.storeys[0]!, bay, true) === "shop", doc.shop?.bays ?? 1) : [], sold = new Set<number>();
    for (const run of shopBays) {
      const { floor: y0, band } = wall.storeys[0]!, rect: Rect = [Math.max(-half + 0.25, run[0]!.u - doc.facade.bay / 2 + 0.2), Math.min(half - 0.25, run.at(-1)!.u + doc.facade.bay / 2 - 0.2), y0, Math.min(y0 + doc.shop.height, ceiling)];
      // Its bays go back to the other rules.
      if (rect[1] - rect[0] < SHOP_LEAST || leaning(rect) || doors.some((door) => door.wall === wall && rect[0] < door.u + door.width / 2 + 0.2 && rect[1] > door.u - door.width / 2 - 0.2)) continue;
      holes.push(rect);
      run.forEach(({ index }) => sold.add(index));
      if (roomKinds?.shop.length) openings!.set(1 + run[0]!.index + 1000 * wall.index, {
        rect, floor: y0, height: wall.storeys[0]!.height,
        room: { u0: rect[0] - 0.15, u1: rect[1] + 0.15, kind: roomKinds.shop[stream(`rooms/${key}/${run[0]!.index}`).int(0, roomKinds.shop.length - 1)]! },
      });
      draw.push(() => {
        kit.random = stream(`shop/${key}/${run[0]!.index}`);
        kit.as("wall", () => { const door = drawShop(kit, doc, side, rect, band, ceiling + 0.3); if (name !== "back") shops.push({ wall, place: door }); }, { window: 1 + run[0]!.index + 1000 * wall.index });
      });
    }
    for (const storey of wall.storeys) for (const bay of wall.bays) {
      const id = 1 + bay.index + 100 * storey.index + 1000 * wall.index;
      const cell = (work: () => void) => (): void => {
        kit.random = stream(`cell/${key}/${storey.index}/${bay.index}`);
        kit.as("wall", work, { window: id });
      };
      if (stair !== "none" && bay.index === main.bay) {
        const rect: Rect = [bay.u - stairWidth / 2, bay.u + stairWidth / 2, Math.max(over, storey.floor - 0.1), storey.floor + 1.7];
        if (stair === "windows" && storey.index > 0) { holes.push(rect); open(id, wall, bay.u, rect, storey.floor - 1, storey.height); draw.push(cell(() => drawStairWindow(kit, doc, side, rect, storey.band))); }
        continue;
      }
      if (oriel && wall === front && storey.index > 0 && bay.index >= oriel.from && bay.index <= oriel.to) continue;
      if (storey.index === 0 && sold.has(bay.index)) continue;
      const kind = element(wall, storey, bay, false);
      if (kind === "wall") continue;
      const crowded = (rect: Rect): boolean => leaning(rect) || (storey.index === 0 && doors.some((door) =>
        door.wall === wall && Math.abs((rect[0] + rect[1]) / 2 - door.u) < (rect[1] - rect[0] + door.width) / 2 + 0.3));
      if (kind === "balcony") {
        const wide = Math.min(doc.balcony.width, doc.facade.bay - 0.2), hole = balconyHole(doc, bay.u, wide, storey.floor, storey.height);
        if (crowded(hole)) continue;
        holes.push(hole);
        open(id, wall, bay.u, balconyDoor(bay.u, wide, storey.floor), storey.floor, storey.height);
        if (storey.index === 1 && doc.balcony.depth > 0) shelters.push([bay.u - wide / 2, bay.u + wide / 2]);
        draw.push(cell(() => drawBalcony(kit, doc, side, bay.u, wide, storey.floor, storey.height, storey.band, bars, curtains)));
        continue;
      }
      const spec: WindowSpec = storey.index === 0 && doc.groundWindow.enabled && name === "front" ? { ...doc.window, ...doc.groundWindow } : doc.window;
      const rect = windowRect(spec, bay.u, storey, doc.facade.bay);
      if (crowded(rect)) continue;
      holes.push(rect);
      open(id, wall, bay.u, rect, storey.floor, storey.height);
      draw.push(cell(() => drawWindow(kit, doc, side, rect, spec, storey.band, curtains, shutters && spec.width === doc.window.width)));
    }
    if (ground && doc.foundation.windows && floor - plinth > 0.75) for (const bay of wall.bays) {
      const rect: Rect = [bay.u - 0.5, bay.u + 0.5, floor - 0.72, floor - 0.2];
      if (leaning(rect) || doors.some((door) => door.wall === wall && Math.abs(bay.u - door.u) < door.width / 2 + 1.1)) continue;
      holes.push(rect);
      draw.push(() => {
        kit.random = stream(`cell/${key}/cellar/${bay.index}`);
        kit.as("wall", () => drawWindow(kit, doc, side, rect, { ...doc.window, lights: 2, bars: 0, reveal: 0.13 }, doc.walls.base, curtains, false), { window: 1 + bay.index + 900 + 1000 * wall.index });
      });
    }
    if (oriel && wall === front) holes.push([oriel.u0, oriel.u1, storeys[1]!.floor, wallTop]);
    const rows = [
      ...(ground ? [{ name: doc.walls.plinth, y0: -skirt, y1: plinth, phase: -skirt, part: "foundation" as const }] : []),
      ...(ground && floor > plinth ? [{ name: doc.walls.base, y0: plinth, y1: floor }] : []),
      ...wall.storeys.map((storey) => ({ name: storey.band, y0: storey.index === 0 ? Math.max(storey.floor, plinth) : storey.floor, y1: storey.floor + storey.height, phase: storey.floor })),
    ].filter(({ y0, y1 }) => y1 - y0 > 1e-6);
    kit.wall(side, -half, half, rows, holes);
    draw.forEach((one) => one());
    holesOf.set(wall, holes);
  });
  if (oriel) drawOriel(kit, doc, front, front.storeys, front.top, oriel, curtains, stream, ridgeAlongWidth(doc, body.rects[0]!), (id, u, rect, storey) => open(id, front, u, rect, storey.floor, storey.height));

  // ---- timber
  kit.random = stream("timber");
  if (jettied) drawJetty(kit, doc, planDifference(upperRects, body.rects), walls.slice(0, walls.length / 2), walls.slice(walls.length / 2), holesOf);
  if (posts) for (const wall of walls) {
    if (wall.storeys[0]!.index === 0 && jettied) continue;
    const { side, half, name, bays, top } = wall, wide = name === "front" || name === "back", e = wide ? 0.03 : 0, y0 = wall.storeys[0]!.floor + 0.07;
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
  const free = body.rects.length === 1, upperPlan = upperRects[0]!;
  let height = 0;
  if (free) height = drawRoof(kit, doc, { type: roof, walls: upperPlan, top, band: doc.walls.upper, phase: last.floor }, stream("roof"));
  roofs.forEach((one, i) => {
    if (i === 0 && free) return;
    const random = stream(`roof/${i}`);
    kit.random = random.fork("edges");
    const peak = drawJoinedRoof(kit, doc, one);
    height = Math.max(height, peak);
    if (i === 0) chimneys(kit, doc, { type: one.type, walls: upperPlan, top, band: doc.walls.upper, phase: last.floor }, peak, random.fork("chimneys"));
    else if (peak > top - 0.15) warnings.push(`a lower wing's roof reaches ${round(peak)} m, past the body's walls (${round(top)} m)`);
  });
  if (doc.roof.gutter && body.roof !== "flat" && body.roof !== "shed" && (!free || roof === "hip" || ridgeAlongWidth(doc, upperPlan))) {
    // At the outer end of a front eave, away from the door.
    const doorX = front.side.p(main.u, 0)[0], ends = upperEdges.flatMap((edge, i) => {
      if (edge.name !== "front" || body.ends.has(i)) return [];
      const { side, half } = edgeSide(edge);
      return [-1, 1].filter((s) => convexStart(upperEdges, (i + (s > 0 ? 1 : 0)) % upperEdges.length)).map((s) => ({ side, u: s * (half - 0.13), away: free ? (s > 0) === (doorBay < n / 2) ? 1 : 0 : Math.abs(side.p(s * half, 0)[0] - doorX) }));
    }), best = ends.sort((a, b) => b.away - a.away)[0];
    if (best) drawDownpipe(kit, best.side, best.u, body.roof === "hip" ? top + 0.05 : top - Math.tan(doc.roof.pitch * Math.PI / 180) * doc.roof.eave + 0.13, doc.roof.eave);
  }

  // ---- the porch
  const high = storeys[0]!.floor + storeys[0]!.height - (count > 1 ? 0.35 : 0.25);
  if (frontPorch) {
    const { half, side } = front, inner = (s: number): boolean => { const i = body.edges.findIndex((edge) => { const p = edgeSide(edge).side.p(0, 0), q = side.p(0, 0); return edge.name === "front" && Math.hypot(p[0] - q[0], p[2] - q[2]) < 1e-6; }); return i >= 0 && !convexStart(body.edges, (i + (s > 0 ? 1 : 0)) % body.edges.length); };
    // Over the door it goes on to a corner it nearly reaches.
    const wide = main.width / 2 + 0.75, [l, r] = [Math.max(-half, main.u - wide), Math.min(half, main.u + wide)];
    const span: Pair = doc.porch.kind === "front" ? [-half, half] : [inner(-1) && l + half < 1.6 ? -half : l, inner(1) && half - r < 1.6 ? half : r];
    if (doc.porch.depth > FRONT_ROOM && Math.abs(side.p(0, 0)[2] - depth / 2) < 1e-6) warnings.push(`the porch reaches ${doc.porch.depth} m from the front; a lot's front leaves ${FRONT_ROOM} m`);
    drawPorch(kit, doc, side, span, high, false, stream("porch/front"));
  } else if (porchSide >= 0) {
    const wall = walls.filter(({ name, storeys: [first] }) => name === (porchSide ? "right" : "left") && first!.index === 0).sort((a, b) => (porchSide ? -1 : 1) * (a.side.p(0, 0)[0] - b.side.p(0, 0)[0]))[0]!;
    drawPorch(kit, doc, wall.side, [-wall.half, wall.half], high, true, stream("porch/side"));
  }

  const built = kit.build(variant.mirror, kit.wears), flip = variant.mirror ? -1 : 1;
  const slots = openings ? built.map((slot) => withRooms(slot, openings, variant.mirror)) : built;
  const bounds: { min: [number, number, number]; max: [number, number, number] } = { min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] };
  for (const { mesh } of slots) for (let i = 0; i < mesh.positions.length; i += 1) {
    const axis = i % 3, value = mesh.positions[i]!;
    if (value < bounds.min[axis]!) bounds.min[axis] = value;
    if (value > bounds.max[axis]!) bounds.max[axis] = value;
  }
  // The street's doors first; a shop front round the corner has its own on that side.
  const entrances = [...doors, ...[...shops].sort((a, b) => Number(a.wall.name !== "front") - Number(b.wall.name !== "front")).map(({ wall, place: door }) => ({ ...door, wall }))].map((door): BuildingEntrance => {
    const [x, , z] = door.wall.side.p(door.u, 0), { name } = door.wall;
    return { position: [round(x * flip, 3) || 0, round(door.y0), round(z, 3)], yaw: name === "right" ? 90 * flip : name === "left" ? -90 * flip : 0, width: round(door.width) };
  });
  if (entrances.length === 0) throw new Error(`${buildingVariantKey(variant)}: no door of its own and no shop front to enter by`);
  const triangles = slots.reduce((sum, { mesh }) => sum + mesh.indices.length / 3, 0);
  if (triangles > BUILDING_LIMIT) throw new Error(`${buildingVariantKey(variant)}: ${triangles} triangles is over the limit of ${BUILDING_LIMIT}; use fewer bays, bars or tiles`);
  if (triangles > buildingBudget(count)) warnings.push(`${triangles} triangles is over the budget of ${buildingBudget(count)}`);
  return {
    key: buildingVariantKey(variant), slots, bounds, triangles, vertices: slots.reduce((sum, { mesh }) => sum + mesh.positions.length / 3, 0),
    width, depth, height: round(height), storeys: count, roof: body.roof,
    collision: [
      ...blocks.flatMap((block) => block.rects.map((rect) => box(rect, -skirt, topOf(block), flip))),
      // The floor under a side porch: a lot has to have room for it, and one can walk there.
      ...(porchSide >= 0 ? [box(porchSide ? [plan[1], width / 2, plan[2], plan[3]] : [-width / 2, plan[0], plan[2], plan[3]], -0.4, 0.06, flip)] : []),
    ],
    entrances,
    warnings,
  };
}

function box([x0, x1, z0, z1]: Rect, y0: number, y1: number, flip: number): BuildingBox {
  return { shape: "box", size: [round(x1 - x0), round(y1 - y0), round(z1 - z0)], center: [round(flip * (x0 + x1) / 2, 3) || 0, round((y0 + y1) / 2, 3), round((z0 + z1) / 2, 3) || 0], rotation: [0, 0, 0] };
}

/** Highest point of a roof's line between two places; below everything beside it. */
function roofLine(line: readonly Pair[], u0: number, u1: number): number {
  let high = -Infinity;
  for (let i = 1; i < line.length; i += 1) {
    const [p, q] = [line[i - 1]!, line[i]!], [a, b] = [Math.max(p[0], u0), Math.min(q[0], u1)];
    if (a < b) for (const u of [a, b]) high = Math.max(high, p[1] + (q[1] - p[1]) * (u - p[0]) / (q[0] - p[0]));
  }
  return high;
}

/** A wall's shop bays in runs of neighbours; a run longer than `most` is shared out evenly. */
function shopRuns({ bays }: Wall, isShop: (bay: Bay) => boolean, most: number): Bay[][] {
  const runs: Bay[][] = [];
  for (const bay of bays.filter(isShop)) {
    const last = runs.at(-1);
    if (last && last.at(-1)!.index === bay.index - 1) last.push(bay);
    else runs.push([bay]);
  }
  return runs.flatMap((run) => { const parts = Math.ceil(run.length / most); return Array.from({ length: parts }, (_, i) => run.slice(Math.round(run.length * i / parts), Math.round(run.length * (i + 1) / parts))); });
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
function drawJetty(kit: BuildingKit, doc: BuildingRecipeDocument, over: readonly Rect[], below: readonly Wall[], above: readonly Wall[], holesOf: ReadonlyMap<Wall, readonly Rect[]>): void {
  const { band } = doc.timber, f1 = above[0]!.storeys[0]!.floor, y = f1 - 0.2;
  kit.as("addition", () => {
    for (const rect of over) kit.level(band, rect, y, false, rect[1] - rect[0] < rect[3] - rect[2]);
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
  curtains: number, stream: (path: string) => RandomStream, eavesInFront: boolean, open: (id: number, u: number, rect: Rect, storey: Storey) => void,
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
    open(1 + bay.index + 100 * storey.index + 5000, bay.u, rect, storey);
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
  slots.map(({ slot, rooms }) => (slot === WALL ? style.materials.wall : slot === 1 ? style.materials.roof : (rooms && style.materials.interiorTrim) || style.materials.trim));

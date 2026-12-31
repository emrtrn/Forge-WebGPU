// A road recipe's cross-section (roads plan PRI.2): pieces left to right, the widths World Builder reads.

/** The schema repeats this and `ROAD_CONDITIONS` (features/procgen/schema.ts; tools/procgen/roadOutputs.test.ts keeps the two equal). */
export const ROAD_STRIP_KINDS = ["shoulder", "gutter", "kerb", "sidewalk", "verge", "ditch"] as const;
export type RoadStripKind = (typeof ROAD_STRIP_KINDS)[number];
/** Terrain strips widen the corridor without adding mesh. */
export const GROUND_ONLY_STRIPS: readonly RoadStripKind[] = ["verge", "ditch"];

export const ROAD_RELIEF_WANDER = 0.12;
export const ROAD_RELIEF_WALL = 0.3;
export const ROAD_RELIEF_EDGE_FADE = 0.45;

export interface RoadReliefInput {
  readonly ruts: number;
  readonly width: number;
  readonly depth: number;
  readonly centre: number;
  readonly bumps: number;
}

export type RoadRelief = RoadReliefInput;

/** What the carriageway's ground becomes under rain and wheels (engine/terrain/roadSurface.ts). */
export interface RoadSoil {
  /** The physical material it turns into when soaked; null keeps its own. */
  readonly wet: string | null;
  /** Depth of the soft layer over the compacted bed, metres; 0 keeps the material's own. */
  readonly softDepth: number;
}

/** The carriageway's painted lines; where along a road they run is engine/terrain/roadMarkings.ts's. Lengths in metres. */
export interface RoadMarkingStyle {
  readonly centre: "none" | "dashed" | "solid";
  readonly edges: boolean;
  readonly color: string;
  readonly width: number;
  /** From the carriageway's edge to the middle of the edge line. */
  readonly inset: number;
  readonly dash: number;
  readonly gap: number;
  readonly wear: number;
}

/** A concrete carriageway's joints: across it every `length` metres, and along its middle. */
export interface RoadSlabs {
  readonly length: number;
  readonly joint: number;
  readonly centre: boolean;
}

/** How far in a neglected carriageway's edge breaks away, metres, and the bed that shows there. */
export interface RoadCrumble { readonly width: number; readonly color: string }

/** How well a road is kept (PRI-K10). */
export const ROAD_CONDITIONS = ["new", "weathered", "neglected"] as const;
export type RoadCondition = (typeof ROAD_CONDITIONS)[number];

export interface RoadStripInput {
  readonly kind: RoadStripKind;
  readonly width: number;
  /** Metres relative to the carriageway edge. Ignored for terrain strips. */
  readonly height: number;
  /** Null inherits the carriageway material. */
  readonly material: string | null;
}

export interface RoadRecipeInput {
  readonly carriageway: {
    readonly lanes: number;
    readonly laneWidth: number;
    /** Width of the unbuilt centre strip in metres, included in lanes * laneWidth. */
    readonly centre: number;
    /** Rise per metre from each edge to the centre. Ignored for split carriageways. */
    readonly crown: number;
    readonly material: string | null;
    /** A surface of loose material: it spills over a hard one it meets. */
    readonly loose?: boolean;
    readonly relief?: RoadReliefInput;
    readonly soil?: RoadSoil;
    readonly markings?: RoadMarkingStyle;
    readonly slabs?: RoadSlabs;
    readonly crumble?: RoadCrumble;
    /** The surface of each condition, where they differ. */
    readonly surfaces?: Readonly<Record<RoadCondition, string | null>>;
    readonly condition?: RoadCondition;
  };
  /** Each side runs from the carriageway outward. Left is -X. */
  readonly left: readonly RoadStripInput[];
  /** Ignored when mirrored. */
  readonly right: readonly RoadStripInput[];
  readonly mirror: boolean;
  readonly edge: {
    readonly width: number;
    /** Depth of the embedded edge below ground. */
    readonly embed: number;
    /** Height of the carriageway edge above ground. */
    readonly lift: number;
  };
  readonly module: { readonly length: number; readonly ringSpacing: number };
  /** Metres of full paint beyond each mesh edge. */
  readonly paintMargin: number;
  /** Metres of levelled ground beyond each mesh edge; the paint margin when that is larger. */
  readonly groundMargin?: number;
}

export interface RoadProfilePoint { readonly x: number; readonly y: number; readonly groundBlend: number }

export interface RoadSectionPiece {
  readonly kind: "carriageway" | "edge" | RoadStripKind;
  readonly side: -1 | 0 | 1;
  /** Index into RoadSection.materials. */
  readonly material: number;
  /** At least two points in increasing X order. */
  readonly points: readonly RoadProfilePoint[];
}

export interface RoadSection {
  /** Left to right. Neighbours meet at the same X, possibly at different heights, except across the centre gap. */
  readonly pieces: readonly RoadSectionPiece[];
  /** Split wheel track intervals, including half an edge strip on either side, for plant clearance. */
  readonly tracks: readonly (readonly [number, number])[];
  /** First appearance from the left. Null selects the engine default. */
  readonly materials: readonly (string | null)[];
  readonly carriagewayWidth: number;
  /** Only when it is not what the width says ({@link sectionLanes}). */
  readonly lanes?: number;
  readonly meshExtent: readonly [number, number];
  /** Centred width of full paint. */
  readonly paintWidth: number;
  /** Centred width of the levelled ground, at least the painted one. */
  readonly groundWidth: number;
  /**
   * Centred width of the section itself (roads plan §5.1): carriageway, strips (terrain strips included) and the
   * edge strips, from the larger side. A ditch lies beyond it, and the paint margin is not part of it: paint may run past the corridor.
   */
  readonly corridorWidth: number;
  /** A ditch beside the levelled ground; it is dug only where the land rises from the road. */
  readonly ditch?: { readonly width: number; readonly depth: number };
  /** A sidewalk's inner and outer edge from the centre, the nearer side's, and its height above the ground. */
  readonly sidewalk?: { readonly from: number; readonly to: number; readonly height: number };
  /** The carriageway is loose material (roadTransitions.ts). */
  readonly loose?: true;
  readonly relief?: RoadRelief;
  readonly soil?: RoadSoil;
  readonly markings?: RoadMarkingStyle;
  readonly slabs?: RoadSlabs;
  readonly crumble?: RoadCrumble;
  /** The recipe's own condition, where a segment chooses none. */
  readonly condition?: RoadCondition;
  /** The carriageway's material asset by condition; a road's segment chooses one, else `materials` holds the recipe's own. */
  readonly surfaces?: Readonly<Record<RoadCondition, string | null>>;
}

type UnslottedPiece = Omit<RoadSectionPiece, "material"> & { readonly material: string | null };

function positive(value: number, field: string): void {
  if (!Number.isFinite(value) || value <= 0) throw new Error(`${field} must be finite and > 0`);
}

function nonNegative(value: number, field: string): void {
  if (!Number.isFinite(value) || value < 0) throw new Error(`${field} must be finite and >= 0`);
}

function sectionRelief({ relief, centre }: RoadRecipeInput["carriageway"], half: number): RoadRelief | undefined {
  if (!relief) return;
  for (const field of ["ruts", "width", "depth", "centre", "bumps"] as const) nonNegative(relief[field], `carriageway.relief.${field}`);
  if (relief.centre > 1) throw new Error("carriageway.relief.centre must be <= 1");
  if (relief.depth === 0 && relief.bumps === 0) return;
  if (centre > 0) throw new Error("carriageway.relief requires carriageway.centre to be 0");
  if (relief.depth > 0) {
    positive(relief.width, "carriageway.relief.width");
    const reach = relief.width / 2 + ROAD_RELIEF_WALL + ROAD_RELIEF_WANDER;
    if (relief.ruts < reach) throw new Error("carriageway.relief rut walls must stay on their side of the centre line");
    if (relief.ruts + reach > half - ROAD_RELIEF_EDGE_FADE) throw new Error("carriageway.relief rut walls must end before the carriageway edge fade");
  }
  return relief;
}

function edgeProfile(edge: RoadRecipeInput["edge"], x: number, y: number, direction: -1 | 1): RoadProfilePoint[] {
  const start = { x, y, groundBlend: 0 };
  const rim = { x: x + direction * edge.width * 0.85, y: Math.min(0.01, edge.lift), groundBlend: 1 };
  const end = { x: x + direction * edge.width, y: -edge.embed, groundBlend: 1 };
  // Complete the visible blend before the last strip dips below the ground.
  return direction === -1 ? [end, rim, start] : [start, rim, end];
}

function buildSide(input: RoadRecipeInput, side: -1 | 1, halfWidth: number) {
  const { carriageway, edge } = input;
  const name = side === -1 ? "left" : "right";
  const strips = input.mirror ? input.left : input[name];
  const pieces: UnslottedPiece[] = [];
  let x = side * halfWidth;
  let y = edge.lift;
  let material = carriageway.material;
  let groundWidth = 0;

  function add(kind: RoadStripKind | "edge", width: number, outerY: number, groundBlend: number): void {
    const inner = { x, y, groundBlend: 0 };
    x += side * width;
    const outer = { x, y: outerY, groundBlend };
    pieces.push({ kind, side, material, points: side === -1 ? [outer, inner] : [inner, outer] });
  }

  for (const [index, strip] of strips.entries()) {
    const label = `${name}[${index}] (${strip.kind})`;
    positive(strip.width, `${label}.width`);
    if (!Number.isFinite(strip.height)) throw new Error(`${label}.height must be finite`);
    if (GROUND_ONLY_STRIPS.includes(strip.kind)) {
      if (strip.kind !== "ditch") groundWidth += strip.width;
      else if (strip.height >= 0) throw new Error(`${label}.height must be below 0`);
      continue;
    }
    if (strips.slice(0, index).some(({ kind }) => GROUND_ONLY_STRIPS.includes(kind))) throw new Error(`${label} cannot follow a ground-only strip`);
    y = edge.lift + strip.height;
    material = strip.material ?? carriageway.material;
    add(strip.kind, strip.width, y, 0);
  }
  const points = edgeProfile(edge, x, y, side);
  pieces.push({ kind: "edge", side, material, points });
  x = points[side === -1 ? 0 : 2]!.x;
  if (side === -1) pieces.reverse();
  return { pieces, x, reach: Math.abs(x) + groundWidth };
}

/** A carriageway under 5 m has one lane, a wider one two; generated modules name their lanes only when that is wrong. */
const widthLanes = (carriagewayWidth: number): number => carriagewayWidth < 5 ? 1 : 2;
export const sectionLanes = (section: RoadSection): number => section.lanes ?? widthLanes(section.carriagewayWidth);

export function roadSection(input: RoadRecipeInput): RoadSection {
  const { carriageway, edge, paintMargin, groundMargin = 0 } = input;
  const { lanes, laneWidth, centre, crown, material: surface } = carriageway;
  if (!Number.isInteger(lanes) || lanes < 1) throw new Error("carriageway.lanes must be an integer >= 1");
  positive(laneWidth, "carriageway.laneWidth");
  nonNegative(centre, "carriageway.centre");
  nonNegative(crown, "carriageway.crown");
  positive(edge.width, "edge.width");
  nonNegative(edge.embed, "edge.embed");
  nonNegative(edge.lift, "edge.lift");
  positive(input.module.length, "module.length");
  positive(input.module.ringSpacing, "module.ringSpacing");
  nonNegative(paintMargin, "paintMargin");
  nonNegative(groundMargin, "groundMargin");

  const carriagewayWidth = lanes * laneWidth;
  const half = carriagewayWidth / 2;
  const relief = sectionRelief(carriageway, half);
  const middle: UnslottedPiece[] = [];
  const tracks: [number, number][] = [];
  const top = (x: number): RoadProfilePoint => ({ x, y: edge.lift, groundBlend: 0 });
  if (centre > 0) {
    const inner = centre / 2;
    if (edge.width > inner) throw new Error("carriageway.centre must be >= 2 * edge.width");
    if (half - inner < 0.2 - Number.EPSILON) throw new Error("carriageway.centre must leave each track at least 0.2 m wide");
    middle.push(
      { kind: "carriageway", side: -1, material: surface, points: [top(-half), top(-inner)] },
      { kind: "edge", side: -1, material: surface, points: edgeProfile(edge, -inner, edge.lift, 1) },
      { kind: "edge", side: 1, material: surface, points: edgeProfile(edge, inner, edge.lift, -1) },
      { kind: "carriageway", side: 1, material: surface, points: [top(inner), top(half)] },
    );
    const clearance = edge.width / 2;
    tracks.push([-half - clearance, -inner + clearance], [inner - clearance, half + clearance]);
  } else {
    const steps = Math.ceil(half / 0.22);
    middle.push({
      kind: "carriageway", side: 0, material: surface,
      points: relief ? Array.from({ length: 2 * steps + 1 }, (_, i) => {
        const x = (i - steps) / steps * half;
        return { x, y: edge.lift + crown * (half - Math.abs(x)), groundBlend: 0 };
      }) : [top(-half), { x: 0, y: edge.lift + crown * half, groundBlend: 0 }, top(half)],
    });
  }
  const left = buildSide(input, -1, half);
  const right = buildSide(input, 1, half);
  const materials: (string | null)[] = [];
  const pieces = [...left.pieces, ...middle, ...right.pieces].map(piece => {
    let material = materials.indexOf(piece.material);
    if (material === -1) material = materials.push(piece.material) - 1;
    return { ...piece, material };
  });
  const ditch = [...input.left, ...(input.mirror ? [] : input.right)].find(({ kind }) => kind === "ditch");
  const walks = pieces.filter(({ kind }) => kind === "sidewalk")
    .map(({ points }) => ({ from: Math.min(...points.map(({ x }) => Math.abs(x))), to: Math.max(...points.map(({ x }) => Math.abs(x))), height: Math.max(...points.map(({ y }) => y)) })).sort((a, b) => a.from - b.from);
  const reach = Math.max(-left.x, right.x);
  const paintWidth = 2 * (reach + paintMargin);
  return {
    pieces, tracks, materials, carriagewayWidth, ...(lanes !== widthLanes(carriagewayWidth) ? { lanes } : {}), meshExtent: [left.x, right.x], paintWidth,
    groundWidth: 2 * (reach + Math.max(paintMargin, groundMargin)),
    corridorWidth: 2 * Math.max(left.reach, right.reach),
    ...(carriageway.loose ? { loose: true as const } : {}),
    ...(relief ? { relief } : {}),
    ...(carriageway.soil ? { soil: carriageway.soil } : {}),
    ...(carriageway.markings ? { markings: carriageway.markings } : {}),
    ...(carriageway.slabs ? { slabs: carriageway.slabs } : {}),
    ...(carriageway.crumble ? { crumble: carriageway.crumble } : {}),
    ...(carriageway.surfaces ? { surfaces: carriageway.surfaces } : {}),
    ...(carriageway.condition && carriageway.condition !== "new" ? { condition: carriageway.condition } : {}),
    ...(walks.length ? { sidewalk: walks[0]! } : {}),
    ...(ditch ? { ditch: { width: ditch.width, depth: -ditch.height } } : {}),
  };
}

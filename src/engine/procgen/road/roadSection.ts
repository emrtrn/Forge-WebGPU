// A road recipe's cross-section (roads plan PRI.2): pieces left to right, the widths World Builder reads.

/** The schema repeats them (features/procgen/schema.ts; tools/procgen/roadOutputs.test.ts keeps the two equal). */
export const ROAD_STRIP_KINDS = ["shoulder", "gutter", "kerb", "sidewalk", "verge", "ditch"] as const;
export type RoadStripKind = (typeof ROAD_STRIP_KINDS)[number];
/** Terrain strips widen the corridor without adding mesh. */
export const GROUND_ONLY_STRIPS: readonly RoadStripKind[] = ["verge", "ditch"];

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
    /** Rise per metre from each edge to the centre. */
    readonly crown: number;
    readonly material: string | null;
  };
  /** Each side runs from the carriageway outward. Left is -X. */
  readonly left: readonly RoadStripInput[];
  /** Ignored when mirrored. */
  readonly right: readonly RoadStripInput[];
  readonly mirror: boolean;
  readonly edge: {
    readonly width: number;
    /** Depth of the outer edge below ground. */
    readonly embed: number;
    /** Height of the carriageway edge above ground. */
    readonly lift: number;
  };
  readonly module: { readonly length: number; readonly ringSpacing: number };
  /** Metres of full paint beyond each mesh edge. */
  readonly paintMargin: number;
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
  /** Left to right. Neighbours meet at the same X, possibly at different heights. */
  readonly pieces: readonly RoadSectionPiece[];
  /** First appearance from the left. Null selects the engine default. */
  readonly materials: readonly (string | null)[];
  readonly carriagewayWidth: number;
  readonly meshExtent: readonly [number, number];
  /** Centred width for spline deformation and paint. */
  readonly paintWidth: number;
  /**
   * Centred width of the section itself (roads plan §5.1): carriageway, strips (terrain strips included) and the
   * edge strips, from the larger side. The paint margin is not part of it: paint may run past the corridor.
   */
  readonly corridorWidth: number;
}

type UnslottedPiece = Omit<RoadSectionPiece, "material"> & { readonly material: string | null };

function positive(value: number, field: string): void {
  if (!Number.isFinite(value) || value <= 0) throw new Error(`${field} must be finite and > 0`);
}

function nonNegative(value: number, field: string): void {
  if (!Number.isFinite(value) || value < 0) throw new Error(`${field} must be finite and >= 0`);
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
      groundWidth += strip.width;
      continue;
    }
    if (groundWidth > 0) throw new Error(`${label} cannot follow a ground-only strip`);
    y = edge.lift + strip.height;
    material = strip.material ?? carriageway.material;
    add(strip.kind, strip.width, y, 0);
  }
  const rim = { x: x + side * edge.width * 0.85, y: Math.min(0.01, edge.lift), groundBlend: 1 };
  const edgeStart = { x, y, groundBlend: 0 };
  x += side * edge.width;
  const edgeEnd = { x, y: -edge.embed, groundBlend: 1 };
  // Complete the visible blend before the last strip dips below the ground.
  pieces.push({ kind: "edge", side, material, points: side === -1 ? [edgeEnd, rim, edgeStart] : [edgeStart, rim, edgeEnd] });
  if (side === -1) pieces.reverse();
  return { pieces, x, reach: Math.abs(x) + groundWidth };
}

export function roadSection(input: RoadRecipeInput): RoadSection {
  const { carriageway, edge, paintMargin } = input;
  const { lanes, laneWidth, crown } = carriageway;
  if (!Number.isInteger(lanes) || lanes < 1) throw new Error("carriageway.lanes must be an integer >= 1");
  positive(laneWidth, "carriageway.laneWidth");
  nonNegative(crown, "carriageway.crown");
  positive(edge.width, "edge.width");
  nonNegative(edge.embed, "edge.embed");
  nonNegative(edge.lift, "edge.lift");
  positive(input.module.length, "module.length");
  positive(input.module.ringSpacing, "module.ringSpacing");
  nonNegative(paintMargin, "paintMargin");

  const carriagewayWidth = lanes * laneWidth;
  const half = carriagewayWidth / 2;
  const left = buildSide(input, -1, half);
  const right = buildSide(input, 1, half);
  const centre: UnslottedPiece = {
    kind: "carriageway", side: 0, material: carriageway.material,
    points: [
      { x: -half, y: edge.lift, groundBlend: 0 },
      { x: 0, y: edge.lift + crown * half, groundBlend: 0 },
      { x: half, y: edge.lift, groundBlend: 0 },
    ],
  };
  const materials: (string | null)[] = [];
  const pieces = [...left.pieces, centre, ...right.pieces].map(piece => {
    let material = materials.indexOf(piece.material);
    if (material === -1) material = materials.push(piece.material) - 1;
    return { ...piece, material };
  });
  const paintWidth = 2 * (Math.max(-left.x, right.x) + paintMargin);
  return {
    pieces, materials, carriagewayWidth, meshExtent: [left.x, right.x], paintWidth,
    corridorWidth: 2 * Math.max(left.reach, right.reach),
  };
}

// Ported from Forge WebGL engine/terrain/terrainLod.ts @ forge-webgl-final (04b5fb23); docs/PORT_LOG.md §2.
import { worldCellsInRadius } from "../../core/grid/worldGrid.ts";
import { terrainTileWorldSize, tileKey, type TerrainWorldBounds, type WorldTerrainDef } from "./terrainTypes.ts";

/** CDLOD selection in world coordinates; level 0 is one patch over a leaf. */
export type TerrainLodWorld = Pick<WorldTerrainDef, "tileQuads" | "spacing" | "tilesX" | "tilesZ" | "origin">;

export interface TerrainLodOptions {
  patchQuads?: number;
  leafSize?: number;
  range0?: number;
  levels?: number;
  morphStartRatio?: number;
  /** Drawn X/Z footprint; padded legacy tiles can be larger than the authored grid. */
  extent?: readonly [number, number];
}

export interface TerrainLodSettings {
  patchQuads: number;
  leafSize: number;
  range0: number;
  levels: number;
  morphStartRatio: number;
  tileLevel: number;
}

export interface TerrainLodBox {
  minX: number;
  minY: number;
  minZ: number;
  maxX: number;
  maxY: number;
  maxZ: number;
}

/** Heights relative to world.origin[1]; bounds must contain every child/sample. */
export type TerrainNodeHeights = (level: number, ix: number, iz: number) => { min: number; max: number };
export type TerrainLodVisibility = (box: TerrainLodBox) => boolean;
export type TerrainMorphRange = readonly [start: number, end: number];

/**
 * Track-detail refinement (TERRAIN_DEFORMATION Faz 3, research A5): inside this
 * rectangle a level-0 node may split into up to `levels` finer levels (each
 * halves the vertex spacing; level −k has `leafSize / 2^k` nodes), still by
 * camera distance with the usual doubling ranges. Outside it the selection is
 * unchanged. Rectangle in the selector's world frame (X/Z).
 */
export interface TerrainLodDetail {
  readonly minX: number;
  readonly minZ: number;
  readonly maxX: number;
  readonly maxZ: number;
  /** Extra levels below 0, at most {@link TERRAIN_LOD_MAX_DETAIL_LEVELS}; 0 turns refinement off. */
  readonly levels: number;
  /** Reference range for negative levels only. At level -1 the range is half this value. */
  readonly range0?: number;
  /** Metres the drawn surface may move off the authored heights here (track depth, berm); widens node boxes. */
  readonly margin?: number;
  /** Small water beds use a fixed topology so CPU clipping and the rendered mud agree. */
  readonly fixed?: readonly { minX: number; minZ: number; maxX: number; maxZ: number; levels: number }[];
}

/** Deepest track refinement: 1 m tiles reach 0.125 m, the deformation field's cell. */
export const TERRAIN_LOD_MAX_DETAIL_LEVELS = 3;

/** Absolute heights in the selector frame and cumulative signed displacements. */
export interface TerrainRegionalPatch {
  readonly levels: number;
  readonly min: number;
  readonly max: number;
  readonly lower: number;
  readonly raise: number;
}

/** A source never changes its answers: an edit or a new placement makes a new one. */
export interface TerrainRegionalLod {
  /** Minimum end of the refined bands, including room for the displacement fade. */
  readonly range?: number;
  query(box: TerrainWorldBounds): TerrainRegionalPatch | null;
}

export interface TerrainLodNode {
  /** Quadtree level; negative for detail or its transition to the base grid. */
  level: number;
  ix: number;
  iz: number;
  offsetX: number;
  offsetZ: number;
  /** Nominal square size. At world edges, the renderer clips to `box`. */
  size: number;
  box: TerrainLodBox;
  morphRange: TerrainMorphRange;
  /** minX, maxX, minZ, maxZ: collapse a fine edge (+1), hold a coarse edge (-1). */
  edgeMorph?: readonly [number, number, number, number];
  /** False for a child outside its own range, drawn at its parent's resolution. */
  inRange: boolean;
  /** Fully morphed tile-level nodes already match the global map's grid. */
  needsTileSlot: boolean;
  tileKey: string | null;
}

export function createTerrainLodSettings(world: TerrainLodWorld, options: TerrainLodOptions = {}): TerrainLodSettings {
  const patchQuads = options.patchQuads ?? 32;
  const leafSize = options.leafSize ?? patchQuads * world.spacing;
  const tileSize = terrainTileWorldSize(world);
  const tileLevel = Math.log2(tileSize / leafSize);
  const levels = options.levels ?? Math.max(tileLevel + 2, Math.ceil(Math.log2(Math.max(world.tilesX, world.tilesZ) * tileSize / leafSize)) + 1);
  const range0 = options.range0 ?? 4 * leafSize;
  const morphStartRatio = options.morphStartRatio ?? 0.7;
  if (!Number.isInteger(patchQuads) || patchQuads < 2 || !Number.isInteger(Math.log2(patchQuads)) || patchQuads > world.tileQuads) {
    throw new Error("Terrain LOD patchQuads must be a power of two in 2..tileQuads");
  }
  if (!Number.isFinite(leafSize) || leafSize <= 0 || !Number.isInteger(tileLevel) || tileLevel < 0) {
    throw new Error("Terrain LOD leafSize must divide the tile size by a power of two");
  }
  if (![world.tilesX, world.tilesZ].every((count) => Number.isSafeInteger(count) && count > 0)
    || !Number.isInteger(levels) || levels < tileLevel + 2 || levels > 32) {
    throw new Error("Terrain LOD needs positive tile counts and tileLevel + 2..32 levels (including a global root)");
  }
  if (!Number.isFinite(range0 * 2 ** (levels - 1)) || range0 <= 0 || !(morphStartRatio >= 0 && morphStartRatio < 1)) {
    throw new Error("Terrain LOD ranges must be finite and positive; morphStartRatio must be in [0, 1)");
  }
  return { patchQuads, leafSize, range0, levels, morphStartRatio, tileLevel };
}

/** Non-throwing warning for OPEN_WORLD_PLAN K2's strict 3D diagonal bound. */
export function validateTerrainLodRange(
  settings: Pick<TerrainLodSettings, "leafSize" | "range0">,
  maxRelief: number,
  nodeSize = settings.leafSize,
): string | null {
  if (![settings.leafSize, settings.range0, nodeSize].every((value) => Number.isFinite(value) && value > 0)
    || !Number.isFinite(maxRelief) || maxRelief < 0) {
    return "Terrain LOD range validation needs positive finite sizes/range0 and non-negative finite relief";
  }
  const ratio = settings.range0 / settings.leafSize;
  const minimum = 2 * Math.sqrt(2 + (maxRelief / nodeSize) ** 2);
  return ratio > minimum ? null
    : `Terrain LOD range0/leaf (${ratio}) must be > ${minimum} for H/size = ${maxRelief / nodeSize}; neighbouring LODs may differ by more than 1`;
}

export function terrainLodRanges(settings: Pick<TerrainLodSettings, "range0" | "levels">): number[] {
  return Array.from({ length: settings.levels }, (_, level) => settings.range0 * 2 ** level);
}

/** Matches the spike: end just inside the range, with no morph on the root. */
export function terrainLodMorphRanges(settings: TerrainLodSettings): TerrainMorphRange[] {
  const ranges = terrainLodRanges(settings);
  return ranges.map((range, level) => {
    if (level === settings.levels - 1) return [1e9, 1e9 + 1];
    const previous = level > 0 ? ranges[level - 1]! : 0;
    const end = range * 0.99;
    return [previous + (end - previous) * settings.morphStartRatio, end];
  });
}

/**
 * Morph range of detail level `level` (−1 … −`detailLevels`): the doubling
 * ranges continue below level 0 (`range0 × 2^level`), and the finest detail
 * level starts its morph from 0 the way level 0 does without detail. Level 0
 * keeps its own range, so a node outside the rectangle draws exactly as before.
 */
export function terrainLodDetailMorphRange(
  settings: Pick<TerrainLodSettings, "range0" | "morphStartRatio">,
  level: number,
  detailLevels: number,
): TerrainMorphRange {
  const end = settings.range0 * 2 ** level * 0.99;
  const previous = level > -detailLevels ? settings.range0 * 2 ** (level - 1) : 0;
  return [previous + (end - previous) * settings.morphStartRatio, end];
}

/** Vertex shader's clamped linear factor, using the unmorphed vertex distance. */
export function terrainMorphFactor(distance: number, [start, end]: TerrainMorphRange): number {
  return Math.max(0, Math.min(1, (distance - start) / (end - start)));
}

function boxDistanceSquared(box: TerrainLodBox, camera: readonly [number, number, number]): number {
  const dx = Math.max(box.minX - camera[0], 0, camera[0] - box.maxX);
  const dy = Math.max(box.minY - camera[1], 0, camera[1] - box.maxY);
  const dz = Math.max(box.minZ - camera[2], 0, camera[2] - box.maxZ);
  return dx * dx + dy * dy + dz * dz;
}

/** Nodes along one side of the finest grid a node key can tell apart. */
const NODE_SPAN = 2 ** 22;
const fixedMorph: TerrainMorphRange = [1e20, 2e20];

/** Visit each shared edge from the fine side, or the positive side for equal
 * grids. Work in quadtree indices so non-integral world origins are harmless. */
function sharedEdges(nodes: TerrainLodNode[], visit: (a: TerrainLodNode, b: TerrainLodNode, edge: number) => void): void {
  // Include the neighbour just beyond the last column. A numeric row key
  // avoids allocating four or more strings per patch on every balance pass.
  let stride = 1;
  for (const node of nodes) stride = Math.max(stride, node.ix + 2);
  const grids = new Map<number, Map<number, TerrainLodNode>>();
  let top = -Infinity;
  for (const node of nodes) {
    let grid = grids.get(node.level);
    if (!grid) grids.set(node.level, grid = new Map());
    grid.set(node.iz * stride + node.ix, node);
    top = Math.max(top, node.level);
  }
  for (const node of nodes) {
    for (let edge = 0; edge < 4; edge++) {
      const vertical = edge < 2, positive = edge % 2 === 1;
      let x = node.ix + (vertical ? positive ? 1 : -1 : 0);
      let z = node.iz + (vertical ? 0 : positive ? 1 : -1);
      if (x < 0 || z < 0) continue;
      for (let level = node.level; level <= top; level++) {
        const neighbour = grids.get(level)?.get(z * stride + x);
        if (neighbour) {
          if (positive || level > node.level) visit(node, neighbour, edge);
          break;
        }
        // Ascend only while the ancestor's near edge stays on this line.
        if ((vertical ? x : z) % 2 !== (positive ? 0 : 1)) break;
        x = Math.floor(x / 2);
        z = Math.floor(z / 2);
      }
    }
  }
}

function stitchEdges(nodes: TerrainLodNode[]): void {
  const flags = new Map<TerrainLodNode, [number, number, number, number]>();
  const mark = (node: TerrainLodNode, edge: number, morph: number) => {
    let edges = flags.get(node);
    if (!edges) flags.set(node, edges = [0, 0, 0, 0]);
    edges[edge] = morph;
    node.edgeMorph = edges;
  };
  sharedEdges(nodes, (a, b, edge) => {
    if (a.level !== b.level) {
      mark(a, edge, 1);
      mark(b, edge ^ 1, -1);
    } else if (a.morphRange[0] !== b.morphRange[0] || a.morphRange[1] !== b.morphRange[1]) {
      // Same level, but a fixed bed or a shorter snow/track band on one side.
      mark(a, edge, -1);
      mark(b, edge ^ 1, -1);
    }
  });
}

/**
 * The edges (bit 0 minX, 1 maxX, 2 minZ, 3 maxZ) where two drawn surfaces can part, by node. Equal grids share their
 * vertices and stitched edges meet at them; a skirt there would only be drawn over. `standIn`: drawn from the coarser global map.
 */
export function terrainSkirtEdges(nodes: TerrainLodNode[], standIn: ReadonlySet<TerrainLodNode>): ReadonlyMap<TerrainLodNode, number> {
  const bits = new Map<TerrainLodNode, number>();
  const mark = (node: TerrainLodNode, edge: number) => bits.set(node, (bits.get(node) ?? 0) | 1 << edge);
  sharedEdges(nodes, (a, b, edge) => {
    const loose = (a.level < 0 || b.level < 0) && !a.edgeMorph?.[edge]
      && (a.level !== b.level || a.morphRange[0] !== b.morphRange[0] || a.morphRange[1] !== b.morphRange[1]);
    if (!loose && standIn.has(a) === standIn.has(b)) return;
    mark(a, edge);
    mark(b, edge ^ 1);
  });
  return bits;
}

export class TerrainLodSelector {
  readonly settings: TerrainLodSettings;
  readonly ranges: readonly number[];
  readonly morphRanges: readonly TerrainMorphRange[];
  readonly extentX: number;
  readonly extentZ: number;

  // Constructor parameter properties in Forge, spelled out here (this repo
  // allows only erasable TypeScript syntax: Node type stripping).
  readonly world: TerrainLodWorld;
  private readonly heights: TerrainNodeHeights;
  /** The regional source's answer by node: the same nodes ask again at every selection. */
  private readonly patches = new Map<number, TerrainRegionalPatch | null>();
  private patchSource: TerrainRegionalLod | null = null;
  constructor(
    world: TerrainLodWorld,
    heights: TerrainNodeHeights,
    options: TerrainLodOptions = {},
  ) {
    this.world = world;
    this.heights = heights;
    this.settings = createTerrainLodSettings(world, options);
    this.ranges = terrainLodRanges(this.settings);
    this.morphRanges = terrainLodMorphRanges(this.settings);
    const tileSize = terrainTileWorldSize(world);
    const [extentX, extentZ] = options.extent ?? [world.tilesX * tileSize, world.tilesZ * tileSize];
    if (![extentX, extentZ].every((value) => Number.isFinite(value) && value > 0)) {
      throw new Error("Terrain LOD extent must be finite and positive");
    }
    this.extentX = Math.min(extentX, world.tilesX * tileSize);
    this.extentZ = Math.min(extentZ, world.tilesZ * tileSize);
  }

  /** Detail levels (< 0) take their level-0 ancestor's height bounds. */
  nodeBox(level: number, ix: number, iz: number): TerrainLodBox {
    const size = this.settings.leafSize * 2 ** level;
    const height = level < 0
      ? this.heights(0, Math.floor(ix / 2 ** -level), Math.floor(iz / 2 ** -level))
      : this.heights(level, ix, iz);
    return {
      minX: this.world.origin[0] + ix * size,
      minY: this.world.origin[1] + height.min,
      minZ: this.world.origin[2] + iz * size,
      maxX: this.world.origin[0] + Math.min((ix + 1) * size, this.extentX),
      maxY: this.world.origin[1] + height.max,
      maxZ: this.world.origin[2] + Math.min((iz + 1) * size, this.extentZ),
    };
  }

  private regionalPatch(source: TerrainRegionalLod, level: number, ix: number, iz: number, box: TerrainLodBox): TerrainRegionalPatch | null {
    if (source !== this.patchSource) {
      this.patches.clear();
      this.patchSource = source;
    }
    const key = ((level + TERRAIN_LOD_MAX_DETAIL_LEVELS) * NODE_SPAN + ix) * NODE_SPAN + iz;
    let patch = this.patches.get(key);
    if (patch === undefined) {
      patch = source.query(box);
      // Bound retained misses as the camera travels across a large world.
      if (this.patches.size >= 16384) this.patches.clear();
      this.patches.set(key, patch);
    }
    return patch;
  }

  select(
    camera: readonly [number, number, number],
    visible: TerrainLodVisibility = () => true,
    detail: TerrainLodDetail | null = null,
    regional: TerrainRegionalLod | null = null,
  ): TerrainLodNode[] {
    let nodes: TerrainLodNode[] = [];
    const { leafSize, levels, tileLevel, range0 } = this.settings;
    const tileSize = terrainTileWorldSize(this.world);
    const width = this.extentX;
    const depth = this.extentZ;
    const detailLevels = detail && [detail.minX, detail.minZ, detail.maxX, detail.maxZ].every(Number.isFinite)
      && detail.maxX > detail.minX && detail.maxZ > detail.minZ
      ? Math.max(0, Math.min(TERRAIN_LOD_MAX_DETAIL_LEVELS, Math.floor(detail.levels))) : 0;
    const margin = detail && Number.isFinite(detail.margin) ? Math.max(0, detail.margin!) : 0;
    const inDetail = (box: TerrainLodBox): boolean => detailLevels > 0
      && box.minX < detail!.maxX && box.maxX > detail!.minX && box.minZ < detail!.maxZ && box.maxZ > detail!.minZ;
    const detailRange0 = detail?.range0 !== undefined && Number.isFinite(detail.range0) && detail.range0 > 0
      ? Math.min(detail.range0, range0) : range0;
    const detailMorph = { range0: detailRange0, morphStartRatio: this.settings.morphStartRatio };
    const range = (level: number): number => level >= 0 ? this.ranges[level]! : detailRange0 * 2 ** level;
    // The regional grid reserves two base intervals past its displacement fade.
    // A shorter road quality range must shorten the hold too: an inverted morph
    // interval would collapse the nearest vertices onto the parent grid.
    const regionalRange = (level: number) => Math.max(regional?.range ?? 26 * this.world.spacing, range0 * 2 ** level);
    const regionalMorph = (level: number): TerrainMorphRange => {
      const limit = regionalRange(level), end = limit * 0.99;
      const hold = Math.min(24 * this.world.spacing, limit - 2 * this.world.spacing);
      return [Math.max(hold, end * this.settings.morphStartRatio), end];
    };
    // A bed pins whole patches. Reserve enough space outside their snapped
    // bounds for 2:1 transitions, so balancing a finer source cannot subdivide
    // the triangles used by water clipping.
    const beds = detail?.fixed?.map(bed => {
      const depth = Math.max(0, Math.min(TERRAIN_LOD_MAX_DETAIL_LEVELS, Math.floor(bed.levels)));
      const size = leafSize * 2 ** -depth;
      const [x, , z] = this.world.origin;
      return {
        depth, size,
        minX: x + Math.floor((bed.minX - x) / size) * size,
        minZ: z + Math.floor((bed.minZ - z) / size) * size,
        maxX: x + Math.ceil((bed.maxX - x) / size) * size,
        maxZ: z + Math.ceil((bed.maxZ - z) / size) * size,
      };
    });
    const fixedDepth = (box: TerrainLodBox): number => {
      let depth = -1;
      if (beds) for (const bed of beds) {
        if (box.minX < bed.maxX && box.maxX > bed.minX && box.minZ < bed.maxZ && box.maxZ > bed.minZ) {
          depth = Math.max(depth, bed.depth);
        }
      }
      return depth;
    };
    const bordersBed = (box: TerrainLodBox, size: number) => beds?.some(bed => {
      const pad = bed.size - size;
      return pad > 0 && box.minX < bed.maxX + pad && box.maxX > bed.minX - pad
        && box.minZ < bed.maxZ + pad && box.maxZ > bed.minZ - pad;
    });
    const emit = (level: number, ix: number, iz: number, box: TerrainLodBox, inRange: boolean, morphRange: TerrainMorphRange): void => {
      const needsTileSlot = morphRange === fixedMorph || level <= tileLevel && (level < tileLevel || inRange);
      const size = leafSize * 2 ** level;
      nodes.push({
        level, ix, iz, offsetX: box.minX, offsetZ: box.minZ, size, box,
        morphRange,
        inRange, needsTileSlot,
        tileKey: needsTileSlot ? tileKey(Math.floor(ix * size / tileSize), Math.floor(iz * size / tileSize)) : null,
      });
    };
    const visit = (level: number, ix: number, iz: number): void => {
      const size = leafSize * 2 ** level;
      if (ix * size >= width || iz * size >= depth) return;
      let box = this.nodeBox(level, ix, iz);
      const patch = regional && this.regionalPatch(regional, level, ix, iz, box);
      if (patch) {
        box.minY = Math.min(box.minY, patch.min) + patch.lower;
        box.maxY = Math.max(box.maxY, patch.max) + patch.raise;
      }
      const refinable = inDetail(box);
      const fixed = fixedDepth(box);
      if ((refinable || fixed >= 0) && margin > 0) box = { ...box, minY: box.minY - margin, maxY: box.maxY + margin };
      if (!visible(box)) return;
      const distanceSquared = boxDistanceSquared(box, camera);
      const split = fixed >= 0 ? level > -fixed
        : level > 0 ? distanceSquared <= range(level - 1) ** 2
        : (refinable && level > -detailLevels && distanceSquared <= range(level - 1) ** 2)
          || (patch && level > -patch.levels && distanceSquared <= regionalRange(level - 1) ** 2);
      if (!split || (fixed < 0 && level < 0 && bordersBed(box, size))) {
        const useRegion = level < 0 && patch && level >= -patch.levels;
        const inRange = distanceSquared <= (useRegion ? regionalRange(level) : range(level)) ** 2;
        const morph = fixed >= 0 ? fixedMorph : level >= 0 ? this.morphRanges[level]!
          : useRegion ? regionalMorph(level) : terrainLodDetailMorphRange(detailMorph, level, detailLevels);
        // Roots always cover the horizon, even outside the finite top range.
        emit(level, ix, iz, box, level === levels - 1 || inRange, morph);
        return;
      }
      for (let child = 0; child < 4; child += 1) {
        visit(level - 1, ix * 2 + (child & 1), iz * 2 + (child >> 1));
      }
    };
    const top = levels - 1;
    const rootSize = leafSize * 2 ** top;
    for (let iz = 0; iz < Math.ceil(depth / rootSize); iz += 1) {
      for (let ix = 0; ix < Math.ceil(width / rootSize); ix += 1) visit(top, ix, iz);
    }
    if (regional || detail?.fixed?.length) {
      // A regional boundary can skip several distance bands. Refine the
      // coarse side until each edge can be joined by one odd-vertex collapse.
      for (;;) {
        const split = new Set<TerrainLodNode>();
        sharedEdges(nodes, (a, b) => {
          if (b.level > a.level + (a.morphRange === fixedMorph ? 0 : 1)) split.add(b);
        });
        if (!split.size) break;
        const previous = nodes;
        nodes = [];
        for (const node of previous) {
          if (!split.has(node)) nodes.push(node);
          else for (let child = 0; child < 4; child++) {
            visit(node.level - 1, node.ix * 2 + (child & 1), node.iz * 2 + (child >> 1));
          }
        }
      }
      stitchEdges(nodes);
    }
    return nodes;
  }
}

/**
 * Conservative horizontal tile-box distance, independent of camera altitude or
 * visibility. Ordered near to far (ties by Z/X), ready for a loading queue.
 * Radius 4 tiles gives about 67 tiles; the exact count varies within a tile.
 */
export function terrainResidentTileKeys(
  world: TerrainLodWorld,
  settings: TerrainLodSettings,
  camera: readonly [number, number, number],
): string[] {
  const grid = { cellSize: terrainTileWorldSize(world), origin: [world.origin[0], world.origin[2]] as const };
  const radius = settings.range0 * 2 ** settings.tileLevel;
  return worldCellsInRadius(grid, camera[0], camera[2], radius)
    .filter(({ x, z }) => x >= 0 && z >= 0 && x < world.tilesX && z < world.tilesZ)
    .map(({ x, z }) => tileKey(x, z));
}

// Lake water lines for surface materials (PLE-03): a rock standing in a lake takes a wet, mossy band at the
// water line from its material's `variation.waterline` group. The material reads the lake's level from a small
// page-wide table, one entry per lake: its shore's bounds widened by a margin, and its level. Nothing of the
// water's own drawing reads it (render/water/** is untouched); the lakes come from the lake shape registry the
// water binding publishes (engine/water/ecosystem/lakeShapes.ts).
//
// A point in no lake's box reads a level far below the world, so the band never shows there. Boxes are bounds,
// not the shore: a rock beside a lake at the lake's own height inside its box takes the band too (it stands on
// the shore). Where boxes overlap the last lake wins. Up to MAX_LAKES lakes; more are left out with a warning.

import { float, Fn, If, int, Loop, positionWorld, uniformArray } from "three/tsl";
import { Vector4, type Node } from "three/webgpu";

export const WATER_LINE_MAX_LAKES = 16;
/** Metres the shore's bounds grow by: a rock on the shore straddles the line. */
const MARGIN = 4;
/** What a point outside every lake reads. */
export const NO_WATER_LEVEL = -1e6;

interface LakeLine {
  readonly level: number;
  /** World X/Z shore segments, four floats each. */
  readonly shore: ArrayLike<number>;
}

/** What the table reads: the lake shape registry's shape. */
export interface WaterLineRegistry {
  all(): readonly { readonly input: LakeLine }[];
  subscribe(listener: () => void): () => void;
}

const bounds = Array.from({ length: WATER_LINE_MAX_LAKES }, () => new Vector4(1, 1, 0, 0));
const levels = Array.from({ length: WATER_LINE_MAX_LAKES }, () => new Vector4(NO_WATER_LEVEL, 0, 0, 0));
const sources = new Map<WaterLineRegistry, readonly LakeLine[]>();
type Vec4Array = { element(index: Node<"int">): Node<"vec4"> };
let nodes: { bounds: Vec4Array; levels: Vec4Array } | null = null;
let warned = false;

function write(): void {
  const lakes = [...sources.values()].flat();
  if (lakes.length > WATER_LINE_MAX_LAKES && !warned) {
    warned = true;
    console.warn(`forge render: ${lakes.length} lakes, water lines on the first ${WATER_LINE_MAX_LAKES}`);
  }
  for (let slot = 0; slot < WATER_LINE_MAX_LAKES; slot += 1) {
    const lake = lakes[slot];
    let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
    if (lake) {
      for (let i = 0; i + 1 < lake.shore.length; i += 2) {
        minX = Math.min(minX, lake.shore[i]!); maxX = Math.max(maxX, lake.shore[i]!);
        minZ = Math.min(minZ, lake.shore[i + 1]!); maxZ = Math.max(maxZ, lake.shore[i + 1]!);
      }
    }
    if (lake && minX <= maxX) {
      bounds[slot]!.set(minX - MARGIN, minZ - MARGIN, maxX + MARGIN, maxZ + MARGIN);
      levels[slot]!.set(lake.level, 0, 0, 0);
    } else {
      bounds[slot]!.set(1, 1, 0, 0);
      levels[slot]!.set(NO_WATER_LEVEL, 0, 0, 0);
    }
  }
}

/** Keeps the table in step with a world's lakes until the returned function is called. */
export function trackWaterLines(registry: WaterLineRegistry): () => void {
  const read = (): void => {
    sources.set(registry, registry.all().map(({ input }) => ({ level: input.level, shore: input.shore })));
    write();
  };
  read();
  const unsubscribe = registry.subscribe(read);
  return () => {
    unsubscribe();
    sources.delete(registry);
    write();
  };
}

/** The level of the lake whose box holds world X/Z, or {@link NO_WATER_LEVEL}. */
export function lakeWaterLevel(x: Node<"float">, z: Node<"float">): Node<"float"> {
  nodes ??= { bounds: uniformArray(bounds, "vec4") as unknown as Vec4Array, levels: uniformArray(levels, "vec4") as unknown as Vec4Array };
  const { bounds: boxes, levels: heights } = nodes;
  const level = float(NO_WATER_LEVEL).toVar("forgeLakeLevel");
  Loop({ start: int(0), end: int(WATER_LINE_MAX_LAKES), type: "int", condition: "<" }, ({ i }) => {
    const box = boxes.element(i as Node<"int">);
    If(x.greaterThanEqual(box.x).and(z.greaterThanEqual(box.y)).and(x.lessThanEqual(box.z)).and(z.lessThanEqual(box.w)), () => {
      level.assign(heights.element(i as Node<"int">).x);
    });
  });
  return level;
}

/** Shared by the rock's wet band and its weather response. Build the table loop in the fragment stack. */
export const heightAboveLake = Fn(() => positionWorld.y.sub(lakeWaterLevel(positionWorld.x, positionWorld.z)))();

/** Test hook: the table's slots as written. */
export function waterLineTable(): { bounds: readonly Vector4[]; levels: readonly Vector4[] } {
  return { bounds, levels };
}

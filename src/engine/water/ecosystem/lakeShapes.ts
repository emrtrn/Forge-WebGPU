/**
 * The lakes' shapes as the water binding built them (PLE-01, K-PLE-2): what a lake ecosystem needs to build
 * the lake's water field, published once per lake build. The water binding owns the geometry; the field is
 * built lazily by whoever grows an ecosystem on the lake (foliage), so a lake without one pays nothing.
 */
import { createServiceKey, type ActorId, type Services } from "../../../core/index.ts";
import { CooperativeWork } from "../../work/cooperativeWork.ts";
import { lakeWaterFieldSteps, type LakeWaterField, type LakeWaterFieldInput } from "./lakeWaterField.ts";
import { createBodyShapeStore, type BodyShape, type BodyShapeStore } from "./bodyShapes.ts";
import type { LakeFloatingWaves } from "./lakeFloating.ts";
import type { LakeClarity } from "./lakeSubmerged.ts";

export interface LakeShape extends BodyShape {
  readonly lake: ActorId;
  /** The terrain actor the lake fills. */
  readonly terrain: ActorId;
  /** Live water binding state, independent of the shape version and its listeners. */
  iceAmount?: number;
  /** Grid, heights (world), level, connected wet triangles and world shore segments. */
  readonly input: LakeWaterFieldInput;
  /** The lake's surface waves (PLE-04: floating plants ride them); absent: still water. */
  readonly waves?: LakeFloatingWaves;
  /** How clearly the bed shows through the water (PLE-05: submerged plants grow no deeper than it shows). */
  readonly clarity?: LakeClarity;
}

export interface LakeShapeRegistry extends Omit<BodyShapeStore<LakeShape, LakeWaterField>, "derived"> {
  /**
   * The shape's water field, built once per shape version off the frame (cooperative) and shared by its
   * consumers (the ecosystem's foliage, the editor's view). Rejects if the shape is replaced or removed first.
   */
  field(shape: LakeShape): Promise<LakeWaterField>;
  /** The water binding's clock, set every frame it syncs: what rides the lakes' waves stays in their phase. */
  tick(frame: object, seconds: number): void;
  /** The waves' seconds in `frame`: the clock's, or the clock plus `dt` when the water has not ticked this frame yet. */
  seconds(frame: object, dt: number): number;
}

export const LakeShapesKey = createServiceKey<LakeShapeRegistry>("forge.water.lakeShapes");

export function createLakeShapeRegistry(): LakeShapeRegistry {
  const { derived, ...store } = createBodyShapeStore<LakeShape, LakeWaterField>(({ lake }) => lake,
    (shape, signal) => new CooperativeWork({ signal }).run("lake-field", lakeWaterFieldSteps(shape.input)));
  let clock = 0;
  let ticked: object | null = null;
  return {
    ...store,
    field: derived,
    tick(frame, seconds) {
      ticked = frame;
      clock = seconds;
    },
    seconds: (frame, dt) => (ticked === frame ? clock : clock + Math.max(0, dt)),
  };
}

/** The world's registry, provided on first use by either side (water or foliage binding). */
export function lakeShapes(services: Services): LakeShapeRegistry {
  const existing = services.get(LakeShapesKey);
  if (existing) return existing;
  const created = createLakeShapeRegistry();
  services.provide(LakeShapesKey, created);
  return created;
}

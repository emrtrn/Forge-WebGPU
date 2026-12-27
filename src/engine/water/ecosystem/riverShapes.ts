/**
 * The rivers' shapes as the water binding built them (PRE-13a), and their habitat patches (K1): what a river
 * ecosystem's foliage and the editor's habitat view read. The bed is read again only when a habitat is asked
 * for, so a river without an ecosystem keeps no terrain tiles.
 */
import { createServiceKey, type ActorId, type Services, type Vec3 } from "../../../core/index.ts";
import { CooperativeWork } from "../../work/cooperativeWork.ts";
import type { RiverWaterRibbonData } from "../riverRibbon.ts";
import type { RiverWaveSettings } from "../riverWaves.ts";
import type { LakeClarity } from "./lakeSubmerged.ts";
import { createBodyShapeStore, type BodyShape, type BodyShapeStore } from "./bodyShapes.ts";
import { riverHabitatSetSteps, type RiverHabitatSet } from "./riverHabitatSet.ts";

export interface RiverShape extends BodyShape {
  readonly river: ActorId;
  /** The terrain actor the river runs on. */
  readonly terrain: ActorId;
  readonly ribbon: RiverWaterRibbonData;
  readonly calm?: Float32Array;
  readonly waves?: RiverWaveSettings;
  readonly clarity?: LakeClarity;
  /** World position of the ribbon's local frame. */
  readonly origin: Vec3;
  /** Reads the bed under and beside the river; world X/Z in, world height out. */
  ground(signal: AbortSignal): Promise<(x: number, z: number) => number | null>;
}

export type RiverShapeRegistry = BodyShapeStore<RiverShape, RiverHabitatSet>;

export const RiverShapesKey = createServiceKey<RiverShapeRegistry>("forge.water.riverShapes");

export function createRiverShapeRegistry(): RiverShapeRegistry {
  return createBodyShapeStore<RiverShape, RiverHabitatSet>(({ river }) => river, async (shape, signal) => {
    const groundAt = await shape.ground(signal);
    const { ribbon, origin, river, terrain, version } = shape;
    return new CooperativeWork({ signal }).run("river-habitat", riverHabitatSetSteps(
      { ribbon, origin, body: river, terrain, version, groundAt, calm: shape.calm }, (message) => console.warn(`forge water: river ${river}: ${message}`)));
  });
}

/** The world's registry, provided on first use by either side (water or foliage binding). */
export function riverShapes(services: Services): RiverShapeRegistry {
  const existing = services.get(RiverShapesKey);
  if (existing) return existing;
  const created = createRiverShapeRegistry();
  services.provide(RiverShapesKey, created);
  return created;
}

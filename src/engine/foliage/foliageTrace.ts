/** First failed placement check, including eligible slots lost to a lock or the cell cap. */
export const FOLIAGE_REJECTS = [
  "density", "excluded", "water", "paint", "cluster", "around", "noGround", "noWater", "reach", "brush",
  "habitat", "filter", "bands", "clear", "channel", "crossing", "obstacle", "rest", "lock", "budget",
] as const;
export type FoliageReject = typeof FOLIAGE_REJECTS[number];
export type FoliageTrace = (reason: FoliageReject, x: number, z: number) => void;

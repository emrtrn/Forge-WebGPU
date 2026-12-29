/** The shapes of land World Builder makes a world of. */
export const LANDFORMS = ["plain", "hills", "mountains", "valley", "island"] as const;
export type Landform = (typeof LANDFORMS)[number];

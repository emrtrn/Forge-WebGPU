import { briefWorldBounds, type WorldBrief } from "./worldBrief.ts";

export function geologyLattice(brief: WorldBrief) {
  const { min, max } = briefWorldBounds(brief);
  const { spacing, tileQuads } = brief.terrain;
  const span = spacing * tileQuads;
  const lastI = Math.ceil((max[0] - min[0]) / span - 1e-9) * tileQuads;
  const lastJ = Math.ceil((max[1] - min[1]) / span - 1e-9) * tileQuads;
  const x0 = -(lastI * spacing) / 2 + (min[0] + max[0]) / 2;
  const z0 = -(lastJ * spacing) / 2 + (min[1] + max[1]) / 2;
  return { x0, z0, lastI, lastJ, spacing };
}

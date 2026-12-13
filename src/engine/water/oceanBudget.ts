// Ported from Forge WebGL engine/scene/oceanBudget.ts (OCEAN_LIMITS) @ forge-webgl-final (04b5fb23); docs/PORT_LOG.md §2.
// Shared by World Builder, native coverage and the Ocean render binding.
/** One 4096 m island at native 2 m spacing, shared by preparation and rendering. */
export const OCEAN_LIMITS = { bodies: 1, cells: 2048 * 2048, axisCells: 2048 } as const;

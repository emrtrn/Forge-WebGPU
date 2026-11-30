// Ported from Forge WebGL engine/scene/oceanBudget.ts (OCEAN_LIMITS) @ forge-webgl-final (04b5fb23); docs/PORT_LOG.md §2.
// Shared by World Builder, native coverage and the Ocean render binding.
/** Three-free native coverage budget shared by authoring and rendering. */
export const OCEAN_LIMITS = { bodies: 1, cells: 1048576, axisCells: 2048 } as const;

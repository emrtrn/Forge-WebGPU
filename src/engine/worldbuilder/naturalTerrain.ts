import { createNaturalHills, type TerrainPass } from "./naturalCover.ts";
import { createSandyCoast } from "./naturalCoast.ts";
import { createShelteredCape } from "./naturalIslandCape.ts";
import { createBriefTerrain, type BriefTerrain } from "./briefTerrain.ts";
import { geologySeed, planBriefCoast } from "./geologyCoast.ts";
import type { WorldBrief } from "./worldBrief.ts";
import type { GeologyProfile } from "./geologyProfile.ts";

/** Each preview or build owns the sampling closures for its own terrain. */
export function naturalTerrainPass(brief: WorldBrief, profile?: GeologyProfile): TerrainPass | undefined {
  if (brief.terrainVersion === 3) {
    const passes: TerrainPass[] = [];
    if (brief.terrain.island?.headland && brief.geology?.density !== 0) {
      if (!profile) throw new Error("Sheltered cape requires a geology profile");
      passes.push(createShelteredCape(profile));
    }
    if (brief.ocean) passes.push(createSandyCoast());
    passes.push(createNaturalHills());
    return {
      shape: (world, ground, geology) => passes.reduce((land, pass) => pass.shape(world, land, geology), ground),
      orient: (modules, h) => passes.forEach(pass => pass.orient?.(modules, h)),
      paint: (def, tiles, write) => passes.forEach(pass => pass.paint?.(def, tiles, write)),
      mix: rules => passes.forEach(pass => pass.mix?.(rules)),
    };
  }
  // Replay saved studies without applying newer passes to their terrain.
  if (brief.naturalHills) return createNaturalHills();
  if (!brief.naturalShore) return;
  if (brief.terrain.coast) return createSandyCoast();
  if (!brief.terrain.island?.headland) return;
  if (!profile) throw new Error("Sheltered cape requires a geology profile");
  return createShelteredCape(profile);
}

/**
 * A natural landscape whose coast already has its built shoreline: the geology's coves and cliffs, then the sandy
 * shore that widens them. What is planned before the build (roads, settlements) reads this, or a cove is carved
 * under it. Landforms and erosion leave the shoreline alone and are left out. Other worlds come back unchanged.
 */
export function withBuiltCoast(brief: WorldBrief, terrain: BriefTerrain, profile: GeologyProfile | undefined): BriefTerrain {
  const coast = profile && planBriefCoast(brief, terrain, profile);
  if (!coast) return terrain;
  const rocky = createBriefTerrain(brief, { coast });
  if (brief.terrainVersion !== 3 && !brief.naturalShore) return rocky;
  // The pass rewrites the coast it is given: each surface gets its own copy.
  const sandy = (height: BriefTerrain["height"]) => createSandyCoast().shape(brief, { ...rocky, height },
    { selection: brief.geology!, seed: geologySeed(brief), cellSize: profile.cellSize, candidates: [], coast: structuredClone(coast) });
  return { ...sandy(rocky.height), ground: sandy(rocky.ground).height };
}

// Dedicated materials in the worldbuilder pack. Leave shared Meadow and starter assets alone.
export const HILLS_MATERIALS = new Map([
  ["meadow", "ast_ff65566ca6815f59ea5c9d6b43802838"],
  ["meadow-islands", "ast_ff65566ca6815f59ea5c9d6b43802838"],
  ["dirt", "ast_ab340760a567f8510d0fe9c98c9bf797"],
  ["rock", "ast_18327ddefc0305a96d66ce7e2b1c47e6"],
]);

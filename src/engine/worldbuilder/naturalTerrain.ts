import { createNaturalHills, type TerrainPass } from "./naturalCover.ts";
import { createSandyCoast } from "./naturalCoast.ts";
import { createShelteredCape } from "./naturalIslandCape.ts";
import type { WorldBrief } from "./worldBrief.ts";
import type { GeologyProfile } from "./geologyProfile.ts";

/** Each preview or build owns the sampling closures for its own terrain. */
export function naturalTerrainPass(brief: WorldBrief, profile?: GeologyProfile): TerrainPass | undefined {
  if (brief.naturalHills === 1) return createNaturalHills();
  if (brief.naturalShore !== 1) return;
  if (brief.terrain.coast) return createSandyCoast();
  if (!profile) throw new Error("Sheltered cape requires a geology profile");
  return createShelteredCape(profile);
}

// Dedicated materials in the worldbuilder pack. Leave shared Meadow and starter assets alone.
export const HILLS_MATERIALS = new Map([
  ["meadow", "ast_ff65566ca6815f59ea5c9d6b43802838"],
  ["meadow-islands", "ast_ff65566ca6815f59ea5c9d6b43802838"],
  ["dirt", "ast_ab340760a567f8510d0fe9c98c9bf797"],
  ["rock", "ast_18327ddefc0305a96d66ce7e2b1c47e6"],
]);

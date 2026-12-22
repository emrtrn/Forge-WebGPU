// The ready rock models a generated world can stand on instead of the starter
// pack's rock recipes. They are files of the local library (`assets/rocks/`,
// tools/assets/engineContent.ts), which git does not hold: a brief names only
// the family, and a machine without its models builds the generated rocks.

import { isId, type AssetId } from "../../core/index.ts";
import type { FormationModel, GeologyProfile } from "./geologyProfile.ts";
import type { CoverName, Landform } from "./randomWorld.ts";
import type { BriefModel, WorldBrief } from "./worldBrief.ts";

export const ROCK_FAMILY_NAMES = ["granite", "sandstone", "limestone", "basalt"] as const;
export type RockFamilyName = (typeof ROCK_FAMILY_NAMES)[number];

interface RockFamily {
  /** Formation pieces about the size of the profile's modules, their origin on the top front edge. */
  readonly formations: Readonly<Record<"cliff" | "outcrop" | "shelf" | "ledge", readonly AssetId[]>>;
  /** Loose rocks of one to two metres on heights and slopes, a repeated one more common; and those by the water. */
  readonly boulders: readonly AssetId[];
  readonly river: readonly AssetId[];
}

const ids = (...list: string[]): AssetId[] => list.map((id) => {
  if (!isId(id, "asset")) throw new Error(`not an asset id: ${id}`);
  return id;
});

/** Boulder top above its origin at scale 1, in metres. The basalt column is excluded from the carriageway. */
export const ROCK_TOPS: ReadonlyMap<AssetId, number> = new Map([
  ["ast_5e09de592e7f52f6ca841b37f122edd3", 1.20],
  ["ast_e2b4d9c887fdd44b00c03df3f46723b3", 1.00],
  ["ast_c5ab28889b009b0968dfc8165fd7a809", 1.19],
  ["ast_d8ae779de5a12ef7c33a8793f2cd37eb", 0.90],
  ["ast_6ac1b29fcb6046c7b49f8c45deafa313", 1.29],
  ["ast_af883ab74de199deac50a6330a025d8c", 1.40],
  ["ast_b6bd3df1c45bb6c52ed83758cbd29497", 1.20],
  ["ast_aea0da6926477ed9510b10d964dcae5a", 0.90],
  ["ast_93802c3fe6883f46eeba9133676648a0", 0.50],
  ["ast_c939ea3246c1c5804c235a9cfd760d06", 1.30],
  ["ast_dfc57bede22be57284c48121df5fbfa3", 1.10],
  ["ast_39e99b8403f3b422634eb6fb452dd0e8", 1.19],
  ["ast_2e2b35046a63aba769594ed18f69139c", 1.19],
  ["ast_7eb68cb3e3985cfb7947d6b6bd30d733", 1.20],
  ["ast_d0cdcdeb363bbbca741677e961e5a698", 1.15],
  ["ast_b90777781daeb37307e12395210c68e6", 1.19],
  ["ast_5e58123e7eeec50f3c101a0a9a0061c4", 1.24],
  ["ast_c37f3f7112aee9be5592812b3a9b1dce", 0.87],
  ["ast_19d833e92ac6963595a8be66725a7262", 0.85],
  ["ast_892eb4e597928b49e794fef81b130ba6", 0.87],
]);

export const ROCK_FAMILIES: Readonly<Record<RockFamilyName, RockFamily>> = {
  granite: {
    formations: {
      cliff: ids("ast_a46a06406f02988200cd50fb90e53830", "ast_4546af0e0b8b475b58701dad43470c98"),
      outcrop: ids("ast_9a48c2d523cf2bdacf0b27bc2ac1d59f"),
      shelf: ids("ast_334873271577ed245e7673621625bc9d"),
      ledge: ids("ast_9a48c2d523cf2bdacf0b27bc2ac1d59f"),
    },
    // granite, erratic, gneiss, schist, slate
    boulders: ids("ast_6ac1b29fcb6046c7b49f8c45deafa313", "ast_af883ab74de199deac50a6330a025d8c", "ast_b6bd3df1c45bb6c52ed83758cbd29497", "ast_aea0da6926477ed9510b10d964dcae5a", "ast_93802c3fe6883f46eeba9133676648a0"),
    river: ids("ast_af883ab74de199deac50a6330a025d8c"),
  },
  sandstone: {
    formations: {
      cliff: ids("ast_e6abe667661a2ef314ea081beb7fc729", "ast_a7da743992d7b2870640522aa07d613e"),
      outcrop: ids("ast_a9119bee32d4a2c1abcb4a6985b0d906"),
      shelf: ids("ast_0fdc84bca89c0e66313cc1624cbe5ea5"),
      ledge: ids("ast_a9119bee32d4a2c1abcb4a6985b0d906"),
    },
    // sandstone, ironstone, conglomerate
    boulders: ids("ast_39e99b8403f3b422634eb6fb452dd0e8", "ast_2e2b35046a63aba769594ed18f69139c", "ast_7eb68cb3e3985cfb7947d6b6bd30d733"),
    river: ids("ast_7eb68cb3e3985cfb7947d6b6bd30d733"),
  },
  limestone: {
    formations: {
      cliff: ids("ast_9f3eb9195bb6c0a3d0f6c1b0c5600555", "ast_f247511c6bdc22ef302db844e729402b"),
      outcrop: ids("ast_c5b0b5c687fc8ebe21a10dc1a9362b31"),
      shelf: ids("ast_6288feb9eefcaaedd2db7a727db3d51e"),
      ledge: ids("ast_c5b0b5c687fc8ebe21a10dc1a9362b31"),
    },
    // limestone twice, marble, conglomerate
    boulders: ids("ast_c939ea3246c1c5804c235a9cfd760d06", "ast_c939ea3246c1c5804c235a9cfd760d06", "ast_dfc57bede22be57284c48121df5fbfa3", "ast_7eb68cb3e3985cfb7947d6b6bd30d733"),
    river: ids("ast_7eb68cb3e3985cfb7947d6b6bd30d733"),
  },
  basalt: {
    formations: {
      cliff: ids("ast_7faf8c1e176622a33a98e7d2d918ae8c", "ast_4e070ecf4642af36607d3c525517643d"),
      outcrop: ids("ast_63247f7f03c49eb5187d09e1ed78c0f1"),
      shelf: ids("ast_32d5fe86ace2f2eceee088fcddadced5"),
      ledge: ids("ast_63247f7f03c49eb5187d09e1ed78c0f1"),
    },
    // scoria twice, a lone column, worn basalt, pumice, obsidian
    boulders: ids("ast_5e09de592e7f52f6ca841b37f122edd3", "ast_5e09de592e7f52f6ca841b37f122edd3", "ast_e8fef4f9f2677e4cb9b6d1b0f6c60e88", "ast_d8ae779de5a12ef7c33a8793f2cd37eb", "ast_e2b4d9c887fdd44b00c03df3f46723b3", "ast_c5ab28889b009b0968dfc8165fd7a809"),
    river: ids("ast_d8ae779de5a12ef7c33a8793f2cd37eb"),
  },
};

/**
 * Foliage types of the loose stones on a river's gravel, commonest first. Not among the family's models: without them
 * the bed keeps its painted gravel and the world its rocks.
 */
export const RIVER_PEBBLES: Readonly<Record<RockFamilyName, readonly AssetId[]>> = {
  // diorite, flint, basalt
  granite: ids("ast_d101a540c08038af35d41f29222a7c07", "ast_b44f4dd3ab8177e7c0db3a93f0bd25a5", "ast_979d672cd98e49662b43cf398cd14a51"),
  // chert, flint, quartzite
  sandstone: ids("ast_725a0722f3a48f1eb58244963223c339", "ast_b44f4dd3ab8177e7c0db3a93f0bd25a5", "ast_f7dfdca72d64b0cfd647c8b92bb98286"),
  // diorite, flint, chert
  limestone: ids("ast_d101a540c08038af35d41f29222a7c07", "ast_b44f4dd3ab8177e7c0db3a93f0bd25a5", "ast_725a0722f3a48f1eb58244963223c339"),
  // basalt, diorite, serpentinite
  basalt: ids("ast_979d672cd98e49662b43cf398cd14a51", "ast_d101a540c08038af35d41f29222a7c07", "ast_a3c61b092cb68eb164c930419ac65a46"),
};

const COVER_ROCKS: Readonly<Record<CoverName, RockFamilyName>> = {
  forest: "granite", meadow: "granite", farmland: "limestone", steppe: "limestone", desert: "sandstone", alpine: "granite",
};

/** The rock under a generated world, read off its ground: islands are volcanic, sea cliffs chalky unless the cover says more. */
export function worldRockFamily(cover: CoverName, landform: Landform): RockFamilyName {
  if (cover === "desert" || cover === "alpine") return COVER_ROCKS[cover];
  return landform === "island" ? "basalt" : landform === "coast" ? "limestone" : COVER_ROCKS[cover];
}

/** Every model a family places, once each. */
export function rockFamilyModels(name: RockFamilyName): AssetId[] {
  const { formations, boulders, river } = ROCK_FAMILIES[name];
  return [...new Set([...Object.values(formations).flat(), ...boulders, ...river])];
}

/** The brief's loose rocks as the family's, in place of its own rows; its other models stay. */
export function withFamilyRocks(brief: WorldBrief, name: RockFamilyName): WorldBrief {
  const { boulders, river } = ROCK_FAMILIES[name];
  const rows = (variant: string, models: readonly AssetId[]): BriefModel[] =>
    models.map((file) => ({ role: "prop.rock", source: "ready", file, variant }));
  return {
    ...brief,
    models: [...brief.models.filter((model) => model.role !== "prop.rock"), ...rows("high", boulders), ...rows("slope", boulders), ...rows("river", river)],
  };
}

/** A geology profile whose formation pieces are the family's; its shapes and spacing stay. */
export function withFamilyFormations(profile: GeologyProfile, name: RockFamilyName): GeologyProfile {
  if (!profile.formations) return profile;
  const { cliff, outcrop, shelf, ledge } = ROCK_FAMILIES[name].formations;
  const models: Record<FormationModel, readonly AssetId[]> = { cliff, cliffLeft: cliff, cliffRight: cliff, outcrop, shelf, ledge };
  return { ...profile, formations: { ...profile.formations, models } };
}

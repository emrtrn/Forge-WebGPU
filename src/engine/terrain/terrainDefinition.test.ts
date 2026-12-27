import { expect, test } from "vitest";
import { normalizeTerrainLayerSeason, normalizeWorldTerrain, terrainLayerSeason, TURF_SEASON } from "./terrainDefinition.ts";
import { createFlatWorldTerrain } from "./worldTerrainCreate.ts";

test("only turf inherits drying, with no new field on disk", () => {
  const { def } = createFlatWorldTerrain({ name: "Test", tilesX: 1, tilesZ: 1, tileQuads: 64, spacing: 2, baseHeight: 0, heightMin: -10, heightMax: 10 });
  const turf = { seed: 1, dry: 0, contrast: 0 };
  const layer = def.layers[0]!;
  const normalized = normalizeWorldTerrain({ ...def, layers: [{ ...layer, turf }] });
  expect(normalized.layers[0]).not.toHaveProperty("season");
  expect(terrainLayerSeason(normalized.layers[0]!)).toEqual({ dryColor: "#a8935f", dry: { spring: 0.12, summer: 0, autumn: 0.45, winter: 0.8 } });
  expect(terrainLayerSeason({})).toBeUndefined();
  expect(terrainLayerSeason({ season: TURF_SEASON })).toEqual(TURF_SEASON);
  const season = { ...TURF_SEASON, dry: { spring: 0, summer: 0, autumn: 0, winter: 0 } };
  expect(terrainLayerSeason({ turf, season: normalizeTerrainLayerSeason(season) })).toBeUndefined();
});

test("authored season requires a hex colour and four finite shares", () => {
  for (const dryColor of ["red", "#abc", "#abcdzz", null]) {
    expect(() => normalizeTerrainLayerSeason({ ...TURF_SEASON, dryColor })).toThrow(/dryColor/);
  }
  for (const autumn of [undefined, "0", -0.01, 1.1, NaN, Infinity]) {
    expect(() => normalizeTerrainLayerSeason({ ...TURF_SEASON, dry: { ...TURF_SEASON.dry, autumn } })).toThrow(/autumn/);
  }
});

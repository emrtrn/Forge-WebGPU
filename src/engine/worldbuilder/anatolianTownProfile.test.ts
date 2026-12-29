// The style pack's region profile over the neutral one (buildings plan PB2): it names only what differs.
import { readdirSync, readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { extendRegionProfile, normalizeRegionProfile } from "./regionProfile.ts";

const PACK = "content/packs/anatolian-town";
const data = (path: string): Record<string, unknown> => (JSON.parse(readFileSync(path, "utf8")) as { data: Record<string, unknown> }).data;

test("keeps the base's roads and parcels, and gives every building role recipes of the pack and colours", () => {
  const own = data(`${PACK}/profiles/anatolian-town.regionprofile.json`), base = data(String(own.base).replace("engine:", ""));
  const { profile, issues } = normalizeRegionProfile(extendRegionProfile(base, own));
  expect(issues).toEqual([]);
  const neutral = normalizeRegionProfile(base).profile!;
  expect(profile!.id).toBe("anatolian-town");
  expect(profile!.roads).toEqual(neutral.roads);
  expect(profile!.parcels).toEqual(neutral.parcels);
  // Its one role of its own: the timber houses a town keeps in its old centre (BK12).
  const OLD = "building.residential.traditional", HOUSE = "building.residential.detached";
  expect(Object.keys(profile!.roles).filter((role) => role !== OLD)).toEqual(Object.keys(neutral.roles));
  expect(Object.values(profile!.housing!).flat().map(({ role }) => role)).toEqual([OLD, "building.residential.apartment"]);
  const recipes = new Set(readdirSync(`${PACK}/recipes`).filter((name) => name.endsWith(".json")).map((name) => (JSON.parse(readFileSync(`${PACK}/recipes/${name}`, "utf8")) as { id: string }).id));
  const used = Object.entries(profile!.roles).filter(([role]) => role.startsWith("building.")).flatMap(([role, { assetIds, colors, footprint }]) => {
    expect(assetIds?.every((id) => recipes.has(id)), role).toBe(true);
    expect(colors?.length, role).toBeGreaterThan(2);
    expect(footprint, role).toEqual(neutral.roles[role === OLD ? HOUSE : role]!.footprint);
    return assetIds!;
  });
  expect(new Set(used)).toEqual(recipes);
});

// The style pack's region profile over the neutral one (buildings plan PB2): it names only what differs.
import { readdirSync, readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { deriveSettlementProgram } from "./program.ts";
import { SETTLEMENT_TYPES, type SettlementType } from "./randomWorld.ts";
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
  for (const lines of Object.values(profile!.housing!)) expect(lines.map(({ role }) => role)).toEqual([OLD, "building.residential.apartment"]);
  const recipes = new Set(readdirSync(`${PACK}/recipes`).filter((name) => name.endsWith(".json")).map((name) => (JSON.parse(readFileSync(`${PACK}/recipes/${name}`, "utf8")) as { id: string }).id));
  const used = Object.entries(profile!.roles).filter(([role]) => role.startsWith("building.")).flatMap(([role, { assetIds, colors, footprint }]) => {
    expect(assetIds?.every((id) => recipes.has(id)), role).toBe(true);
    expect(colors?.length, role).toBeGreaterThan(2);
    expect(footprint, role).toEqual(neutral.roles[role === OLD ? HOUSE : role]!.footprint);
    return assetIds!;
  });
  expect(new Set(used)).toEqual(recipes);
});

test("no settlement type can draw more than 20 different buildings (buildings plan §8)", () => {
  const own = data(`${PACK}/profiles/anatolian-town.regionprofile.json`), profile = normalizeRegionProfile(extendRegionProfile(data(String(own.base).replace("engine:", "")), own)).profile!;
  const variants = new Map(readdirSync(`${PACK}/recipes`).filter((name) => name.endsWith(".json")).map((name) => {
    const { id, variants } = JSON.parse(readFileSync(`${PACK}/recipes/${name}`, "utf8")) as { id: string; variants: unknown[] };
    return [id, variants.length];
  }));
  const kinds = (role: string): number => (profile.roles[role]!.assetIds ?? []).reduce((sum, id) => sum + variants.get(id)!, 0);
  for (const type of Object.keys(SETTLEMENT_TYPES) as SettlementType[]) {
    const { lines } = deriveSettlementProgram({ id: type, type, population: SETTLEMENT_TYPES[type].population } as Parameters<typeof deriveSettlementProgram>[0], profile);
    const roles = [...new Set(lines.map(({ role }) => role))].filter((role) => role.startsWith("building."));
    // A role's own count caps what it draws; homes are many.
    const drawn = roles.reduce((sum, role) => sum + Math.min(kinds(role), lines.filter((line) => line.role === role).reduce((total, { count }) => total + count, 0)), 0);
    expect(roles.length, type).toBeGreaterThan(1);
    expect(drawn, type).toBeLessThanOrEqual(20);
  }
});

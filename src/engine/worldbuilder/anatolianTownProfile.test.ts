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
  // Its roles of its own: the few timber houses a town still has in its old centre (BK12), and a village's.
  const OLD = ["building.residential.traditional", "building.residential.farmhouse"], HOUSE = "building.residential.detached";
  expect(Object.keys(profile!.roles).filter((role) => !OLD.includes(role))).toEqual(Object.keys(neutral.roles));
  // Timber houses are rare today: never more than a third, and the first of the list, nearest the centre.
  for (const [type, lines] of Object.entries(profile!.housing!)) {
    expect(OLD, type).toContain(lines[0]!.role);
    expect(lines[0]!.share, type).toBeLessThanOrEqual(0.3);
    expect(lines.slice(1).some(({ role }) => OLD.includes(role)), type).toBe(false);
  }
  const recipes = new Set(readdirSync(`${PACK}/recipes`).filter((name) => name.endsWith(".json")).map((name) => (JSON.parse(readFileSync(`${PACK}/recipes/${name}`, "utf8")) as { id: string }).id));
  const used = Object.entries(profile!.roles).filter(([role]) => role.startsWith("building.")).flatMap(([role, { assetIds, colors, footprint }]) => {
    expect(assetIds?.every((id) => recipes.has(id)), role).toBe(true);
    expect(colors?.length, role).toBeGreaterThan(2);
    expect(footprint, role).toEqual(neutral.roles[OLD.includes(role) ? HOUSE : role]!.footprint);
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
    // A role's own count caps what it draws; homes are many, and one row holds every kind of its own.
    const drawn = roles.reduce((sum, role) => sum + Math.min(kinds(role), profile.roles[role]!.attached ? Infinity : lines.filter((line) => line.role === role).reduce((total, { count }) => total + count, 0)), 0);
    expect(roles.length, type).toBeGreaterThan(1);
    expect(drawn, type).toBeLessThanOrEqual(20);
  }
});

/**
 * PSL.11: a town whose roads enclose open ground fills it with an old quarter: its houses move off the roads,
 * its lanes hold houses, and the town still builds everything its program asks for.
 */
import { readdirSync, readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { insidePolygon } from "../field.ts";
import { normalizeGeologyProfile, worldGeologySelection } from "../geologyProfile.ts";
import { normalizeGroundCover } from "../groundCover.ts";
import { randomWorldBrief } from "../randomWorld.ts";
import { PACK_ROAD_RECIPES, resolvedRegionProfile } from "../regionProfileTestFixture.ts";
import { normalizeWorldBrief, type WorldBrief } from "../worldBrief.ts";
import { buildWorldFromBrief } from "./worldBuild.ts";

const packData = (label: string): unknown => (JSON.parse(readFileSync(label.replace(/^engine:/, ""), "utf8")) as { data: unknown }).data;

/** A plain town on the east side of a block of roads, 260 × 320 m. */
function enclosed(): WorldBrief {
  const { brief, issues } = normalizeWorldBrief(randomWorldBrief({
    id: "Quarter", name: "Quarter", seed: 97218, size: "2km", landform: "plain", mountainHeight: "medium",
    settlements: [{ type: "town" }], rivers: 0, lakes: 0, cover: "meadow", terrainVersion: 3, geology: worldGeologySelection("auto", "granite"), rim: false, paths: false, densities: {},
  }).brief);
  expect(issues).toEqual([]);
  const [x, z] = brief!.settlements[0]!.center;
  const node = (id: string, east: number, north: number, kind: "junction" | "end" = "junction") => ({ id, at: [x + east, z + north] as [number, number], kind, source: "generated" as const });
  const edge = (from: string, to: string) => ({ id: `${from}-${to}`, from, to, roadClass: "collector" as const, source: "generated" as const });
  brief!.roads = {
    nodes: [node("settlement-1", 0, 0), node("ne", 0, 160), node("nw", -260, 160), node("sw", -260, -160), node("se", 0, -160), node("away", 0, z > 0 ? -500 : 500, "end")],
    edges: [edge("settlement-1", "ne"), edge("ne", "nw"), edge("nw", "sw"), edge("sw", "se"), edge("se", "settlement-1"), edge(z > 0 ? "se" : "ne", "away")],
  };
  return brief!;
}

test("an old quarter fills the ground a town's roads enclose", () => {
  const brief = enclosed();
  const { recipe, settlements: [town] } = buildWorldFromBrief({
    brief, generated: () => null, assetIdForFile: () => null, geologyProfile: normalizeGeologyProfile(packData(brief.geology!.profile)),
    cover: normalizeGroundCover(packData(brief.cover!.file)).cover,
    profile: resolvedRegionProfile(packData(brief.regionProfile!), readdirSync(PACK_ROAD_RECIPES).filter((file) => file.endsWith(".roadrecipe.json"))
      .map((file) => JSON.parse(readFileSync(`${PACK_ROAD_RECIPES}/${file}`, "utf8")))),
  });
  const [site] = recipe.generated.sites, { parcels } = recipe.generated;
  expect(site!.quarters?.length).toBeGreaterThan(0);
  expect(town!.unmet).toEqual([]);
  expect(town!.dwellings.built).toBe(town!.dwellings.requested);
  expect(town!.collisions).toEqual({ roadPad: 0, entranceStep: 0, entrances: 0, padPairs: 0, buildingPairs: 0 });

  const homes = parcels.filter(({ landUse, partOf }) => landUse === "residential" && partOf === undefined);
  const inside = homes.filter(({ quarter }) => quarter !== undefined);
  expect(inside.length / homes.length).toBeGreaterThan(0.25);
  // One paved corner with a tree where its streets meet, extra to the program.
  const corners = parcels.filter(({ role }) => role === "open.corner"), hearts = site!.quarters!.flatMap(({ heart }) => heart ? [heart] : []);
  expect(corners.length).toBe(hearts.length);
  for (const { polygon, quarter } of corners) {
    expect(quarter).toBeDefined();
    expect(Math.min(...hearts.map(([x, z]) => Math.min(...polygon.map((point) => Math.hypot(point[0] - x, point[1] - z)))))).toBeLessThan(20);
  }

  for (const { id, polygon, quarter } of parcels) for (const { greens } of site!.quarters!) for (const green of greens) {
    const middle = [0, 1].map((axis) => polygon.reduce((sum, point) => sum + point[axis]!, 0) / polygon.length);
    expect(insidePolygon(middle[0]!, middle[1]!, green), `${id} (${quarter ?? "road"}) in a green`).toBe(false);
  }
}, 120_000);

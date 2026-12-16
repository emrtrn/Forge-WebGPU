import { expect, test } from "vitest";
import { islandHeight, islandOcean, islandShorePoint, oceanBeachWeight } from "./island.ts";
import { generateIslandRadii, generateShelteredBay, radialIslandRing, smoothShoreRing } from "./islandShape.ts";
import { validIslandOutline } from "./islandOutline.ts";
import { randomWorldBrief, type RandomWorldOptions } from "./randomWorld.ts";
import { normalizeWorldBrief, type BriefPoint } from "./worldBrief.ts";

test.each(["broadBody", "longRidge", "twoRegions", "triangular"] as const)("%s saves distinct, repeatable shores with dry access", islandForm => {
  const signatures = new Set<string>();
  for (const size of ["1km", "2km"] as const) for (const seed of [1, 6, 12, 19, 0xffffffff]) {
    const options: RandomWorldOptions = { id: "family", name: "Family", size, seed, landform: "island", islandForm,
      mountainHeight: "medium", settlements: [{ type: "hamlet" }] };
    const result = randomWorldBrief(options);
    const { brief, issues } = normalizeWorldBrief(JSON.parse(JSON.stringify(result.brief)));
    expect(issues).toEqual([]);
    expect(result).toEqual(randomWorldBrief(options));
    const { outline, center, headland } = brief!.terrain.island!;
    expect(headland).toBeUndefined();
    expect(validIslandOutline(smoothShoreRing(outline!), center)).toBe(true);
    signatures.add(JSON.stringify(outline));
    const ocean = islandOcean(brief!)!;
    for (const { at } of brief!.roads.nodes) expect(ocean.distance(at[0], -at[1])).toBeGreaterThan(29);
  }
  expect(signatures.size).toBe(10);
});

test("an outlined island keeps the inlet open after saving and uses local headland relief", () => {
  const raw = randomWorldBrief({ id: "bay", name: "Bay", size: "1km", seed: 5, landform: "island",
    mountainHeight: "low", settlements: [] }).brief;
  const outline: BriefPoint[] = [[-300,-300], [300,-300], [300,300], [-300,300], [-300,140], [150,140], [150,-80], [-300,-80]];
  const island = { center: [0,-180], radius: 300, shoreWidth: 60, landHeight: 12, outline,
    headland: { center: [0,290], radius: 95, height: 40 } };
  const input = { ...raw, frame: { east: 50, north: -30, elevation: 3 }, terrain: { ...(raw.terrain as object), island } };
  const { brief, issues } = normalizeWorldBrief(input);
  expect(issues).toEqual([]);
  expect(normalizeWorldBrief(JSON.parse(JSON.stringify(brief))).brief).toEqual(brief);
  const ocean = islandOcean(brief!)!;
  // One ray north crosses land, open water and the hooked peninsula.
  expect(islandShorePoint(brief!, -Math.PI / 2)[1]).toBeCloseTo(50);
  expect(ocean.distance(-50, -30)).toBe(-80);
  expect(ocean.distance(-50, -320)).toBe(10);
  expect(islandHeight(brief!, ocean, -50, -320, 0)).toBeGreaterThan(islandHeight(brief!, ocean, -50, 60, 0) + 10);
  expect(oceanBeachWeight(ocean, -50, -320)).toBe(0);
  expect(oceanBeachWeight(ocean, -50, 60)).toBe(1);
  for (const bad of [
    { ...island, center: [0,0] }, { ...island, outline: [...outline, outline[0]] },
    { ...island, outline: [[-300,-300], [300,300], [-300,300], [300,-300]] },
    { ...island, outline: [[-511,-300], [300,-300], [300,300], [-300,300]] },
  ]) expect(normalizeWorldBrief({ ...input, terrain: { ...input.terrain, island: bad } }).brief).toBeNull();
});

test("generated bays save distinct outlines and keep every road inland", () => {
  const options: RandomWorldOptions = {
    id: "bay", name: "Bay", seed: 5, size: "1km", landform: "island", islandForm: "shelteredBay",
    mountainHeight: "low", settlements: [{ type: "village" }],
  };
  const areas = new Set<number>();
  for (const size of ["1km", "2km"] as const) for (const seed of [1, 2, 3, 4, 5, 6, 0xffffffff]) {
    const choices = { ...options, size, seed };
    const raw = randomWorldBrief(choices).brief;
    expect(randomWorldBrief(choices).brief).toEqual(raw);
    const { brief, issues } = normalizeWorldBrief(JSON.parse(JSON.stringify(raw)));
    expect(issues).toEqual([]);
    const island = brief!.terrain.island!;
    expect(island.outline?.length).toBeGreaterThan(80);
    expect(island.radii).toBeUndefined();
    expect(island.headland).toBeDefined();
    areas.add(island.radius);
    const ocean = islandOcean(brief!)!;
    // Corners are rounded, so a saved point sits a few metres off the shore, never far.
    for (const [east, north] of island.outline!) expect(Math.abs(ocean.distance(east, -north))).toBeLessThan(16);
    const at = new Map(brief!.roads.nodes.map(node => [node.id, node.at]));
    expect(brief!.roads.edges.length).toBeGreaterThan(0);
    for (const edge of brief!.roads.edges) {
      const points = [at.get(edge.from)!, ...(edge.corridor ?? []), at.get(edge.to)!];
      points.slice(1).forEach((b, leg) => {
        for (let i = 0; i <= 12; i++) {
          const a = points[leg]!, t = i / 12;
          expect(ocean.distance(a[0] + (b[0] - a[0]) * t, -(a[1] + (b[1] - a[1]) * t))).toBeGreaterThan(19);
        }
      });
    }
  }
  expect(areas.size).toBe(14);
});

test("rounded shores stay simple and turn gently, for both island forms", () => {
  const turns = (ring: readonly (readonly [number, number])[]) => ring.map((b, i) => {
    const a = ring[(i + ring.length - 1) % ring.length]!, c = ring[(i + 1) % ring.length]!;
    return Math.abs(Math.atan2((b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]),
      (b[0] - a[0]) * (c[0] - b[0]) + (b[1] - a[1]) * (c[1] - b[1]))) * 180 / Math.PI;
  });
  for (const seed of [1, 7, 12, 42, 127958118, 3935982941]) {
    const { outline, center } = generateShelteredBay(2048, seed);
    const bayRing = smoothShoreRing(outline!);
    expect(validIslandOutline(bayRing, center)).toBe(true);
    expect(Math.max(...turns(bayRing))).toBeLessThan(Math.max(...turns(outline!)) * .6);
    const radii = generateIslandRadii(757, 2048, seed);
    const raw = radii.map((r, i) => [r * Math.cos(i * Math.PI / 64), -r * Math.sin(i * Math.PI / 64)] as [number, number]);
    const ring = radialIslandRing(0, 0, radii);
    expect(validIslandOutline(ring, [0, 0])).toBe(true);
    expect(Math.max(...turns(ring))).toBeLessThan(Math.max(...turns(raw)) * .6);
  }
  // Long straight runs of an authored ring are kept; only the corners round.
  const square = smoothShoreRing([[-300, -300], [300, -300], [300, 300], [-300, 300]]);
  expect(Math.min(...square.map(([x]) => Math.abs(x - 300)))).toBe(0);
  expect(square.some(([x, z]) => x === 300 && z === -300)).toBe(false);
});

test.each([127958118, 1579602081, 3475202098, 3570016981, 3935982941])("a tight hook still saves a simple ring at seed %i", seed => {
  const { brief } = randomWorldBrief({ id: "bay", name: "Bay", seed, size: "2km", landform: "island",
    islandForm: "shelteredBay", mountainHeight: "medium", settlements: [] });
  expect(normalizeWorldBrief(brief).issues).toEqual([]);
});

test.each([
  // Across the mouth, the shoulder rounds back while the adjoining banks stay dry.
  { seed: 1, wet: [[-100, 520]], dry: [[-110, 408], [-275, 514]] },
  // The inner flank bows into the arm and the tip tapers towards the outer shore.
  { seed: 6, wet: [[425, -320], [342, -646]], dry: [[425, -170], [425, -470], [585, -670]] },
] as const)("the revised coast retains its characteristic bends at seed $seed", ({ seed, wet, dry }) => {
  const { brief: raw } = randomWorldBrief({ id: "bay", name: "Bay", seed, size: "2km", landform: "island",
    islandForm: "shelteredBay", mountainHeight: "medium", settlements: [{ type: "village" }, { type: "hamlet" }] });
  const { brief, issues } = normalizeWorldBrief(JSON.parse(JSON.stringify(raw)));
  expect(issues).toEqual([]);
  const ocean = islandOcean(brief!)!;
  for (const [east, north] of wet) expect(ocean.distance(east, -north)).toBeLessThan(-10);
  for (const [east, north] of dry) expect(ocean.distance(east, -north)).toBeGreaterThan(10);
  const [east, north] = brief!.terrain.island!.headland!.center;
  expect(ocean.distance(east, -north)).toBeGreaterThan(10);
});

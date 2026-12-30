import { expect, test, vi } from "vitest";
import { roadSection } from "../procgen/road/roadSection.ts";
import { createFootpaths } from "./footpaths.ts";
import { splineToPolyline } from "./landscape.ts";
import { defaultTraffic, pathProfile, snowUseProfile, SnowUseProfiles, wheelLines } from "./snowUse.ts";
import type { WorldTerrainSpline } from "./terrainTypes.ts";
import { createFlatWorldTerrain } from "./worldTerrainCreate.ts";

const section = (lanes: number, laneWidth: number, centre = 0) => roadSection({
  carriageway: { lanes, laneWidth, centre, crown: 0, material: null }, left: [], right: [], mirror: true,
  edge: { width: .2, lift: .02, embed: .04 }, paintMargin: .5, module: { length: 8, ringSpacing: 1 },
});

test("wheel lines use actual lanes and built strips, and generated sections name them only when the width misleads", () => {
  const old = section(2, 3.5), narrow = section(1, 3), track = section(1, 4.6);
  expect(wheelLines(snowUseProfile(old), 0)).toEqual([-2.5, -1]);
  expect(wheelLines(snowUseProfile(old), 1)).toEqual([1, 2.5]);
  expect(wheelLines(snowUseProfile(narrow), 0)).toEqual([-.75, .75]);
  expect(wheelLines(snowUseProfile(track), 0)).toEqual([-.75, .75]);
  expect([old, narrow, track].some((s) => "lanes" in s)).toBe(false);
  expect(wheelLines(snowUseProfile(section(3, 3)), 2)).toEqual([2.25, 3.75]);
  const farm = section(1, 2.5, 1);
  expect(wheelLines(snowUseProfile(farm), 0)).toEqual([-.875, .875]);
  expect([old, narrow, farm].map(defaultTraffic)).toEqual([.5, .25, .2]);
});

test("wheels stay between the edge lines, off a street's parking bays", () => {
  const markings = { centre: "dashed", edges: true, color: "#fff", width: .12, inset: 2.2, dash: 3, gap: 3, wear: 0 } as const;
  const street = snowUseProfile({ ...section(2, 5.7), markings });
  expect(street.half).toBeCloseTo(3.5, 6);
  expect(wheelLines(street, 1)[1]).toBeCloseTo(2.5, 6);
  expect(snowUseProfile({ ...section(2, 5.7), markings: { ...markings, edges: false } }).half).toBeCloseTo(5.7, 6);
});

test("overflow reuses the closest profile of the same kind and warns once", () => {
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  try {
    const profiles = new SnowUseProfiles();
    const street = profiles.add(snowUseProfile(section(1, 3)));
    for (let i = 1; i <= 31; i++) profiles.add(pathProfile(i / 12));
    expect(profiles.add(pathProfile(3))).toBe(32);
    expect(profiles.add(snowUseProfile(section(1, 2)))).toBe(street);
    expect(warn).toHaveBeenCalledTimes(1);
  } finally { warn.mockRestore(); }
});

test("a taper-free painted bend uses the bake's centre line and one distance through both segments", () => {
  const { def } = createFlatWorldTerrain({ name: "Path", tilesX: 1, tilesZ: 1, tileQuads: 64, spacing: 2, baseHeight: 0 });
  const path: WorldTerrainSpline = {
    id: "trail", smooth: true, coordinateSpace: "world",
    points: [[0, 0], [4, 10], [0, 20]].map(([x, z], i) => ({ id: String(i), position: [x!, 0, z!], width: 6, falloff: 2 })),
    segments: [0, 1].map(i => ({ id: String(i), startPointId: String(i), endPointId: String(i + 1),
      paint: { enabled: true, strength: 1, layerId: "any", width: 1.5 } })),
  };
  def.splines = [path];
  const paths = createFootpaths(def);
  let last = -1;
  for (const { start, end } of splineToPolyline(path)) {
    const x = (start.position[0] + end.position[0]) / 2, z = (start.position[2] + end.position[2]) / 2;
    const dx = end.position[0] - start.position[0], dz = end.position[2] - start.position[2];
    const at = (d: number) => paths.useAt(x + dz * d / Math.hypot(dx, dz), z - dx * d / Math.hypot(dx, dz), 1)!;
    const hit = at(-.4);
    expect(hit.across).toBeCloseTo(-.4, 6);
    expect(hit.along).toBeGreaterThan(last);
    last = hit.along;
    expect(hit.traffic).toBe(.4);
    expect(at(.9).traffic).toBeCloseTo(.2);
    expect(at(1.2).traffic).toBe(0);
  }
  expect(last).toBeGreaterThan(20);
  path.segments[0]!.deck = { width: 2 };
  path.segments[1]!.mesh = { enabled: true, assetId: "road" };
  expect(createFootpaths(def).empty).toBe(true);
  delete path.segments[0]!.deck;
  path.segments[0]!.paint!.width = 3.01;
  expect(createFootpaths(def).empty).toBe(true);
  path.segments[0]!.paint!.width = 3;
  path.hidden = true;
  expect(createFootpaths(def).empty).toBe(true);
});

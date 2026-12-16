import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { createFlatWorldTerrain } from "../../terrain/worldTerrainCreate.ts";
import { createBriefTerrain } from "../briefTerrain.ts";
import { coverPaint, DEFAULT_COVER_DENSITIES, normalizeGroundCover } from "../groundCover.ts";
import type { WorldPoint } from "../normalize.ts";
import { randomWorldBrief } from "../randomWorld.ts";
import type { WorldRecipe } from "../recipe.ts";
import { briefToWorld, normalizeWorldBrief } from "../worldBrief.ts";
import { clearLayer, lotClearingSources } from "./lotClearing.ts";

const square = (x: number, z: number, half: number): WorldPoint[] => [[x - half, z - half], [x + half, z - half], [x + half, z + half], [x - half, z + half]];

test("opens the forest on used lots, pads, steps and bridge spans only, the same on both sides of a tile edge", () => {
  const { def, tiles } = createFlatWorldTerrain({ name: "Lots", tilesX: 2, tilesZ: 1, tileQuads: 64, spacing: 2, baseHeight: 0, heightMin: -10, heightMax: 10 });
  def.layers = ["open", "a", "b", "c", "forest"].map((id) => ({ id, name: id, color: "#ffffff" }));
  for (const tile of tiles.values()) {
    tile.layerCount = 5;
    tile.weights = new Uint8Array(tile.size * tile.size * 8);
    for (let i = 0; i < tile.size * tile.size; i++) tile.weights[tile.size * tile.size * 4 + i * 4] = 255;
  }
  const recipe = { generated: {
    parcels: [{ id: "built", settlement: "s", role: "house", polygon: square(0, 0, 8) }, { id: "idle", settlement: "s", polygon: square(44, 0, 8) }],
    pads: [{ id: "p", settlement: "s", height: 0, polygon: square(-40, 0, 4), stairs: [{ foot: [-40, 16], head: [-40, 4], width: 3, low: 0, high: 1 }] }],
  } } as unknown as WorldRecipe;
  const road = { id: "wb-road-e", points: [[-40, -60], [-40, -40], [-20, -40], [60, -40]].map(([x, z], i) => ({ id: `p${i}`, position: [x, 0, z], width: 6, falloff: 4 })),
    segments: [true, false, true].map((enabled, i) => ({ id: `s${i}`, startPointId: `p${i}`, endPointId: `p${i + 1}`, deform: { enabled } })) };
  clearLayer(def, tiles, lotClearingSources(recipe, [road] as unknown as Parameters<typeof lotClearingSources>[1], []), "forest", "open");
  const at = (x: number, z: number) => [...tiles.values()].flatMap((tile) => {
    const i = (x - def.origin[0]) / 2 - tile.x * 64, j = (z - def.origin[2]) / 2 - tile.z * 64;
    if (i < 0 || j < 0 || i > 64 || j > 64) return [];
    const k = (j * tile.size + i) * 4;
    return [[tile.weights[k]!, tile.weights[tile.size * tile.size * 4 + k]!]];
  });
  for (const [x, z] of [[4, 0], [10, 0], [-40, 0], [-40, 14], [-30, -40], [-30, -44]] as const) expect(at(x, z)).toEqual([[255, 0]]);
  for (const [x, z] of [[44, 0], [20, 0], [-20, 20], [30, -40]] as const) expect(at(x, z)).toEqual([[0, 255]]);
  for (let z = -64; z <= 64; z += 2) {
    const edge = at(0, z);
    expect(edge).toHaveLength(2);
    expect(edge[0]).toEqual(edge[1]);
    expect(edge[0]![0]! + edge[0]![1]!).toBe(255);
  }
});

test("the cover keeps its forest round a generated settlement and opens it round a protected one", () => {
  const cover = normalizeGroundCover(JSON.parse(readFileSync("content/packs/worldbuilder/covers/forest.cover.json", "utf8")).data).cover!;
  const { brief } = normalizeWorldBrief(randomWorldBrief({
    id: "w", name: "w", size: "2km", landform: "plain", seed: 1, mountainHeight: "medium", cover: "forest",
    settlements: [{ type: "village" }], rivers: 0, lakes: 0,
  }).brief);
  const forestAt = (keep: boolean) => {
    const world = { ...brief!, settlements: brief!.settlements.map((settlement) => ({ ...settlement, protected: keep })) };
    const centre = briefToWorld(world, world.settlements[0]!.center);
    const paint = coverPaint(cover, world, createBriefTerrain(world), DEFAULT_COVER_DENSITIES, { clearings: [], snowLine: null });
    return paint(...centre, 0, 10)[cover.layers.findIndex(({ id }) => id === cover.roles.forest)]!;
  };
  expect(forestAt(false)).toBeGreaterThan(0.9);
  expect(forestAt(true)).toBe(0);
});

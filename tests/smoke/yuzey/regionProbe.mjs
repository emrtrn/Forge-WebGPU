// Same query on the command line, in the editor's edit session and over Play's resident tiles.
import { createRegionalTerrain } from "../../../src/engine/terrain/regionalTerrain.ts";
import { createBrushRegion, createPolygonRegion, createSplineRegion } from "../../../src/engine/terrain/surfaceRegions.ts";
import { restoreSurfaceEdits } from "../../../src/engine/terrain/surfaceEdits.ts";

export function probe(def, tiles, { text, base }, reverse = false) {
  const road = def.layers.findIndex(l => l.id === "road");
  const shared = { version: 1, priority: 1, transition: 1, geometrySpacing: 0.5, paintSpacing: 0.25, layer: road };
  const { sources, conflicts } = restoreSurfaceEdits(text, base);
  if (conflicts.length) throw new Error("Changed input tiles");
  const sourcesAtSeam = [
    createSplineRegion({ ...shared, source: "new-road", id: "curve", points: [
      { x: -10, z: -23, height: 1, width: 2 }, { x: 0, z: -20, height: 1.5, width: 3 },
      { x: 10, z: -23, height: 1, width: 2 },
    ] }),
    createPolygonRegion({ ...shared, source: "plot", id: "pad", height: 0.4, slopeX: 0.05,
      polygon: [[-5, 15], [5, 15], [4, 23], [-4, 25]] }),
    ...sources.map(createBrushRegion),
  ];
  const world = createRegionalTerrain(def, tiles);
  const points = [-20, 20, 0].flatMap(z => [-0.25, 0, 0.25].map(x => [x, z]));
  const read = () => points.map(([x, z]) => {
    const result = world.sample(x, z);
    if (!result) throw new Error("Missing resident tile");
    const { height, weights, geometrySpacing, paintSpacing, effects } = result;
    return { height, weights, geometrySpacing, paintSpacing, effects: effects.length };
  });
  const original = read();
  // The saved diagonal path already affected these tiles. Even a new piece
  // of that source with a different ID and conspicuous target must be ignored.
  world.upsert(createSplineRegion({ ...shared, source: "diagonal", id: "baked-piece", points: [
    { x: -4, z: -3, height: 12, width: 4 }, { x: 4, z: 3, height: 12, width: 4 },
  ] }));
  const baked = read();
  for (const region of reverse ? sourcesAtSeam.reverse() : sourcesAtSeam) world.upsert(region);
  const active = read();
  for (const region of sourcesAtSeam) world.remove(region.id);
  return { points, original, baked, active, removed: read() };
}

import assert from "node:assert/strict";
import { test } from "vitest";
import { corridorLevel, splineToPolyline } from "../terrain/landscape.ts";
import type { TerrainSpline } from "../terrain/terrainTypes.ts";
import { tiltMouths } from "./junctionTilt.ts";

const road = (id: string, points: [number, number, number][]): TerrainSpline => ({
  id, coordinateSpace: "world",
  points: points.map((position, i) => ({ id: `${id}-${i}`, position, width: 10, falloff: 3 })),
  segments: points.slice(1).map((_, i) => ({ id: `${id}-s${i}`, startPointId: `${id}-${i}`, endPointId: `${id}-${i + 1}`, mesh: { enabled: true, assetId: "m" } })),
}) as TerrainSpline;

// Climbs 10% along +X; the side road leaves its side at x = 0.
const main = road("main", [[-50, -5, 0], [50, 5, 0]]);
const side: [number, number, number][] = [[0, 0, 5], [0, 0, 8], [0, 0, 11], [0, 0, 40]];

test("a side road lies in the slope of the road it joins and levels out after it, whichever way it was drawn", () => {
  for (const points of [side, [...side].reverse()]) {
    const [{ spline }] = tiltMouths([{ spline: road("side", points) } as never], [main]) as unknown as [{ spline: TerrainSpline }];
    const pieces = splineToPolyline(spline), first = points === side;
    const mouth = first ? { ...pieces[0]!, t: 0 } : { ...pieces.at(-1)!, t: 1 };
    assert.ok(Math.abs(corridorLevel(mouth, 4, 5) - 0.4) < 1e-6, "uphill kerb");
    assert.ok(Math.abs(corridorLevel(mouth, -4, 5) + 0.4) < 1e-6, "downhill kerb");
    const far = first ? { ...pieces.at(-1)!, t: 1 } : { ...pieces[0]!, t: 0 };
    assert.equal(corridorLevel(far, 4, 40), 0);
  }
});

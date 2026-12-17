import assert from "node:assert/strict";
import { test } from "vitest";
import { generateRoadModule } from "./roadModule.ts";
import { roadPreviewStrips } from "./roadPreview.ts";

const module = generateRoadModule({
  carriageway: { lanes: 1, laneWidth: 4, centre: 0, crown: 0.02, material: null },
  left: [{ kind: "shoulder", width: 0.5, height: 0, material: null }], mirror: true, right: [],
  edge: { width: 0.4, embed: 0.05, lift: 0.02 }, module: { length: 8, ringSpacing: 1 }, paintMargin: 0.5,
});

test("road preview strips weld the copies and keep metre UVs running along the path", () => {
  const strips = roadPreviewStrips(module);
  assert.deepEqual(strips.map(({ name }) => name), ["Straight", "Curve", "Slope"]);
  // UV runs in metres along the path: 3 modules, a quarter turn of radius 3 x 5.8 m, 3 modules.
  const lengths = [3 * module.length, 3 * 5.8 * Math.PI / 2, 3 * module.length];
  for (const [i, strip] of strips.entries()) {
    const [part] = strip.parts;
    const vertices = module.parts[0]!.mesh.positions.length / 3;
    const ring = vertices / module.rings;
    // Each copy after the first shares its start ring with the copy before it.
    assert.equal(part!.mesh.positions.length / 3, strip.copies * vertices - (strip.copies - 1) * ring, strip.name);
    const v = Array.from({ length: part!.uvs.length / 2 }, (_, i) => part!.uvs[i * 2 + 1]!);
    assert.ok(Math.abs(Math.max(...v) - lengths[i]!) < 0.05, `${strip.name} UV ${Math.max(...v)}`);
  }
  const slope = strips[2]!.parts[0]!.mesh.positions;
  const top = Math.max(...Array.from({ length: slope.length / 3 }, (_, i) => slope[i * 3 + 1]!));
  assert.ok(top > 2.5 && top < 3.1, `slope rises ${top}`);
});

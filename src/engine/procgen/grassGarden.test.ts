import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "vitest";
import { generateGrass, type GrassShape } from "./grass.ts";
import { GARDEN_BED_SIZE, GARDEN_FORMS } from "./grassGarden.ts";
import { meshBounds, validateMesh } from "./mesh.ts";
import { generateTree } from "./tree/treeGenerator.ts";
import { TRELLIS_DEPTH } from "./tree/crown/trellisSkeleton.ts";

const PLANTS = "content/packs/anatolian-town/plants";
const recipe = <T>(name: string): T => JSON.parse(readFileSync(`${PLANTS}/${name}`, "utf8")) as T;
const BEDS = { "bed-cabbage": "CabbageBed", "bed-beans": "BeanBed", "bed-leeks": "LeekBed" } as const;

test.each(GARDEN_FORMS)("%s fills its bed with rooted plants that leave in winter", (form) => {
  const shape = recipe<GrassShape>(`${BEDS[form]}.grassrecipe.json`), lods = generateGrass(shape, 5);
  assert.deepEqual(lods, generateGrass(shape, 5));
  for (const [lod, { mesh, wind }] of lods.entries()) {
    assert.deepEqual(validateMesh(mesh), []);
    assert.ok(mesh.indices.length / 3 <= [7000, 1000][lod]!, `LOD${lod}: ${mesh.indices.length / 3}`);
    const { min, max } = meshBounds(mesh);
    for (const [axis, size] of [[0, GARDEN_BED_SIZE[0]], [2, GARDEN_BED_SIZE[1]]] as const) {
      assert.ok(max[axis] - min[axis] > size * 0.7 && Math.max(max[axis], -min[axis]) < size / 2 + 0.15, `${min[axis]} ${max[axis]}`);
    }
    // Everything opens with the Blossom season but the bean canes, which the wind leaves alone.
    let fixed = 0;
    for (let i = 0; i < wind.length; i += 4) if (mesh.colors![i + 3] === 1) { fixed++; assert.equal(wind[i], 0); }
    assert.equal(fixed > 0, form === "bed-beans");
  }
  assert.ok(meshBounds(lods[0].mesh).min[1] <= -0.1);
});

test("the grape vine covers its trellis and leaves the room under it open", () => {
  const data = recipe<Record<string, unknown> & { height: number; growth: { width: number } }>("GrapeVine.treerecipe.json");
  const vine = generateTree({ ...data, seed: 1 });
  assert.ok(vine.ok);
  const length = data.height * data.growth.width;
  for (const { leaves, wood } of vine.lods) {
    for (const mesh of [leaves!, wood]) assert.deepEqual(validateMesh(mesh), []);
    const { min, max } = meshBounds(leaves!);
    assert.ok(max[0] - min[0] > length && max[2] - min[2] > length * TRELLIS_DEPTH);
    assert.ok(max[1] < data.height + 0.8, `${max[1]}`);
    // Shoots hang over the eaves only; one walks upright under the rest.
    const { positions } = leaves!;
    for (let i = 0; i < positions.length; i += 3) {
      const inside = Math.abs(positions[i]!) < length / 2 - 0.5 && Math.abs(positions[i + 2]!) < length * TRELLIS_DEPTH / 2 - 0.5;
      assert.ok(!inside || positions[i + 1]! > 1.7, `${positions[i + 1]}`);
    }
  }
});

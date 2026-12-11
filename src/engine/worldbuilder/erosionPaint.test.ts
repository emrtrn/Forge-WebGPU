import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "vitest";
import { createErosionPaint } from "./erosionPaint.ts";
import { groundCoverForTerrain, normalizeGroundCover } from "./groundCover.ts";
import { COVERS } from "./randomWorld.ts";

test("erosion trades ground paint bytes and preserves protected roles", () => {
  const { cover } = normalizeGroundCover(JSON.parse(readFileSync(COVERS.meadow.slice(7), "utf8")).data);
  const coastal = groundCoverForTerrain(cover!, true);
  assert.equal(coastal.layers.length, 8);
  // Share layers across roles to exercise source exclusion.
  coastal.roles.waterside = coastal.roles.forest;
  coastal.roles.snow = coastal.meadowPatches!.island;
  coastal.roles.fields = [coastal.roles.snow];
  const { open, pad, rock } = coastal.roles;
  const at = (id: string) => coastal.layers.findIndex((layer) => layer.id === id);
  const paint = createErosionPaint(coastal, 30)!;
  const bytes = Uint8Array.from(coastal.layers, ({ id }) => id === open ? 55 : id === rock ? 50 : 25);
  const deposit = bytes.slice(), wear = bytes.slice(), still = bytes.slice();
  paint(deposit, 1, 20);
  paint(wear, -1, 20);
  paint(still, 0, 20);
  // Too steep to hold soil.
  paint(still, 1, 40);
  assert.deepEqual(still, bytes);
  for (const output of [deposit, wear]) {
    assert.equal(output.reduce((sum, weight) => sum + weight, 0), 255);
    for (const [i, layer] of coastal.layers.entries()) {
      if (layer.id !== open && layer.id !== pad && layer.id !== rock) assert.equal(output[i], bytes[i], layer.id);
    }
  }
  assert.equal(deposit[at(open)], 8);
  assert.equal(deposit[at(rock)], 7);
  assert.equal(deposit[at(pad)], 115);
  assert.equal(wear[at(open)], 5);
  assert.equal(wear[at(rock)], 100);
  assert.equal(wear[at(pad)], bytes[at(pad)]);

  // A fallow field can share the pad layer, as in the Farmland cover.
  coastal.roles.fields.push(pad);
  const fallow = createErosionPaint(coastal, 30)!;
  const protectedSoil = bytes.slice();
  fallow(protectedSoil, 1, 20);
  assert.deepEqual(protectedSoil, bytes);
  fallow(protectedSoil, -1, 20);
  assert.deepEqual(protectedSoil, wear);

  const pilot = Uint8Array.of(100, 50, 50, 25, 20, 10);
  createErosionPaint(null, 30)!(pilot, 1, 20);
  assert.deepEqual(pilot, Uint8Array.of(15, 7, 7, 196, 20, 10));
});

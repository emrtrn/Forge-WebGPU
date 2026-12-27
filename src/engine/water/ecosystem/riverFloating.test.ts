import assert from "node:assert/strict";
import { test } from "vitest";
import { riverFoamState } from "../riverFoam.ts";
import { buildRiverWaterRibbon } from "../riverRibbon.ts";
import { RiverSurfaceQuery } from "../riverSurface.ts";
import { riverSurfaceAnchor } from "./riverFloating.ts";

const ribbon = buildRiverWaterRibbon({
  id: "brook", smooth: false,
  points: [
    { id: "a", position: [0, 2, 0], width: 4, falloff: 0 },
    { id: "b", position: [8, 1.6, 6], width: 4, falloff: 0 },
  ],
  segments: [{ id: "reach", startPointId: "a", endPointId: "b" }],
}, {
  surfaceLevel: 2, widthScale: 1, sampleSpacing: 1, heightAt: (x, z) => 1 + Math.abs(0.8 * z - 0.6 * x) * 0.4,
  localFlow: true, segmentProfiles: [{ splineSegmentRef: "reach", flowSpeedMultiplier: 1.5 }],
});
const query = new RiverSurfaceQuery(ribbon.surface, [100, -12, 30]);
const [ox, oy, oz] = query.origin;
const p = ribbon.positions;
const close = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-8, `${a} != ${b}`);

test("river anchor reads the rendered vertex in a translated ribbon", () => {
  const i = ribbon.travel.findIndex((travel, i) => travel > 2 && ribbon.bedDepths[i]! > 0.2 && ribbon.lateralOffsets[i]! > 0);
  assert.ok(i >= 0);
  const x = ox + p[3 * i]!, z = oz + p[3 * i + 2]!;
  const a = riverSurfaceAnchor(ribbon, query, x, z);
  assert.ok(a);
  assert.deepEqual([a.x, a.z], [x, z]);
  close(a.level, oy + p[3 * i + 1]!);
  close(a.travel, ribbon.travel[i]!);
  close(a.lateral, ribbon.lateralOffsets[i]!);
  close(a.depth, ribbon.bedDepths[i]!);
  close(Math.fround(a.speed), riverFoamState(ribbon)[4 * i + 1]!);
  const calm = new Float32Array(ribbon.travel.length);
  calm[i] = 0.75;
  const slowed = riverSurfaceAnchor(ribbon, query, x, z, calm)!;
  close(slowed.calm!, 0.75);
  close(slowed.speed, riverFoamState(ribbon, calm)[4 * i + 1]!);
  assert.ok(slowed.speed < a.speed);
});

test("anchor planes predict independent offsets within the triangle", () => {
  const i = ribbon.indices.findIndex((_, j, ids) => j % 3 === 0 && ids.slice(j, j + 3).every(k => ribbon.bedDepths[k]! > 0.1));
  assert.ok(i >= 0);
  const ids = ribbon.indices.slice(i, i + 3);
  const centre = (axis: number) => ids.reduce((sum, k) => sum + p[3 * k + axis]! / 3, 0);
  const calm = new Float32Array(ribbon.travel.length);
  calm[ids[0]!] = 1;
  const a = riverSurfaceAnchor(ribbon, query, ox + centre(0), oz + centre(2), calm);
  assert.ok(a);
  // The root follows the interpolated current, not the nearest ribbon vertex.
  for (const sign of [1, -1, 0]) {
    const flowDirections = ribbon.flowDirections.slice();
    ids.forEach((k, j) => {
      flowDirections[2 * k] = j === 0 ? sign : 0;
      flowDirections[2 * k + 1] = j === 0 ? 0 : sign;
    });
    const root = riverSurfaceAnchor({ ...ribbon, flowDirections }, query, a.x, a.z, calm)!;
    close(root.flowX, sign / Math.sqrt(5));
    close(root.flowZ, 2 * sign / Math.sqrt(5));
    close(root.speed, a.speed);
  }
  for (const k of ids) {
    const dx = (p[3 * k]! - centre(0)) / 2, dz = (p[3 * k + 2]! - centre(2)) / 2;
    const b = riverSurfaceAnchor(ribbon, query, a.x + dx, a.z + dz, calm);
    assert.ok(b);
    for (const key of ["level", "travel", "lateral", "depth", "speed"] as const) {
      const [gx, gz] = a.grad[key] ?? [0, 0];
      close(b[key], a[key] + gx * dx + gz * dz);
    }
  }
});

test("dry bank inside the strip and points outside it have no anchor", () => {
  assert.equal(riverSurfaceAnchor(ribbon, query, ox + 4 - 1.8, oz + 3 + 2.4), null);
  assert.equal(riverSurfaceAnchor(ribbon, query, ox + 40, oz), null);
});

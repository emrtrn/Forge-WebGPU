/**
 * Track step 2e: scene checks across stages — roads crossing building pads and
 * entrances meeting their pad off level (the Derekavak greybox findings).
 */
// Ported from Forge WebGL tests/engine/sceneCheck.test.ts @ forge-webgl-final (04b5fb23): checks unchanged, run by
// Vitest; whole file. docs/PORT_LOG.md §2.
import assert from "node:assert/strict";
import { type WorldPoint } from "./normalize.ts";
import { checkScene, settlementGround, type CheckPad, type CheckRoad } from "./sceneCheck.ts";
import { test } from "vitest";


type Check = (label: string, fn: () => void) => void;

const pad: CheckPad = { id: "house", polygon: [[0, 0], [12, 0], [12, 9], [0, 9]] as WorldPoint[], height: 50 };
const road = (id: string, points: Array<[number, number, number]>, width = 4.5): CheckRoad => ({ id, points, width });

export function registerSceneCheckTests(check: Check): void {
  check("scene check: a road through a pad is reported; one beside it is not", () => {
    const through = road("through", [[-20, 50, 4], [40, 50, 4]]);
    const beside = road("beside", [[-20, 50, -4], [40, 50, -4]]);
    const issues = checkScene([through, beside], [pad]);
    assert.deepEqual(issues.map((issue) => [issue.kind, issue.road]), [["roadCrossesPad", "through"]]);
    assert.match(issues[0]!.message, /^road through runs [\d.]+ m into pad house$/);
    // Grazing the edge by less than the overlap allowance is fine.
    assert.deepEqual(checkScene([road("graze", [[-20, 50, -1.9], [40, 50, -1.9]])], [pad]), []);
  });

  check("scene check: a road ending at a pad is its entrance; off level it is reported", () => {
    // Arrives from the south and stops at the front edge (z = 0).
    const level = road("drive", [[6, 50, -30], [6, 50, -10], [6, 50, -1]]);
    assert.deepEqual(checkScene([level], [pad]), [], "an entrance at the pad's level, touching its edge");
    const low = road("cutting", [[6, 47, -30], [6, 47, -10], [6, 47, -1]]);
    const issues = checkScene([low], [pad]);
    assert.deepEqual(issues.map((issue) => issue.kind), ["entranceStep"]);
    assert.equal(issues[0]!.message, "road cutting reaches pad house 3 m below its level");
    // Leaving from the pad's edge is the same entrance, the other way round.
    assert.deepEqual(checkScene([road("leaving", [[6, 47, -1], [6, 47, -30]])], [pad]).map((issue) => issue.kind), ["entranceStep"]);
    // A road running past the front and ending beside the pad (at a junction, say) is not its entrance.
    const past = road("past", [[-30, 47, -3], [6, 47, -3]]);
    assert.deepEqual(checkScene([past], [pad]), []);
    // An entrance that runs on into the pad still crosses it.
    const into = road("into", [[6, 50, -30], [6, 50, 6]]);
    assert.deepEqual(checkScene([into], [pad]).map((issue) => issue.kind), ["roadCrossesPad"]);
  });
}

registerSceneCheckTests(test as unknown as Parameters<typeof registerSceneCheckTests>[0]);

test("scene check: a road that goes on as another beside a pad does not enter it there", () => {
  const first = road("first", [[-3, 47, -30], [-3, 47, 2]]);
  assert.deepEqual(checkScene([first], [pad]).map((issue) => issue.kind), ["entranceStep"]);
  assert.deepEqual(checkScene([first, road("second", [[-3, 47, 2], [-3, 47, 40]])], [pad]), []);
});

test("scene check: a road is as wide beside a pad as it is there, not as at its widest", () => {
  const changing = { ...road("town", [[-60, 50, -4], [-20, 50, -4], [40, 50, -4]], 11), halfWidths: [5.5, 2.25, 2.25] };
  assert.deepEqual(checkScene([changing], [pad]), []);
  assert.deepEqual(checkScene([{ ...changing, halfWidths: [2.25, 5.5, 5.5] }], [pad]).map((issue) => issue.kind), ["roadCrossesPad"]);
});

test("settlement metrics follow the built outline, ignore off-map samples and keep signed differences", () => {
  const site = { settlement: "test", center: [0, 0] as WorldPoint, coreRadius: 180, dwellings: 0, program: [],
    core: [[-12, -12], [12, -12], [12, 12], [-12, 12]] as WorldPoint[] };
  const report = settlementGround(site, (x, z) => {
    if (Math.abs(x) > 120 || Math.abs(z) > 120) return null;
    if (Math.abs(x) <= 16 && Math.abs(z) <= 16) return 20;
    return x > 0 ? 32 : x < 0 ? 8 : 20;
  }, () => 23)!;
  assert.equal(report.reliefLossM.core, 3);
  assert.equal(report.earthwork.maxCutM, 15);
  assert.equal(report.earthwork.maxFillM, 9);
  assert.equal(report.earthwork.changedOver1cm, report.earthwork.samples);
  assert.equal(report.pit!.meanDeltaM, 0);
  assert.ok(report.pit!.higherShare > .48 && report.pit!.higherShare <= .5);
  assert.ok(report.pit!.meanRiseM > 5);
  assert.equal(report.slopeDeg.max, 0);
});

import { describe, expect, test } from "vitest";
import { Matrix4, PerspectiveCamera, Quaternion, Vector3 } from "three/webgpu";
import { cullInstanceCounts, frustumPlanesOf, mirrorCullView, type InstanceCullView } from "../../engine/world/instanceCulling.ts";
import { createGpuInstances } from "./gpuInstances.ts";
import { occupiedLods } from "./instanceTiles.ts";

function random(seed: number): () => number {
  let t = seed >>> 0;
  return () => {
    t = (t + 0x6d2b79f5) >>> 0;
    let r = Math.imul(t ^ (t >>> 15), t | 1);
    r ^= r + Math.imul(r ^ (r >>> 7), r | 61);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

function view(position: [number, number, number], target: [number, number, number], far = 400): InstanceCullView {
  const camera = new PerspectiveCamera(60, 16 / 9, 0.1, far);
  camera.position.set(...position);
  camera.lookAt(...target);
  camera.updateMatrixWorld();
  const viewProjection = new Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
  return { planes: frustumPlanesOf(viewProjection.elements, "minusOneToOne"), origin: position };
}

describe("instance tiles", () => {
  test("a diagonal plane rejects an empty foliage draw but retains a grazing sphere", () => {
    const set = createGpuInstances();
    const handle = set.add(new Matrix4().makeTranslation(-0.9, 0, -0.9).toArray());
    const planes = new Float32Array(24);
    planes[0] = planes[2] = Math.SQRT1_2;
    const mask = () => occupiedLods(set.tiles(), planes, [0, 0, 0], { center: [0, 0, 0], radius: 1 }, false, [], 100, 1);
    expect(mask()).toBe(0);
    set.move(handle, new Matrix4().makeTranslation(-Math.SQRT1_2, 0, -Math.SQRT1_2).toArray());
    expect(mask()).toBe(1);
    set.dispose();
  });

  test("every LOD the reference cull fills is in the view's mask, through adds, moves and removals", () => {
    const next = random(7);
    const set = createGpuInstances();
    const matrix = new Matrix4(), q = new Quaternion();
    const place = (): number[] => {
      q.setFromAxisAngle(new Vector3(next() - 0.5, 1, next() - 0.5).normalize(), next() * Math.PI * 2);
      const s = 0.4 + next() * 2;
      return matrix.compose(new Vector3((next() - 0.5) * 400, next() * 20, (next() - 0.5) * 400), q, new Vector3(s, s, s)).toArray();
    };
    const handles = Array.from({ length: 3000 }, () => set.add(place()));
    for (let i = 0; i < 800; i += 1) set.move(handles[i]!, place());
    for (let i = 800; i < 1600; i += 1) set.remove(handles[i]!);
    const views = [
      view([0, 30, 0], [100, 0, 40]), view([150, 2, -150], [0, 0, 0]), view([-260, 60, 0], [-180, 0, 10], 120),
      view([0, 300, 0], [0, 0, 1]),
    ];
    views.push(mirrorCullView(views[1]!, [0, 1, 0, -5]));
    // A shadow cascade's smallest caster: some of the instances, and all of the small batch's.
    views.push({ ...views[0]!, minCasterRadius: 2.2 }, { ...views[3]!, minCasterRadius: 4 });
    let skipped = 0;
    for (const distanceMode of ["origin", "scaled"] as const) {
      for (const batch of [
        { center: [0.2, 1, 0] as [number, number, number], radius: 1.5, distanceMode, cullEnd: 220, lodStarts: [30, 80, 150] },
        { center: [0, 4, 0] as [number, number, number], radius: 5, distanceMode, cullEnd: 1e9, lodStarts: [60] },
      ]) {
        for (const v of views) {
          const reference = cullInstanceCounts(set.matrices(), set.count, batch, v);
          const mask = occupiedLods(set.tiles(), v.planes, v.origin as [number, number, number], batch, distanceMode === "scaled", batch.lodStarts, batch.cullEnd, batch.lodStarts.length + 1, v.minCasterRadius);
          if (batch.radius * 2.4 < (v.minCasterRadius ?? 0)) expect(mask, "all too small for the cascade").toBe(0);
          reference.possible.forEach((count, lod) => {
            if (count > 0) expect((mask >> lod) & 1, `${distanceMode} LOD ${lod}: ${count} instances`).toBe(1);
            else if ((mask >> lod) & 1) return;
            else skipped += 1;
          });
        }
      }
    }
    // It is of use: some views leave LODs out.
    expect(skipped).toBeGreaterThan(5);
  });

  test("a tile goes with its last instance and clear empties them all", () => {
    const set = createGpuInstances();
    const at = (x: number) => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, 0, 0, 1];
    const a = set.add(at(1)), b = set.add(at(2));
    set.add(at(500));
    expect([...set.tiles()].length).toBe(2);
    set.remove(a); set.remove(b);
    expect([...set.tiles()].length).toBe(1);
    set.clear();
    expect([...set.tiles()].length).toBe(0);
  });
});

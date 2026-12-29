import { expect, test } from "vitest";
import {
  BoxGeometry, Frustum, Group, Matrix4, MeshStandardMaterial, PerspectiveCamera, WebGPUCoordinateSystem, type BufferGeometry, type WebGPURenderer,
} from "three/webgpu";
import { createPlacedChunks, placedChunkMeshes, type PlacedChunk, type PlacedChunkMesh } from "./placedChunks.ts";

const COMMAND = 20;
const boxAt = (x: number, z: number): BufferGeometry => new BoxGeometry(2, 2, 2).translate(x, 0, z);
const renderer = { info: { update() {} }, getRenderTarget: () => ({ height: 1000 }) } as unknown as WebGPURenderer;

function looking(x: number, z: number, targetX: number, targetZ: number): PerspectiveCamera {
  const camera = new PerspectiveCamera(60, 1, 0.1, 5000);
  camera.coordinateSystem = WebGPUCoordinateSystem;
  camera.updateProjectionMatrix();
  camera.position.set(x, 0, z);
  camera.lookAt(targetX, 0, targetZ);
  camera.updateMatrixWorld();
  return camera;
}
const begin = (mesh: PlacedChunkMesh, camera: PerspectiveCamera): void => mesh.onBeforeRender(renderer, null, camera);
const drawn = (mesh: PlacedChunkMesh): number[] => (mesh.geometry.indirectOffset as number[]).map((offset) => offset / COMMAND);
const frustumOf = (camera: PerspectiveCamera): Frustum =>
  new Frustum().setFromProjectionMatrix(new Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse), camera.coordinateSystem);

test("the chunks of one material are one mesh whose view draws only the chunks it sees", () => {
  const asphalt = new MeshStandardMaterial(), kerb = new MeshStandardMaterial();
  const chunks: PlacedChunk[] = [boxAt(0, -50), boxAt(0, 50), boxAt(3, -50)].map((geometry) => ({ geometry, material: asphalt, lods: null }));
  const meshes = placedChunkMeshes([...chunks, { geometry: boxAt(0, -50), material: kerb, lods: null }], "road");
  expect(meshes.map(({ material }) => material)).toEqual([asphalt, kerb]);
  const [mesh] = meshes, north = looking(0, 0, 0, -50), south = looking(0, 0, 0, 50);
  // Index count, instances, first index, base vertex, first instance.
  expect([...mesh!.geometry.indirect!.array]).toEqual([36, 1, 0, 0, 0, 36, 1, 36, 24, 0, 36, 1, 72, 48, 0]);
  begin(mesh!, north);
  expect(drawn(mesh!)).toEqual([0, 2]);
  // A reflection drawn from inside the main view's draw leaves that view's list as it was.
  begin(mesh!, south);
  expect(drawn(mesh!)).toEqual([1]);
  mesh!.onAfterRender();
  expect(drawn(mesh!)).toEqual([0, 2]);
  mesh!.onAfterRender();
  expect(mesh!.intersectsFrustum(frustumOf(north))).toBe(true);
  expect(mesh!.intersectsFrustum(frustumOf(looking(0, 200, 0, 400)))).toBe(false);
});

test("a chunk's level follows the distance, from the levels its vertices share", () => {
  const geometry = boxAt(0, 0), indices = [...geometry.index!.array];
  const [mesh] = placedChunkMeshes([{ geometry, material: new MeshStandardMaterial(), lods: [{ indices, error: 0 }, { indices: indices.slice(0, 12), error: 0.1 }] }], "road");
  expect([...mesh!.geometry.indirect!.array]).toEqual([36, 1, 0, 0, 0, 12, 1, 36, 0, 0]);
  expect(mesh!.geometry.index!.count).toBe(48);
  // A tenth of a metre is one pixel of a 1000 pixel, 60 degree view at 87 m.
  for (const [distance, level] of [[80, 0], [100, 1]] as const) {
    begin(mesh!, looking(0, distance, 0, 0));
    expect(drawn(mesh!)).toEqual([level]);
    mesh!.onAfterRender();
  }
});

test("chunks join the scene once compiled, and one dropped meanwhile frees its buffers only then", async () => {
  const parent = new Group();
  let compiled = (): void => {};
  const make = () => createPlacedChunks([{ geometry: boxAt(0, 0), material: new MeshStandardMaterial(), lods: null }], {
    name: "road", source: "road", parent, matrix: new Matrix4().makeTranslation(5, 0, 0), prepare: () => new Promise((resolve) => { compiled = resolve; }),
  });
  const shown = make();
  expect([shown.ready, parent.children.length]).toEqual([false, 0]);
  compiled();
  await Promise.resolve();
  expect([shown.ready, parent.children.length]).toEqual([true, 1]);
  const dropped = make();
  let freed = false;
  dropped.meshes[0]!.geometry.addEventListener("dispose", () => { freed = true; });
  dropped.dispose();
  expect(freed).toBe(false);
  compiled();
  await Promise.resolve();
  expect([freed, dropped.ready, parent.children.length]).toEqual([true, false, 1]);
});

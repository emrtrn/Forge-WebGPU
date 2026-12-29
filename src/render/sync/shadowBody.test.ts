import { expect, test } from "vitest";
import { BackSide, BoxGeometry, BufferAttribute, Group, Matrix4, Mesh, MeshStandardNodeMaterial, PerspectiveCamera, Vector3, type BufferGeometry, type Material } from "three/webgpu";
import { setMaterialCloth } from "../materials/clothWind.ts";
import { createInstanceBatch, type InstancePart } from "./instanceBatches.ts";
import { shadowBodyOf } from "./shadowBody.ts";
import { createInstancedShadowCasters, instancedCasterMask, VISIBLE_CASTER_LAYERS } from "./shadowCasterLayers.ts";

const box = (): BufferGeometry => new BoxGeometry(2, 2, 2);
const part = (material: Material, geometry = box(), local = new Matrix4()): InstancePart => ({ geometry, material, local, name: "part" });
/** Whether every triangle faces away from the origin. */
function outward(geometry: BufferGeometry): boolean {
  const position = geometry.attributes.position!, index = geometry.index!, [a, b, c] = [new Vector3(), new Vector3(), new Vector3()];
  for (let i = 0; i < index.count; i += 3) {
    for (const [k, corner] of [a, b, c].entries()) corner.fromBufferAttribute(position, index.getX(i + k));
    if (b.clone().sub(a).cross(c.clone().sub(a)).dot(a) <= 0) return false;
  }
  return true;
}

test("the plain opaque parts share a body; a cut-out, see-through, displaced or inside-out one casts itself", () => {
  const wall = new MeshStandardNodeMaterial(), roof = new MeshStandardNodeMaterial();
  const leaves = new MeshStandardNodeMaterial({ alphaTest: 0.5 }), glass = new MeshStandardNodeMaterial({ transparent: true, opacity: 0.3 });
  const inside = new MeshStandardNodeMaterial({ side: BackSide });
  const body = shadowBodyOf([part(leaves), part(wall), part(glass), part(roof, box(), new Matrix4().makeTranslation(0, 5, 0)), part(inside)])!;
  expect([...body.parts]).toEqual([1, 3]);
  expect(body.geometry.index!.count).toBe(72);
  body.geometry.computeBoundingBox();
  expect(body.geometry.boundingBox!.max.toArray()).toEqual([1, 6, 1]);
  expect(shadowBodyOf([part(wall), part(glass)])).toBeNull();
  body.release();
});

test("an awning that moves in the wind casts itself; the same material on a part without cloth does not", () => {
  const paint = new MeshStandardNodeMaterial(), wall = new MeshStandardNodeMaterial();
  setMaterialCloth(paint, { amplitude: 0.1, frequency: 1 });
  const withWear = (kind: number, free: number): BufferGeometry => {
    const geometry = box(), count = geometry.attributes.position!.count;
    return geometry.setAttribute("_wear", new BufferAttribute(Float32Array.from({ length: count * 4 }, (_, i) => [kind + 0.25, 0, 0, free][i % 4]!), 4));
  };
  const body = shadowBodyOf([part(wall), part(paint, withWear(6, 1)), part(paint, withWear(6, 0)), part(paint, withWear(3, 1))])!;
  expect([...body.parts]).toEqual([0, 2, 3]);
  body.release();
});

test("a mirrored part keeps its faces outward", () => {
  const material = new MeshStandardNodeMaterial();
  const body = shadowBodyOf([part(material, box(), new Matrix4().makeScale(-1, 1, 1)), part(material, box(), new Matrix4().makeScale(-2, 1, 1))])!;
  expect(outward(body.geometry)).toBe(true);
  body.release();
});

test("batches of one template share the body, and it follows vertices written in place", () => {
  const parts = [part(new MeshStandardNodeMaterial()), part(new MeshStandardNodeMaterial())];
  const a = shadowBodyOf(parts)!, b = shadowBodyOf(parts.map((one) => ({ ...one, local: one.local.clone() })))!;
  expect(b.geometry).toBe(a.geometry);
  let freed = 0;
  a.geometry.addEventListener("dispose", () => { freed += 1; });
  a.release();
  a.release();
  expect(freed).toBe(0);
  const position = parts[0]!.geometry.attributes.position!;
  position.setXYZ(0, 9, 9, 9);
  b.refresh();
  expect(b.geometry.attributes.position!.getX(0)).toBe(1);
  position.needsUpdate = true;
  b.refresh();
  expect(b.geometry.attributes.position!.getX(0)).toBe(9);
  b.release();
  expect(freed).toBe(1);
});

test("the sun's cameras draw the body, every other camera the parts; a hidden zone draws neither", () => {
  const scene = new Group(), casters = createInstancedShadowCasters(), camera = new PerspectiveCamera(), other = new Set([camera]);
  const profile = { texels: [0.1, 0.2, 0.4], splits: [10, 30, 100], minTexels: 2 };
  const glass = new MeshStandardNodeMaterial({ transparent: true, opacity: 0.3 });
  const batch = createInstanceBatch({ name: "house", parent: scene, castShadow: true, shadowCasters: casters });
  batch.setParts([part(new MeshStandardNodeMaterial()), part(new MeshStandardNodeMaterial()), part(glass)], undefined, 0.3);
  batch.set("a", new Matrix4().makeTranslation(4, 0, 0), null, "act_a");
  batch.flush();
  const body = scene.children.find(({ name }) => name === "house/shadow") as Mesh, [wall] = batch.meshes;
  const shadowMask = instancedCasterMask(1), sees = (object: { layers: { mask: number } }, mask: number): boolean => (object.layers.mask & mask) !== 0;
  // The main camera's layers, as the frame's cull sets them (gpuDriven.ts).
  const mainMask = 1 | VISIBLE_CASTER_LAYERS;
  expect(batch.meshes).toHaveLength(3);
  // Nothing changed layers before the frame's cull: the parts cast.
  expect(wall!.layers.mask).toBe(1);
  casters.update(scene, camera, profile, other);
  expect([sees(body, shadowMask), sees(wall!, shadowMask)]).toEqual([true, false]);
  expect([sees(body, mainMask), sees(wall!, mainMask)]).toEqual([false, true]);
  // Without cascade classes too the sun's cameras see the body only.
  casters.update(scene, camera, null, new Set());
  expect(sees(wall!, instancedCasterMask(undefined))).toBe(false);
  batch.setZoneMode("hidden");
  casters.update(scene, camera, profile, other);
  expect([sees(body, shadowMask), wall!.layers.mask === body.layers.mask]).toEqual([false, true]);
  batch.dispose();
  expect(scene.children).toHaveLength(0);
});

import { Matrix4, Mesh, type Object3D } from "three/webgpu";
import { mergeBakedPieces, signatureOf } from "../resources/modelParts.ts";

/** Draw the intact body's rigid leaves once per compatible material. Keep the
 * original nodes (including their order for DentTarget) and warm their pipelines.
 * Restore them before any damage update, so a torn-off part stays hidden. */
export function batchVehicleBody(model: Object3D, wheels: ReadonlySet<string>): () => void {
  const buckets = new Map<string, { mesh: Mesh; local: Matrix4 }[]>();
  const collect = (object: Object3D, parent: Matrix4) => {
    if (!object.visible || wheels.has(object.name)) return;
    if (object.matrixAutoUpdate) object.updateMatrix();
    const local = new Matrix4().multiplyMatrices(parent, object.matrix);
    if (object.children.length) {
      for (const child of object.children) collect(child, local);
      return;
    }
    if (!(object instanceof Mesh) || Object.getPrototypeOf(object) !== Mesh.prototype || object.count !== 1 || object.animations.length) return;
    const { geometry, material } = object;
    if (Array.isArray(material) || material.transparent || material.transmission || material.isShaderMaterial ||
        object.customDepthMaterial || object.customDistanceMaterial || geometry.drawRange.start || geometry.drawRange.count !== Infinity) return;
    // Baking into a quantized position attribute can clamp the translation.
    if (!(geometry.attributes.position?.array instanceof Float32Array) || local.determinant() <= 0) return;
    const signature = signatureOf(geometry);
    if (signature === null) return;
    const key = [material.uuid, signature, object.castShadow, object.receiveShadow, object.layers.mask, object.renderOrder, object.frustumCulled].join("/");
    const list = buckets.get(key) ?? [];
    list.push({ mesh: object, local });
    buckets.set(key, list);
  };
  if (!model.animations.length && !wheels.has(model.name)) {
    const identity = new Matrix4();
    for (const child of model.children) collect(child, identity);
  }
  const originals: Mesh[] = [], merged: Mesh[] = [];
  for (const list of buckets.values()) {
    if (list.length < 2) continue;
    const geometry = mergeBakedPieces(list.map(({ mesh, local }) => ({ geometry: mesh.geometry, local, range: null })));
    if (!geometry) continue;
    const body = list[0]!.mesh.clone(false);
    body.name = "Vehicle body / " + (Array.isArray(body.material) ? "" : body.material.name);
    body.geometry = geometry;
    body.matrixAutoUpdate = false;
    body.matrix.identity();
    body.matrixWorldNeedsUpdate = true;
    model.add(body);
    merged.push(body);
    for (const { mesh } of list) {
      mesh.visible = false;
      originals.push(mesh);
    }
  }
  return () => {
    for (const mesh of originals) mesh.visible = true;
    for (const body of merged) {
      body.removeFromParent();
      body.geometry.dispose();
    }
  };
}

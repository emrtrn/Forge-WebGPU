// Capsule shadows (crowds): figures whose shadow is an upright capsule instead
// of their own mesh. One instanced mesh draws them all into the sun's shadow
// maps, so a crowd costs one draw per map and none of its bones.
//
// It stands on the engine's shadow only layer: the cameras of the sun's shadow
// maps draw that layer and no other camera does, so nothing of it reaches the
// picture. (Forge WebGL's game hid it with `colorWrite: false`, because there
// the shadow pass tested the viewing camera's layers.) Point and spot lights do
// not draw the layer: a capsule figure casts no shadow from a lamp.

import { CapsuleGeometry, InstancedMesh, Matrix4, MeshBasicNodeMaterial, type Object3D } from "three/webgpu";
import { setDrawLayer, ZONE_SHADOW_LAYER } from "../gpu/gpuDrivenBatch.ts";

/** Only an outline in a shadow map is ever seen of it. */
const CAP_SEGMENTS = 3, RADIAL_SEGMENTS = 8;
const FIRST_CAPACITY = 32;

export interface CapsuleShadows {
  /** Starts this frame's list. */
  begin(): void;
  /** A capsule on the Y axis of `world`, from `bottom` to `top`. */
  add(world: Matrix4, bottom: number, top: number, radius: number): void;
  end(): void;
  readonly count: number;
  dispose(): void;
}

export function createCapsuleShadows(parent: Object3D): CapsuleShadows {
  let mesh: InstancedMesh | null = null;
  let written = 0;
  const local = new Matrix4(), matrix = new Matrix4();
  // One shape for every figure: radius 1, 3 high, so a tall one keeps rounder ends than a stretched sphere.
  const geometry = new CapsuleGeometry(1, 1, CAP_SEGMENTS, RADIAL_SEGMENTS);
  const material = new MeshBasicNodeMaterial();
  const grow = (): InstancedMesh => {
    const next = new InstancedMesh(geometry, material, (mesh?.instanceMatrix.count ?? FIRST_CAPACITY / 2) * 2);
    next.name = "capsule shadows";
    next.castShadow = true;
    next.matrixAutoUpdate = false;
    // Its figures stand anywhere, and move every frame.
    next.frustumCulled = false;
    setDrawLayer(next, ZONE_SHADOW_LAYER);
    if (mesh) {
      next.instanceMatrix.array.set(mesh.instanceMatrix.array);
      mesh.removeFromParent();
      mesh.dispose();
    }
    parent.add(next);
    return next;
  };
  return {
    get count() { return written; },
    begin() { written = 0; },
    add(world, bottom, top, radius) {
      if (!mesh || written === mesh.instanceMatrix.count) mesh = grow();
      local.makeScale(radius, (top - bottom) / 3, radius).setPosition(0, (bottom + top) / 2, 0);
      mesh.setMatrixAt(written, matrix.multiplyMatrices(world, local));
      written += 1;
    },
    end() {
      if (!mesh) return;
      mesh.count = written;
      mesh.visible = written > 0;
      if (written > 0) mesh.instanceMatrix.needsUpdate = true;
    },
    dispose() {
      mesh?.removeFromParent();
      mesh?.dispose();
      geometry.dispose();
      material.dispose();
      mesh = null;
    },
  };
}

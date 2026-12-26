// Whose shadow can fall into the view (crowds). A body outside the view still
// throws one into it, so what may be left out of the shadow maps, and left
// unposed, is a body whose shadow cannot get there either.

import { Vector3, type DirectionalLight, type Object3D, type PointLight, type Sphere, type SpotLight } from "three/webgpu";
import { sphereReaches } from "../../engine/animation/animationRate.ts";
import { FOLLOW_SHADOW_DEPTH } from "./sunShadow.ts";

/** The lights that cast this frame: directions a shadow is thrown along, and where lamps reach. */
export interface ShadowReach {
  update(...parents: readonly Object3D[]): void;
  /** `body` in world space. */
  enters(planes: ArrayLike<number>, body: Sphere): boolean;
}

type AnyLight = Partial<DirectionalLight> & { isDirectionalLight?: boolean; isPointLight?: boolean; isSpotLight?: boolean };

export function createShadowReach(): ShadowReach {
  let sweeps: [number, number, number][] = [];
  let lamps: { readonly at: Vector3; readonly distance: number }[] = [];
  const from = new Vector3(), to = new Vector3();
  const take = (object: Object3D): void => {
    const light = object as unknown as AnyLight;
    if (!light.castShadow || !object.visible) return;
    if (light.isDirectionalLight) {
      from.setFromMatrixPosition(object.matrixWorld);
      to.setFromMatrixPosition(light.target!.matrixWorld).sub(from).setLength(FOLLOW_SHADOW_DEPTH);
      // A cascaded sun has a light per cascade beside it, all along one direction.
      if (!sweeps.some(([x, y, z]) => Math.abs(x - to.x) + Math.abs(y - to.y) + Math.abs(z - to.z) < 0.01)) sweeps.push([to.x, to.y, to.z]);
    } else if (light.isPointLight || light.isSpotLight) {
      const { distance } = object as unknown as PointLight | SpotLight;
      lamps.push({ at: new Vector3().setFromMatrixPosition(object.matrixWorld), distance: distance > 0 ? distance : Infinity });
    }
  };
  return {
    update(...parents) {
      sweeps = [];
      lamps = [];
      // The light bindings' places: under the scene or the root, or in an actor's holder there.
      for (const parent of parents) for (const child of parent.children) {
        take(child);
        if (!parents.includes(child)) for (const inner of child.children) take(inner);
      }
    },
    enters(planes, { center, radius }) {
      // A lamp's light goes every way: whatever it lights may cast into the view.
      return lamps.some(({ at, distance }) => at.distanceTo(center) <= distance + radius)
        || sweeps.some((sweep) => sphereReaches(planes, center.x, center.y, center.z, radius, sweep));
    },
  };
}

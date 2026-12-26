// Point and spot lights without shadows as uniform arrays. three keys every lit
// material by the id of each light in the scene, so one added, removed or
// replaced light compiled all of them again: dropping a vehicle (two
// headlights) into a full level froze the editor. Here the shaders loop over
// however many lights there are, and only a shadow-casting light, a projected
// spot light, a directional or an ambient light stays in the key.
//
// three's DynamicLighting does the same, but ignores the lights over its limit,
// compiles once more for the first light of a kind and puts a loop per kind in
// every shader. Here both kinds share its spot loop: a point light is a spot
// light whose cone takes every direction.

import SpotLightDataNode from "three/examples/jsm/tsl/lighting/data/SpotLightDataNode.js";
import { Lighting, LightsNode, NodeUtils, type Light, type LightingNode, type NodeBuilder, type NodeFrame, type SpotLight, type Vector4 } from "three/webgpu";

/** Lights before the arrays double (each growth compiles the scene's lit materials once). */
export const BATCHED_LIGHTS = 32;

/** What three's types leave out of its spot data node. */
interface SpotData {
  readonly maxCount: number;
  readonly _cones: Vector4[];
  setLights(lights: readonly Light[]): unknown;
  update(frame: NodeFrame): boolean | undefined;
}

const isPoint = (light: Light): boolean => (light as { isPointLight?: boolean }).isPointLight === true;

function canBatch(light: Light): boolean {
  if (light.castShadow) return false;
  const spot = light as Partial<SpotLight> & { colorNode?: unknown };
  return isPoint(light) || (spot.isSpotLight === true && !spot.map && !spot.colorNode);
}

/** A point light read as a spot light: its live values, aimed nowhere. */
const pointSpots = new WeakMap<Light, Light>();
function asSpot(light: Light): Light {
  if (!isPoint(light)) return light;
  let spot = pointSpots.get(light);
  if (!spot) {
    spot = Object.create(light, { target: { value: light }, angle: { value: 0 }, penumbra: { value: 0 } }) as Light;
    pointSpots.set(light, spot);
  }
  return spot;
}

class LocalLightsNode extends SpotLightDataNode {
  private _used: readonly Light[] = [];

  fill(lights: readonly Light[]): void {
    this._used = lights;
    (this as unknown as SpotData).setLights(lights.map(asSpot));
  }

  override update(frame: NodeFrame): boolean | undefined {
    const updated = (SpotLightDataNode.prototype as unknown as SpotData).update.call(this, frame);
    const cones = (this as unknown as SpotData)._cones;
    // Both cosines under -1: every direction is inside the cone.
    this._used.forEach((light, index) => { if (isPoint(light)) cones[index]!.set(-3, -2, 0, 0); });
    return updated;
  }
}

export class BatchedLightsNode extends LightsNode {
  // Underscored: three takes a node's other fields for child nodes.
  private _single: Light[] = [];
  private _local = new LocalLightsNode(BATCHED_LIGHTS);

  override setLights(lights: Light[]): this {
    const batched = lights.filter(canBatch);
    this._single = lights.filter((light) => !canBatch(light));
    let capacity = this._local.maxCount;
    while (capacity < batched.length) capacity *= 2;
    if (capacity !== this._local.maxCount) this._local = new LocalLightsNode(capacity);
    this._local.fill(batched);
    return super.setLights(lights);
  }

  override getBuiltinLights(): Light[] {
    return this._single;
  }

  override setupLightsNode(builder: NodeBuilder): LightingNode[] {
    return [...super.setupLightsNode(builder), this._local as unknown as LightingNode];
  }

  /** The node's own id: another scene's arrays are other uniforms, though its lights may hash the same. */
  override customCacheKey(): number {
    return NodeUtils.hashArray([super.customCacheKey(), this.id, this.hasLights ? 1 : 0, this._local.maxCount]);
  }
}

export class BatchedLighting extends Lighting {
  override createNode(lights: Light[] = []): LightsNode {
    return new BatchedLightsNode().setLights(lights);
  }
}

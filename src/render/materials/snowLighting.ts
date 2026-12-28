// How snow takes a light: three's physical model, where the snow lies, plus what a pile of ice does. It throws light
// onward, so it brightens toward the sun, light soaks a little past the terminator, losing its red first, and crystals
// whose face mirrors the light into the lens flash (snowSparkle.ts).
// The light colour is already shadowed: a cast shadow stays dark. After github.com/dxu/wobble-fx (snow, MIT).
import { BRDF_Lambert, diffuseColor, float, normalView, positionViewDirection, smoothstep, vec3 } from "three/tsl";
import type { LightingModel, Node, NodeBuilder, NodeMaterial } from "three/webgpu";

/** Brightness toward the light (a fourth power lobe) and straight away from it. */
const ONWARD = 1.1;
const AWAY = 0.1;
/** How far past the terminator light soaks (the normal's dot with the light), and its share and tint. */
const SOAK = 0.25;
const SOAK_SHARE = 0.5;
const SOAK_TINT = [0.62, 0.8, 1.12] as const;

/** How squarely a crystal's face has to mirror the light (cosine), and how bright a full flash is. */
const MIRRORS = 0.985;
const FLASH = 16;

/** Snow's share of a surface as its light needs it. */
export interface SnowLight {
  /** The snow's share × `snowGlow`. */
  readonly glow: Node<"float">;
  /** The crystals here: vec4(a face's normal in the view, its brightness). */
  readonly glints: readonly Node<"vec4">[];
}

type DirectInput = { lightDirection: Node<"vec3">; lightColor: Node<"vec3">; reflectedLight: { directDiffuse: Node<"vec3">; directSpecular: Node<"vec3"> } };
type DirectModel = LightingModel & { direct(input: unknown, builder: NodeBuilder): void };

/** Adds snow's own response to `model`. Called while the material sets its lighting up: the crystals are read once, before the lights. */
export function lightSnow<T extends LightingModel>(model: T, snow: SnowLight): T {
  const amount = snow.glow;
  const glints = snow.glints.map((glint) => glint.toVar());
  const lit = model as unknown as DirectModel;
  const direct = lit.direct;
  lit.direct = function (this: DirectModel, raw: unknown, builder: NodeBuilder): void {
    const input = raw as DirectInput;
    const light = input.lightDirection;
    const color = input.lightColor;
    const facing = normalView.dot(light);
    const soaked = facing.add(SOAK).div(1 + SOAK).saturate().sub(facing.saturate()).max(0).mul(SOAK_SHARE);
    const matte = BRDF_Lambert({ diffuseColor: diffuseColor.rgb }) as unknown as Node<"vec3">;
    input.reflectedLight.directDiffuse.addAssign(matte.mul(color).mul(vec3(...SOAK_TINT)).mul(soaked.mul(amount)));
    const half = positionViewDirection.add(light).normalize();
    let flash: Node<"float"> = float(0);
    for (const glint of glints) flash = flash.add(smoothstep(MIRRORS, 1, glint.xyz.dot(half)).mul(glint.w));
    input.reflectedLight.directSpecular.addAssign(color.mul(flash.mul(FLASH)));
    const toward = positionViewDirection.dot(light.negate()).saturate();
    input.lightColor = color.mul(float(1).add(toward.pow(4).mul(ONWARD).sub(AWAY).mul(amount))) as Node<"vec3">;
    direct.call(this, input, builder);
  };
  return model;
}

/** `lightSnow` on a material's own lighting model. */
export function lightSnowMaterial(material: NodeMaterial, snow: SnowLight): void {
  const target = material as unknown as { setupLightingModel(): LightingModel };
  const setup = target.setupLightingModel;
  target.setupLightingModel = function () { return lightSnow(setup.call(this), snow); };
}

// The white of a river: a pattern of bubbles (tools/bake-river-foam.ts) that the current carries, drawn out and torn by
// it, and dissolved by how much foam the water holds there (engine/water/riverCurrent.ts).
import { LinearMipmapLinearFilter, RepeatWrapping, TextureLoader, type Texture } from "three/webgpu";
import * as TSL from "three/tsl";
import patternUrl from "./river-foam.png?url";

// Mixed TSL expressions do not retain the exact scalar/vector overloads.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type ShaderNode = any;
const { abs, clamp, dFdx, dFdy, float, floor, Fn, fract, If, length, max, min, mix, pow, smoothstep, sqrt, texture, vec2, vec3 } = TSL;
const ANISOTROPY = 8;

export function loadRiverFoamPattern(): Texture {
  const pattern = new TextureLoader().load(patternUrl);
  pattern.name = "River foam";
  pattern.wrapS = pattern.wrapT = RepeatWrapping;
  pattern.minFilter = LinearMipmapLinearFilter;
  pattern.anisotropy = ANISOTROPY;
  // Rows run along Z, as the relief baked into it does.
  pattern.flipY = false;
  return pattern;
}

/** `white` covers the water (0–1), `cloud` is the bubbles under the surface, `shade` how much light its bubbles hold, `slope`
 * its relief in world X/Z. */
const Foam = TSL.struct({ white: "float", cloud: "float", shade: "float", slope: "vec2" });

/** `velocity` in metres a second and `amount` (0–1) at world X/Z `at`; `stagger` (0–1) keeps neighbours out of step. */
export const riverFoam = (pattern: Texture, at: ShaderNode, velocity: ShaderNode, amount: ShaderNode, stagger: ShaderNode, time: ShaderNode): ShaderNode => (Fn as ShaderNode)(() => {
  const across = dFdx(at).toVar(), down = dFdy(at).toVar(), dx = length(across), dy = length(down);
  const pixel = max(min(dx, dy), max(dx, dy).div(ANISOTROPY)).toVar();
  const speed = velocity.toVar(), held = amount.toVar();
  const white = float(0).toVar(), shade = float(0.62).toVar(), slope = vec2(0).toVar();
  // Two copies of the pattern ride the current for a while, one fading out as the other comes in: the current stretches
  // them no further than that. Every ride starts somewhere else on the pattern.
  const ride = (size: number, seconds: number, start: number): ShaderNode => {
    const clock = time.div(seconds).add(stagger.mul(1.7)).add(start).toVar();
    const half = (shift: number) => {
      const turn = clock.add(shift), count = floor(turn), age = turn.sub(count);
      const uv = at.sub(speed.mul(age.sub(0.5).mul(seconds))).div(size).add(fract(vec2(0.3719, 0.6137).mul(count.add(shift * 7))));
      return { weight: abs(age.mul(2).sub(1)).oneMinus(), texel: texture(pattern, uv).grad(across.div(size), down.div(size)).xyz.sub(0.5) };
    };
    const a = half(0), b = half(0.5), weight = a.weight.toVar();
    // Averaging two patterns greys them: put the spread of one back.
    const back = sqrt(weight.mul(weight).add(weight.oneMinus().mul(weight.oneMinus())));
    const both = a.texel.mul(weight).add(b.texel.mul(weight.oneMinus()));
    return vec3(both.x.div(back), both.yz);
  };
  // Most of a river holds no foam: nothing of the pattern is read there.
  If(held.greaterThan(0.002), () => {
    // The finest bubbles show only close up; their relief goes with them.
    const close = smoothstep(0.0012, 0.006, pixel).oneMinus().toVar();
    // Where a pixel holds many bubbles it sees their share.
    const far = smoothstep(0.012, 0.09, pixel).toVar();
    const large = vec3(0).toVar(), small = vec3(0).toVar(), grain = vec3(0).toVar();
    If(far.lessThan(1), () => { large.assign(ride(2.6, 1.1, 0)); small.assign(ride(0.86, 0.8, 0.3)); });
    If(close.greaterThan(0), () => { grain.assign(ride(0.29, 0.5, 0.6)); });
    const order = clamp(large.x.mul(0.58).add(small.x.mul(0.38)).add(grain.x.mul(close).mul(0.24)).div(mix(0.72, 0.76, close)).add(0.5), 0, 1).toVar();
    const open = held.oneMinus(), soft = held.mul(0.1).add(0.08);
    const sharp = smoothstep(open.sub(0.05), open.add(soft), order).mul(smoothstep(0, 0.07, held));
    const cover = mix(sharp, held.mul(0.92), far).toVar();
    const thick = mix(clamp(order.sub(open).mul(1.7), 0, 1), held.mul(0.6), far).mul(mix(0.5, 1, held)).toVar();
    white.assign(cover.mul(mix(0.55, 1.34, smoothstep(0.02, 0.5, thick))));
    shade.assign(mix(smoothstep(0.05, 0.95, order).mul(mix(0.6, 1, thick)), 0.62, far));
    slope.assign(large.yz.add(small.yz).add(grain.yz.mul(close).mul(0.8)).mul(cover).mul(far.oneMinus()).mul(2.6));
  });
  return Foam(white, smoothstep(0.1, 0.9, held), shade, slope);
})().toVar();

/** Foam adds up like layers of it: thick foam is not made whiter by more. */
export const foamAmount = (fresh: ShaderNode, thin: ShaderNode): ShaderNode => pow(clamp(fresh.add(thin), 0, 1).oneMinus(), float(1.25)).oneMinus().mul(0.88);

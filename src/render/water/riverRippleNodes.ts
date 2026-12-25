// The ripples of a river and a lake in the shader: engine/water/riverRipples.ts laid over the water along its current or wind.
import { DataTexture, DataUtils, HalfFloatType, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping, RGBAFormat, Vector2, type Texture } from "three/webgpu";
import * as TSL from "three/tsl";
import { riverRippleFilter, riverRippleLevels, riverRippleOffset, type RiverRippleLayer } from "../../engine/water/riverRipples.ts";

// Mixed TSL expressions do not retain the exact scalar/vector overloads.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type ShaderNode = any;
const { clamp, dFdx, dFdy, float, length, max, min, texture, uniform, vec2 } = TSL;
const ANISOTROPY = 8;

/** One tile serves every river and lake; its smaller levels are made here, so WebGL2 and WebGPU read the same water. */
export function createRiverRippleTile(): DataTexture {
  const levels = riverRippleLevels().map(({ size, data }) => ({ width: size, height: size, data: Uint16Array.from(data, DataUtils.toHalfFloat) }));
  const tile = new DataTexture(levels[0]!.data, levels[0]!.width, levels[0]!.height, RGBAFormat, HalfFloatType);
  tile.name = "Water ripples";
  tile.mipmaps = levels;
  tile.wrapS = tile.wrapT = RepeatWrapping;
  tile.minFilter = LinearMipmapLinearFilter;
  tile.magFilter = LinearFilter;
  tile.generateMipmaps = false;
  tile.anisotropy = ANISOTROPY;
  tile.needsUpdate = true;
  return tile;
}

/** `scale` packs the pattern closer together, `at` is metres (along, across) the current or the wind. */
export function createRiverRipples(tile: Texture, flowSpeed: number, scale: number, at: ShaderNode) {
  const moving: { layer: RiverRippleLayer; offset: Vector2 }[] = [];
  // The texture unit averages what a pixel covers, up to its anisotropy in the long direction.
  const footprint = () => { const a = length(dFdx(at)), b = length(dFdy(at)); return max(min(a, b), max(a, b).div(ANISOTROPY)).max(1e-5); };
  return {
    footprint,
    /** x, y the slope along and across the flow (RMS the layer's own); z the slope variance the pixel's average lost. */
    sample(authored: RiverRippleLayer, p: ShaderNode, pixel: ShaderNode) {
      const layer = { ...authored, size: authored.size / scale }, offset = new Vector2();
      moving.push({ layer, offset });
      const c = Math.cos(layer.turn), s = Math.sin(layer.turn);
      const turned = vec2(p.x.mul(c).sub(p.y.mul(s)), p.x.mul(s).add(p.y.mul(c)));
      const texel = texture(tile, turned.div(layer.size).sub(uniform(offset)));
      const slope = (layer.field === "a" ? texel.xy : texel.zw).mul(layer.slope).toVar();
      const { power, gain, offset: least } = riverRippleFilter(layer);
      const kept = clamp(float(layer.size / 2.5).div(pixel).pow(power).mul(gain).sub(least), 0, 1);
      return { slope: vec2(slope.x.mul(c).add(slope.y.mul(s)), slope.y.mul(c).sub(slope.x.mul(s))), lost: kept.oneMinus().mul(layer.slope ** 2) };
    },
    update(seconds: number) { for (const { layer, offset } of moving) offset.fromArray(riverRippleOffset(layer, flowSpeed, seconds)); },
  };
}

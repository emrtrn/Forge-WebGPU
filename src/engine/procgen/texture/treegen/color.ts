import { srgbTriple } from "../../recipeOutput.ts";

// TreeGen reads a hex tint via three r187's Color and converts it back to sRGB.
export function treeGenTint(hex: string): number[] {
  return srgbTriple(hex).map(channel => {
    const linear = channel < 0.04045 ? channel * 0.0773993808 : Math.pow(channel * 0.9478672986 + 0.0521327014, 2.4);
    return linear < 0.0031308 ? linear * 12.92 : 1.055 * Math.pow(linear, 0.41666) - 0.055;
  });
}

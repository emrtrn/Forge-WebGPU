// A `forge.surfaceTextureRecipe` document baked: the generator's outputs, the
// impostor bake reading them and the editor's preview call the same thing.

import { isJsonObject, type JsonObject } from "../../../core/index.ts";
import { srgbTriple } from "../recipeOutput.ts";
import { bakeSurfaceTexture } from "./surfaceTexture.ts";
import { bakeTreeGenBark, type TreeGenBarkFields } from "./treegenBarkRecipe.ts";
import { bakeTreeGenStone, type TreeGenStoneFields } from "./treegenStoneRecipe.ts";

// Match the surface asset defaults when the preview reads a sparse document.
const treeGenDefaults: TreeGenBarkFields = {
  barkType: "furrowed", bark: "#796955", weathering: 0.62, scars: 0.38,
  lichen: 0.35, ridges: 1, roughness: 0.82, barkDevelopment: 1,
};
const treeGenStoneDefaults: TreeGenStoneFields = {
  pattern: "granite", variant: "natural", matrix: "#918b83", mineral: "#e9d2c1",
  roundness: 0.52, fractures: 0.67, layers: 0.04, pores: 0, lichen: 0.31, roughness: 0.78, grain: 1, relief: 1,
};

export function bakeSurfaceRecipe(data: JsonObject): ReturnType<typeof bakeSurfaceTexture> {
  if (data.profile === "treeGenBark") {
    const fields = isJsonObject(data.treeGenBark) ? data.treeGenBark : {};
    return bakeTreeGenBark(Number(data.size ?? 512), Number(data.seed ?? 1), { ...treeGenDefaults, ...fields });
  }
  if (data.profile === "treeGenStone") {
    const fields = isJsonObject(data.treeGenStone) ? data.treeGenStone : {};
    return bakeTreeGenStone(Number(data.size ?? 512), Number(data.seed ?? 1), { ...treeGenStoneDefaults, ...fields });
  }
  return bakeSurfaceTexture({
    seed: data.seed,
    size: Number(data.size),
    profile: data.profile,
    oakBark: data.oakBark,
    layers: data.layers,
    colorRamp: ((data.colorRamp as JsonObject[] | undefined) ?? []).map((stop) => ({ at: stop.at, color: srgbTriple(String(stop.color)) })),
    normalStrength: data.normalStrength,
    roughness: data.roughness,
    aoStrength: data.aoStrength,
    metalness: data.metalness,
  });
}

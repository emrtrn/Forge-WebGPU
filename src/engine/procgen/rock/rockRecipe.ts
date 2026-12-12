import { meshBounds, type ProcMesh } from "../mesh.ts";
import { generatePebblePatch } from "./pebblePatch.ts";
import { generateRock } from "./rockGenerator.ts";
import { isStrataShape } from "./strataParams.ts";

/** The six-face projection uses the same LOD 0 frame at every distance. */
export function rockAtlasCoordinates(lods: readonly ProcMesh[]): Float32Array[] {
  const { min, max } = meshBounds(lods[0]!);
  const center = min.map((lo, axis) => (lo + max[axis]!) * 0.5);
  const extent = min.map((lo, axis) => Math.max(1e-5, (max[axis]! - lo) * 0.5));
  return lods.map(mesh => mesh.positions.map((value, index) => (value - center[index % 3]!) / extent[index % 3]!));
}

export function generateRockRecipe(recipe: Readonly<Record<string, unknown>>, seed: number) {
  const noise = recipe.noise as Record<string, unknown> | undefined;
  const patch = recipe.patch as Record<string, unknown> | undefined;
  const chunks = recipe.shape === "chunks";
  const structural = isStrataShape(recipe.shape);
  const noiseParams = { noiseAmplitude: noise?.amplitude, noiseScale: noise?.scale, noiseOctaves: noise?.octaves };
  if (!chunks && !structural && typeof patch?.count === "number" && patch.count >= 1) return generatePebblePatch({
    seed, count: patch.count, radius: patch.radius, sizeMin: patch.sizeMin, sizeMax: patch.sizeMax,
    flatness: patch.flatness, embed: patch.embed, ...noiseParams, lods: recipe.lods,
  });
  return generateRock({
    ...(chunks ? recipe.chunks as Record<string, unknown> | undefined : undefined),
    seed, size: recipe.size, shape: recipe.shape, cuts: recipe.cuts, variance: recipe.variance, strata: recipe.strata,
    ...noiseParams, flattenBottom: recipe.flattenBottom, embedDepth: recipe.embedDepth, embedShare: recipe.embedShare,
    lods: chunks && Array.isArray(recipe.lods) ? recipe.lods.length : recipe.lods,
  });
}

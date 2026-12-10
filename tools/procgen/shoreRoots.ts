// Rebuild the starter lake root models: node tools/procgen/shoreRoots.ts
import { mkdirSync, writeFileSync } from "node:fs";
import { stringifyDocument } from "../../src/core/index.ts";
import { writeGlb } from "../../src/engine/procgen/glb.ts";
import { validateMesh } from "../../src/engine/procgen/mesh.ts";
import { rockFootprint } from "../../src/engine/procgen/rock/rockFootprint.ts";
import { bakeForestSurfaceRoots } from "./forestSurfaceRoots.ts";
import { GENERATED_MODEL_OPTIMIZE, outputId } from "./outputs.ts";
import { PROJECT_LICENSE } from "../import-forge-webgl/provenance.ts";

const directory = new URL("../../content/packs/starter/procgen/shore-roots/", import.meta.url);
mkdirSync(directory, { recursive: true });
const id = (part: string) => outputId("starter/shore-roots", part);
const bark = "ast_4b4adfbe01f0389bf3a0269a3533244c";
const site = { origin: [0, 0, 0] as [number, number, number], seed: 719, scale: 0.94, yaw: 0, heightAt: () => 0 };
const lods = [false, true].map((coarse, index) => {
  const { wood, uvs } = bakeForestSurfaceRoots(site, coarse);
  const issues = validateMesh(wood);
  if (issues.length) throw new Error(issues.join("; "));
  const name = `ShoreRoots_lod${index}`;
  const bytes = writeGlb({
    nodes: [{ name, primitives: [{ mesh: wood, uvs, material: 0 }] }],
    materials: [{ name: "Bark", baseColor: [0.32, 0.24, 0.17, 1], roughness: 0.9 }],
    generator: "Forge Surface Roots",
  });
  const mesh = id(name);
  writeFileSync(new URL(`${name}.glb`, directory), bytes);
  writeFileSync(new URL(`${name}.glb.meta.json`, directory), stringifyDocument({
    schema: "forge.assetMeta/1", id: mesh, type: "forge.model@2", license: PROJECT_LICENSE,
    source: { origin: "generated", author: "Forge", url: "" },
    import: { optimize: GENERATED_MODEL_OPTIMIZE, materials: [bark] },
  }));
  return { mesh, footprint: rockFootprint(wood.positions) };
});
const [fine, coarse] = lods;
writeFileSync(new URL("ShoreRoots.foliagetype.json", directory), stringifyDocument({
  schema: "forge.foliageType/1", id: id("foliage"), mesh: fine!.mesh,
  radius: Math.max(...fine!.footprint), footprint: fine!.footprint, alignToNormal: true, collision: false,
  lods: [{ mesh: coarse!.mesh, screenSize: 0.16 }], cullStart: 32, cullEnd: 52,
}));

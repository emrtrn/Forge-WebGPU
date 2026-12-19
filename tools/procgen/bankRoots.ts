// Rebuild the starter river roots: node tools/procgen/bankRoots.ts
import { mkdirSync, writeFileSync } from "node:fs";
import { stringifyDocument } from "../../src/core/index.ts";
import { writeGlb } from "../../src/engine/procgen/glb.ts";
import { validateMesh } from "../../src/engine/procgen/mesh.ts";
import { generateBankRoots } from "../../src/engine/procgen/root/bankRoots.ts";
import { PROJECT_LICENSE } from "../import-forge-webgl/provenance.ts";
import { GENERATED_MODEL_OPTIMIZE, outputId } from "./outputs.ts";

const directory = new URL("../../content/packs/starter/procgen/bank-roots/", import.meta.url);
mkdirSync(directory, { recursive: true });
const id = (part: string) => outputId("starter/bank-roots", part);
const bark = "ast_4b4adfbe01f0389bf3a0269a3533244c";
const { lods, contacts } = generateBankRoots({ seed: 25 });
let radius = 0;
const [fine, coarse] = lods.map(({ mesh, uvs }, index) => {
  const issues = validateMesh(mesh);
  if (issues.length) throw new Error(issues.join("; "));
  for (let i = 0; i < mesh.positions.length; i += 3) {
    radius = Math.max(radius, Math.hypot(mesh.positions[i]!, mesh.positions[i + 2]!));
  }
  const name = `BankRoots_lod${index}`;
  const bytes = writeGlb({
    nodes: [{ name, primitives: [{ mesh, uvs, material: 0 }] }],
    materials: [{ name: "Bark", baseColor: [0.32, 0.24, 0.17, 1], roughness: 0.9 }],
    generator: "Forge Bank Roots",
  });
  const model = id(name);
  writeFileSync(new URL(`${name}.glb`, directory), bytes);
  writeFileSync(new URL(`${name}.glb.meta.json`, directory), stringifyDocument({
    schema: "forge.assetMeta/1", id: model, type: "forge.model@2", license: PROJECT_LICENSE,
    source: { origin: "generated", author: "Forge", url: "" },
    import: { optimize: GENERATED_MODEL_OPTIMIZE, materials: [bark] },
  }));
  return model;
});
writeFileSync(new URL("BankRoots.foliagetype.json", directory), stringifyDocument({
  schema: "forge.foliageType/1", id: id("foliage"), mesh: fine,
  radius, contacts, alignToNormal: true, randomYaw: false, collision: false,
  lods: [{ mesh: coarse, screenSize: 0.16 }], cullStart: 32, cullEnd: 52,
}));

// Runs only in the CLI's child process. Upstream owns growth, PBR maps and mesh LODs.
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

function primitive(mesh, material) {
  const geometry = mesh.geometry;
  const source = geometry.getAttribute("color").array;
  const colors = new Float32Array(source.length / 3 * 4);
  for (let i = 0, offset = 0; i < source.length; i += 3, offset += 4) {
    colors.set([source[i], source[i + 1], source[i + 2], 1], offset);
  }
  const joint = geometry.getAttribute("joint");
  return {
    material, uvs: geometry.getAttribute("uv").array,
    mesh: {
      positions: geometry.getAttribute("position").array,
      normals: geometry.getAttribute("normal").array,
      colors, indices: Uint32Array.from(geometry.index.array),
    },
    ...(joint ? { attributes: { _TREEGEN_JOINT: { data: joint.array, size: 3 } } } : {}),
  };
}

async function generate({ source, version, recipe, profile, lodFactors }) {
  const pkg = JSON.parse(await readFile(join(source, "package.json"), "utf8"));
  if (pkg.version !== version) throw new Error(`Expected TreeGen ${version}, found ${pkg.version}`);
  const { createTree, createMeshLOD, planTreeLODs } = await import(pathToFileURL(join(source, "src", "index.js")).href);
  const tree = createTree(recipe);
  try {
    const surfaces = ["bark", "leaf"].map((name, index) => {
      const { name: part, material } = tree.children[index];
      if (part !== name) throw new Error(`Expected TreeGen's ${name} material slot, found ${part}`);
      const maps = Object.fromEntries(Object.entries(tree.maps[name]).map(([slot, texture]) => {
        if (texture.flipY) throw new Error(`Unexpected flipped TreeGen texture ${name}/${slot}`);
        return [slot, texture.image];
      }));
      return {
        name, maps, baseColor: `#${material.color.getHexString()}`, alphaTest: material.alphaTest,
        roughness: material.roughness, metalness: material.metalness, aoIntensity: material.aoMapIntensity,
      };
    });
    const factors = lodFactors ?? planTreeLODs(tree, { profile, count: 3, system: "none" }).levels.map(level => level.factor);
    const lods = factors.map(factor => {
      const level = factor === 1 ? tree : createMeshLOD(tree, factor);
      try {
        return { factor, primitives: level.children.map(primitive) };
      } finally {
        if (level !== tree) level.dispose();
      }
    });
    return { lods, surfaces, height: tree.bounds.max.y };
  } finally {
    tree.dispose();
  }
}

process.once("message", async request => {
  let reply;
  try {
    reply = { result: await generate(request) };
  } catch (error) {
    reply = { error: error instanceof Error ? error.message : String(error) };
  }
  process.send(reply, () => process.disconnect());
});

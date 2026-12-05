import { mkdtemp, rm, rmdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ASSET_META_SCHEMA, fileLabel, isJsonObject, normalizeJsonAsset, stringifyDocument } from "../../src/core/index.ts";
import { fractureDefFromAsset } from "../../src/engine/physics/damageAssets.ts";
import { encodeFractureBake } from "../../src/engine/physics/fracture/fractureBinary.ts";
import { bakeFractureSource, fractureBakeKey, fractureSourceMesh, validateFractureSourceForBake } from "../../src/engine/physics/fracture/fractureModel.ts";
import { generatedOutputId } from "../../src/engine/procgen/recipeOutput.ts";
import { readGlb } from "../../src/engine/procgen/glb.ts";
import { FractureAsset, FractureBakeAsset } from "../../src/features/damage/schema.ts";
import { fileRevision } from "../assets/revision.ts";
import type { Authoring, SaveAnswer } from "../server/authoring.ts";
import { readGlbDamageMeshes } from "./glbDamageMeshes.ts";

async function bakeMeshes(source: Uint8Array) {
  const { json } = readGlb(source);
  const compression = ["EXT_meshopt_compression", "KHR_meshopt_compression"];
  if (!compression.some(name => json.extensionsUsed?.includes(name))) return readGlbDamageMeshes(source);
  const [{ NodeIO }, { ALL_EXTENSIONS }, { MeshoptDecoder }] = await Promise.all([
    import("@gltf-transform/core"), import("@gltf-transform/extensions"), import("meshoptimizer"),
  ]);
  await MeshoptDecoder.ready;
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ "meshopt.decoder": MeshoptDecoder });
  const document = await io.readBinary(source);
  for (const extension of document.getRoot().listExtensionsUsed()) {
    if (compression.includes(extension.extensionName)) extension.dispose();
  }
  return readGlbDamageMeshes(await io.writeBinary(document));
}

export async function saveFractureBake(
  authoring: Authoring, path: string, base: string, draft: unknown,
): Promise<SaveAnswer> {
  const reject = (status: number, message: string): SaveAnswer => ({
    status, body: { status: "rejected", reason: "fracture-bake", message },
  });
  const normalized = normalizeJsonAsset(FractureAsset, draft, { strict: true });
  if (!normalized.ok || !normalized.value || !isJsonObject(draft) || typeof draft.id !== "string") {
    return reject(422, normalized.issues.map(issue => issue.message).join(" ") || "Invalid fracture asset.");
  }
  const values = normalized.value;
  const { index } = await authoring.current();
  const fracture = index.entries.get(draft.id);
  if (!fracture || fracture.type !== FractureAsset.name || fileLabel(fracture.root, fracture.path) !== path) {
    return reject(404, "The fracture asset no longer exists at that path.");
  }
  if (!authoring.writableLabel(fracture.root)) return reject(403, "The fracture asset is read-only.");
  const model = values.model && index.entries.get(values.model);
  if (!model || model.type !== "forge.model" || !model.path.toLowerCase().endsWith(".glb")) {
    return reject(422, "Select a GLB model to bake.");
  }
  const modelMeta = index.metas.get(model.id);
  if (!modelMeta) return reject(422, "The source model has no valid metadata.");
  const uvw = modelMeta.import.uvw;
  if (isJsonObject(uvw) && typeof uvw.mapType === "string" && uvw.mapType !== "none") {
    return reject(422, "Fracture bake needs UVs stored in the GLB. Save the projection in the model before baking.");
  }
  const source = await authoring.read(fileLabel(model.root, model.path));
  if (!source) return reject(404, "The source model is missing.");
  const mesh = fractureSourceMesh(await bakeMeshes(source));
  validateFractureSourceForBake(mesh);
  const def = fractureDefFromAsset(values);
  const bytes = encodeFractureBake(fractureBakeKey(mesh, def), bakeFractureSource(mesh, def));
  const id = generatedOutputId(fracture.id, "fracture-bake");
  const existing = index.entries.get(id);
  if (existing && (existing.type !== FractureBakeAsset.name || existing.root !== fracture.root)) {
    return reject(409, "The bake GUID is already used by another content root or asset type.");
  }
  const target = existing ? fileLabel(existing.root, existing.path) : path.replace(/\.fracture\.json$/i, ".fracture.bin");
  const meta = existing?.meta ? fileLabel(existing.root, existing.meta) : `${target}.meta.json`;
  if (target === path) return reject(400, "Expected a .fracture.json path.");
  const [priorBytes, priorMeta] = await Promise.all([authoring.read(target), authoring.read(meta)]);
  if (!existing && (priorBytes !== null || priorMeta !== null)) {
    return reject(409, "Another file occupies the fracture bake's output path.");
  }
  const directory = await mkdtemp(join(tmpdir(), "forge-fracture-"));
  const staged = join(directory, "fracture.bin");
  try {
    await writeFile(staged, bytes);
    return await authoring.save({ writes: [
      { path, base, text: stringifyDocument({ ...draft, bake: id }) },
      { path: target, base: priorBytes && fileRevision(priorBytes), staged },
      { path: meta, base: priorMeta && fileRevision(priorMeta), text: stringifyDocument({
        schema: ASSET_META_SCHEMA, id, type: `${FractureBakeAsset.name}@${FractureBakeAsset.version}`,
        license: modelMeta.license, source: { ...modelMeta.source, origin: "generated" },
      }) },
    ] });
  } finally {
    await rm(staged, { force: true });
    await rmdir(directory);
  }
}

import { expect, test } from "vitest";
import { DataTexture, Mesh, PerspectiveCamera, Scene, Vector3, WebGPURenderer, type MeshStandardNodeMaterial } from "three/webgpu";
import { float, mat3, uint, uniform, vec3 } from "three/tsl";
import { applyImpostor, impostorPart } from "./impostorMaterial.ts";

/** WebGPU's vertex outputs, less what the batch (instance, fade, placement colour) and a lit, fogged scene take (positions, normal, view direction). */
const OWN_VARYINGS = 16 - 3 - 6;

test("an impostor under snow leaves the batch and the scene room for their vertex outputs", () => {
  const part = impostorPart({ albedo: new DataTexture(), normal: new DataTexture(), views: 8, center: new Vector3(0, 4, 0), radius: 5 }, "tree");
  const material = part.material as MeshStandardNodeMaterial;
  const { worldOffset } = applyImpostor(material, {
    origin: uniform(new Vector3()), scale: float(1), seed: uint(7), template: vec3(0, 0, 0), basis: mat3(1, 0, 0, 0, 1, 0, 0, 0, 1),
  }, "main", {
    foliage: uniform(1), tint: uniform(new Vector3(1, 1, 1)), snowWood: uniform(1), snowLeaf: uniform(1), wet: uniform(0),
    snowColor: uniform(new Vector3(1, 1, 1)), snowClumps: uniform(1), crown: { translucency: uniform(0.4), depth: uniform(0.5) },
  });
  material.positionNode = worldOffset!;

  const renderer = new WebGPURenderer({ canvas: { width: 1, height: 1 } as HTMLCanvasElement });
  renderer.hasFeature = () => false;
  Object.assign(renderer, { _bindings: { getSharedBindGroup: (group: unknown) => group } });
  const backend = renderer.backend as unknown as {
    capabilities: { getUniformBufferLimit(): number };
    createNodeBuilder(mesh: Mesh, renderer: WebGPURenderer): { camera: PerspectiveCamera; scene: Scene; build(): void; vertexShader: string };
  };
  backend.capabilities.getUniformBufferLimit = () => 65536;
  const builder = backend.createNodeBuilder(new Mesh(part.geometry, material), renderer);
  builder.camera = new PerspectiveCamera();
  builder.scene = new Scene();
  builder.build();

  const outputs = /struct VaryingsStruct \{([\s\S]*?)\}/.exec(builder.vertexShader)![1]!;
  const own = [...outputs.matchAll(/(vForgeImpostor\w*|nodeVarying\d+) :/g)].map((match) => match[1]);
  expect(own).toContain("vForgeImpostorWeights");
  expect(own.length).toBeLessThanOrEqual(OWN_VARYINGS);
});

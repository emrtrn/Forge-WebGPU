// Motion vectors of the engine's displaced drawings (render/materials/
// displacement.ts, render/gpu/instanceShading.ts): a still vertex writes no
// motion wherever its positionNode puts it, and a moved object still writes its
// own. `raw` is a bare positionNode, the probe's proof that it sees the error.

import {
  DataUtils, HalfFloatType, InstancedBufferAttribute, InstancedMesh, Matrix4, Mesh, MeshBasicNodeMaterial,
  OrthographicCamera, PlaneGeometry, RenderPipeline, RGFormat, Scene, WebGPURenderer, type Node,
} from "three/webgpu";
import { float, mrt, output, pass, positionLocal, uniform, vec3, velocity } from "three/tsl";
import { applyCpuInstanceShading, applyGpuInstanceShading, type InstanceShading } from "../../../src/render/gpu/instanceShading.ts";
import { offsetPosition, placedPosition } from "../../../src/render/materials/displacement.ts";

const SIZE = 64;
/** The object's step between the last two frames of the moving run, in world units (NDC: the camera spans -1..1). */
const STEP = 0.125;

async function probeDisplacedVelocity() {
  const renderer = new WebGPURenderer({ antialias: false });
  renderer.setSize(SIZE, SIZE);
  await renderer.init();
  document.body.append(renderer.domElement);

  const scene = new Scene();
  const camera = new OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
  camera.position.z = 3;
  const scenePass = pass(scene, camera, { samples: 0 });
  scenePass.setMRT(mrt({ output, velocity }));
  const motion = scenePass.getTexture("velocity");
  motion.type = HalfFloatType;
  motion.format = RGFormat;
  const pipeline = new RenderPipeline(renderer, scenePass.getTextureNode("output"));
  const geometry = new PlaneGeometry(1.5, 1.5);
  const shift = vec3(0.25, 0, 0) as unknown as Node<"vec3">;
  const sway: InstanceShading = () => ({ worldOffset: shift });
  const identity = new Matrix4();

  const meshOf = (build: (material: MeshBasicNodeMaterial) => void): Mesh => {
    const material = new MeshBasicNodeMaterial({ color: 0xffffff });
    build(material);
    return new Mesh(geometry, material);
  };
  const cases: Record<string, () => Mesh> = {
    raw: () => meshOf((material) => { material.positionNode = positionLocal.add(shift); }),
    placed: () => meshOf((material) => { material.positionNode = placedPosition(positionLocal.add(shift) as unknown as Node<"vec3">); }),
    offset: () => meshOf((material) => { material.positionNode = offsetPosition(positionLocal, shift); }),
    gpuInstance: () => meshOf((material) => applyGpuInstanceShading(sway, material, "main", {
      instance: uniform(identity.clone()), world: uniform(identity.clone()), scale: float(1), extraY: float(0), partLocal: identity,
    })),
    cpuInstance: () => {
      const material = new MeshBasicNodeMaterial({ color: 0xffffff });
      const column = (x: number, y: number, z: number) => new InstancedBufferAttribute(new Float32Array([x, y, z]), 3);
      applyCpuInstanceShading(sway, material, "main", {
        placement: new InstancedBufferAttribute(new Float32Array([0, 0, 0, 1]), 4),
        seed: new InstancedBufferAttribute(new Float32Array([0]), 1),
        basis: [column(1, 0, 0), column(0, 1, 0), column(0, 0, 1)],
      }, identity);
      const mesh = new InstancedMesh(geometry, material, 1);
      mesh.setMatrixAt(0, identity);
      return mesh;
    },
  };

  async function frame(): Promise<[number, number]> {
    await new Promise(requestAnimationFrame);
    pipeline.render();
    const data = await renderer.readRenderTargetPixelsAsync(scenePass.renderTarget, SIZE / 2, SIZE / 2, 1, 1, 1) as Uint16Array;
    return [DataUtils.fromHalfFloat(data[0]!), DataUtils.fromHalfFloat(data[1]!)];
  }

  const results: Record<string, { still: [number, number]; moved: [number, number] }> = {};
  try {
    for (const [name, create] of Object.entries(cases)) {
      const mesh = create();
      scene.add(mesh);
      await frame();
      await frame();
      const still = await frame();
      mesh.position.x += STEP;
      const moved = await frame();
      results[name] = { still, moved };
      scene.remove(mesh);
      (mesh.material as MeshBasicNodeMaterial).dispose();
    }
    return { webgpu: "isWebGPUBackend" in renderer.backend, step: STEP, results };
  } finally {
    geometry.dispose();
    pipeline.dispose();
    scenePass.dispose();
    renderer.dispose();
    renderer.domElement.remove();
  }
}

Object.assign(window, { probeDisplacedVelocity });
export type DisplacedVelocityProbe = typeof probeDisplacedVelocity;

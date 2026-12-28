import { expect, test } from "vitest";
import {
  Color, Matrix3, Matrix4, Mesh, MeshBasicNodeMaterial, PerspectiveCamera, PlaneGeometry, Scene,
  Vector2, Vector3, Vector4, WebGPURenderer,
} from "three/webgpu";
import { uniform, uniformGroup, vec3 } from "three/tsl";
import { prepareUniformSlices } from "./uniformSlices.ts";

interface Binding {
  name: string;
  isNodeUniformsGroup?: boolean;
  readonly byteLength: number;
  readonly buffer: Float32Array;
  readonly updateRanges: unknown[];
  update(): boolean;
  clone(): Binding;
  clearUpdateRanges(): void;
}

test("a sliced r187 group matches ordinary updates byte for byte, including integer lanes and padded matrices", () => {
  const renderer = new WebGPURenderer({ canvas: { width: 1, height: 1 } as HTMLCanvasElement });
  renderer.hasFeature = () => false;
  renderer.hasCompatibility = () => true;
  Object.assign(renderer, { _bindings: { getSharedBindGroup: (group: unknown) => group } });
  const backend = renderer.backend as unknown as {
    capabilities: { getUniformBufferLimit(): number };
    utils: { getTextureSampleData(): object };
    createNodeBuilder(mesh: Mesh, renderer: WebGPURenderer): {
      camera: PerspectiveCamera; scene: Scene; build(): void; getBindings(): { bindings: Binding[] }[];
    };
    createUniformBuffer(binding: Binding): void;
  };
  backend.capabilities.getUniformBufferLimit = () => 65536;
  backend.utils.getTextureSampleData = () => ({ samples: 1, primarySamples: 1, isMSAA: false });
  backend.createUniformBuffer = () => {};
  prepareUniformSlices(renderer);
  const m = new MeshBasicNodeMaterial();
  const i = uniform(7, "uint"), c = uniform(new Color()), v = uniform(new Vector2());
  const mat3 = uniform(new Matrix3()), mat4 = uniform(new Matrix4());
  const v3 = uniform(new Vector3(1, 2, 3)), v4 = uniform(new Vector4(2, 3, 4, 5));
  const inputs = uniformGroup("inputs");
  for (const input of [i, c, v, mat3, mat4, v3, v4]) input.setGroup(inputs);
  m.colorNode = mat3.mul(vec3(v, i.toFloat())).add(c).add(v3).add(mat4.mul(v4).xyz);
  const builder = backend.createNodeBuilder(new Mesh(new PlaneGeometry(), m), renderer);
  builder.camera = new PerspectiveCamera();
  builder.scene = new Scene();
  builder.build();
  const groups = builder.getBindings().flatMap(g => g.bindings).filter(b => b.isNodeUniformsGroup && b.name === "inputs");
  expect(groups.length).toBeGreaterThan(0);
  const pairs = groups.map(group => {
    const ref = group.clone(), fast = group.clone();
    backend.createUniformBuffer(fast);
    expect(fast.update).not.toBe(ref.update);
    return { ref, fast };
  });
  const compare = () => pairs.map(({ ref, fast }) => {
    const changed = ref.update();
    expect(fast.update()).toBe(changed);
    expect(new Uint8Array(fast.buffer.buffer)).toEqual(new Uint8Array(ref.buffer.buffer));
    expect(fast.updateRanges).toHaveLength(0);
    ref.clearUpdateRanges();
    return changed;
  });
  expect(compare()).toContain(true);
  expect(compare()).not.toContain(true);
  i.value = 0xffff0011;
  c.value.setHex(0x56789a);
  v.value.set(5, -3);
  mat3.value.elements[7] = 9;
  mat4.value.makeTranslation(1, 2, 3);
  expect(compare()).toContain(true);
  expect(compare()).not.toContain(true);
});

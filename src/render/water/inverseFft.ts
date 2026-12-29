import { StorageBufferAttribute, type ComputeNode, type Node, type WebGPURenderer } from "three/webgpu";
import { Fn, Loop, cos, float, instanceIndex, localId, sin, storage, uint, vec4, workgroupArray, workgroupBarrier, workgroupId } from "three/tsl";

export type InverseFftPath = "staged" | "workgroup";

/** Two complex fields per element, laid out as (real, imaginary, real, imaginary). */
export function createInverseFft(size: number, input: StorageBufferAttribute, path: InverseFftPath) {
  const stages = Math.log2(size);
  if (!Number.isInteger(stages) || size < 2 || size > 256 || input.itemSize !== 4 || input.count !== size * size) {
    throw new RangeError("Ocean inverse FFT requires a square power-of-two vec4 grid, 2–256 samples per axis.");
  }
  const count = size * size;
  const half = size / 2;
  const reverse = new StorageBufferAttribute(Uint32Array.from({ length: size }, (_, index) => {
    let result = 0;
    for (let bit = 0; bit < stages; bit++) result = (result << 1) | ((index >> bit) & 1);
    return result;
  }), 1);
  const bitReversed = storage(reverse, "uint", size).toReadOnly();
  const scratch = new StorageBufferAttribute(count, 4);
  const output = new StorageBufferAttribute(count, 4);
  const intermediate = path === "staged" ? new StorageBufferAttribute(count, 4) : null;
  const nodes: ComputeNode[] = [];

  const buildAxis = (from: StorageBufferAttribute, to: StorageBufferAttribute, column: boolean) => {
    const source = storage(from, "vec4", count).toReadOnly();
    const target = storage(to, "vec4", count);
    const indexOf = (sample: Node<"uint">, line: Node<"uint">) =>
      column ? sample.mul(size).add(line) : line.mul(size).add(sample);
    const rotate = (value: Node<"vec4">, phase: Node<"float">) => {
      const c = cos(phase).toVar();
      const s = sin(phase).toVar();
      return vec4(
        value.x.mul(c).sub(value.y.mul(s)), value.x.mul(s).add(value.y.mul(c)),
        value.z.mul(c).sub(value.w.mul(s)), value.z.mul(s).add(value.w.mul(c)),
      );
    };

    if (path === "workgroup") {
      // r187's WorkgroupInfoNode type omits the element accessor installed by TSL.
      const shared = workgroupArray("vec4", size) as unknown as { element(index: Node<"uint">): Node<"vec4"> };
      nodes.push(Fn(() => {
        const lane = localId.x.toVar();
        const other = lane.add(half).toVar();
        const line = workgroupId.x;
        shared.element(lane).assign(source.element(indexOf(bitReversed.element(lane), line)));
        shared.element(other).assign(source.element(indexOf(bitReversed.element(other), line)));
        workgroupBarrier();

        Loop({ start: uint(0), end: uint(stages), type: "uint", condition: "<" }, ({ i }) => {
          const stride = uint(1).shiftLeft(i).toVar();
          const k = lane.bitAnd(stride.sub(1)).toVar();
          const a = lane.sub(k).mul(2).add(k).toVar();
          const b = a.add(stride).toVar();
          const first = vec4(shared.element(a)).toVar();
          const second = rotate(vec4(shared.element(b)), float(k).mul(Math.PI).div(float(stride))).toVar();
          shared.element(a).assign(first.add(second));
          shared.element(b).assign(first.sub(second));
          workgroupBarrier();
        });
        target.element(indexOf(lane, line)).assign(vec4(shared.element(lane)).div(size));
        target.element(indexOf(other, line)).assign(vec4(shared.element(other)).div(size));
      })().computeKernel([half]));
      return;
    }

    // Stockham autosort writes one sample per invocation. Distinct source and
    // destination keep both butterflies of a pair independent across groups.
    let previous = from;
    for (let stage = 0; stage < stages; stage++) {
      const stageInput = storage(previous, "vec4", count).toReadOnly();
      const stageDestination = (stages - stage) % 2 === 0 ? intermediate! : to;
      const stageOutput = storage(stageDestination, "vec4", count);
      const span = 2 ** (stage + 1);
      const stride = span / 2;
      nodes.push(Fn(() => {
        const lane = instanceIndex.mod(size).toVar();
        const line = instanceIndex.div(size).toVar();
        const even = lane.div(span).mul(stride).add(lane.mod(stride)).toVar();
        const first = stageInput.element(indexOf(even, line));
        const second = rotate(stageInput.element(indexOf(even.add(half), line)), float(lane.mod(span)).mul(2 * Math.PI / span));
        const scale = stage === stages - 1 ? 1 / size : 1;
        stageOutput.element(indexOf(lane, line)).assign(first.add(second).mul(scale));
      })().compute(count));
      previous = stageDestination;
    }
  };

  buildAxis(input, scratch, false);
  buildAxis(scratch, output, true);
  return {
    output,
    nodes: nodes as readonly ComputeNode[],
    dispatch(renderer: WebGPURenderer): void {
      if (path === "workgroup") {
        for (const node of nodes) renderer.compute(node, [size, 1, 1]);
      } else {
        renderer.compute(nodes);
      }
    },
    dispose(): void {
      for (const node of nodes) node.dispose();
      reverse.dispose();
      scratch.dispose();
      output.dispose();
      intermediate?.dispose();
    },
  };
}

// r187 fixes a NodeUniformsGroup's layout when it allocates the uniform buffer.
// Keep the dispatch for each slot there too, instead of probing every uniform's
// type on every draw. Three still reads values, packs fields and detects changes.
import type { WebGPURenderer } from "three/webgpu";
import { MAX_SLICE_BYTES } from "../gpu/frameCommands.ts";

interface Field {
  readonly isNumberUniform?: boolean;
  readonly isVector2Uniform?: boolean;
  readonly isVector3Uniform?: boolean;
  readonly isVector4Uniform?: boolean;
  readonly isColorUniform?: boolean;
  readonly isMatrix3Uniform?: boolean;
  readonly isMatrix4Uniform?: boolean;
}

interface Group {
  readonly isNodeUniformsGroup?: boolean;
  readonly byteLength: number;
  readonly uniforms: Field[];
  update(): boolean;
  updateNumber(field: Field): boolean;
  updateVector2(field: Field): boolean;
  updateVector3(field: Field): boolean;
  updateVector4(field: Field): boolean;
  updateColor(field: Field): boolean;
  updateMatrix3(field: Field): boolean;
  updateMatrix4(field: Field): boolean;
  addUniformUpdateRange(field: Field): void;
  clearUpdateRanges(): void;
}

const kind = (field: Field) => field.isNumberUniform ? 1 : field.isVector2Uniform ? 2 :
  field.isVector3Uniform ? 3 : field.isVector4Uniform ? 4 : field.isColorUniform ? 5 :
  field.isMatrix3Uniform ? 6 : field.isMatrix4Uniform ? 7 : 0;

function wholeSlice(): void {
  // Empty ranges tell WebGPUBindingUtils to write the complete buffer once.
  // frameCommands copies the whole dirty slice anyway, including its padding.
}

/** Install only on a WebGPU device using frameCommands' uniform slices. */
export function prepareUniformSlices(renderer: WebGPURenderer): void {
  const backend = renderer.backend as unknown as { createUniformBuffer(group: Group): void };
  const create = backend.createUniformBuffer;
  backend.createUniformBuffer = function (group) {
    create.call(this, group);
    if (!group.isNodeUniformsGroup || group.byteLength > MAX_SLICE_BYTES || group.addUniformUpdateRange === wholeSlice) return;
    const kinds = group.uniforms.map(kind);
    if (kinds.includes(0)) return;
    group.clearUpdateRanges();
    group.addUniformUpdateRange = wholeSlice;
    group.update = function () {
      let changed = false;
      for (let i = 0; i < kinds.length; i++) {
        const field = this.uniforms[i]!;
        switch (kinds[i]) {
          case 1: if (this.updateNumber(field)) changed = true; break;
          case 2: if (this.updateVector2(field)) changed = true; break;
          case 3: if (this.updateVector3(field)) changed = true; break;
          case 4: if (this.updateVector4(field)) changed = true; break;
          case 5: if (this.updateColor(field)) changed = true; break;
          case 6: if (this.updateMatrix3(field)) changed = true; break;
          case 7: if (this.updateMatrix4(field)) changed = true; break;
        }
      }
      return changed;
    };
  };
}

// Large uploads through mapped staging buffers (Yuzey.7, plan v3.60).
//
// Chrome sends the bytes of `queue.writeBuffer` / `writeTexture` inside its command stream to the GPU process.
// A few hundred KB fill that stream, and the page's main thread then waits until the GPU process has caught up
// with the frames before it: 25-90 ms for the 0.2-1.5 MB a planted cell's instances take, and whatever small
// write came next waited too. A buffer mapped at creation is shared memory: filling it waits for nothing, and
// the copy is one short command. The order stays the queue's own: the copy is submitted where the write was.

/** Smaller writes stay in the command stream: a staging buffer costs about 0.15 ms. */
export const STAGED_UPLOAD_BYTES = 16 * 1024;
/** What a buffer-to-texture copy asks of a row. */
const ROW_ALIGNMENT = 256;
/** GPUBufferUsage.COPY_SRC (the global exists only in browsers). */
const COPY_SRC = 0x4;

type Source = ArrayBufferLike | ArrayBufferView;
type Extent = Iterable<number> | { readonly width: number; readonly height?: number; readonly depthOrArrayLayers?: number };

interface StagingBuffer { getMappedRange(): ArrayBuffer; unmap(): void; destroy(): void }
interface TextureTarget { readonly texture: { readonly format: string } }
interface TextureLayout { readonly offset?: number; readonly bytesPerRow?: number; readonly rowsPerImage?: number }
interface CopyEncoder {
  copyBufferToBuffer(from: StagingBuffer, fromOffset: number, to: object, at: number, size: number): void;
  copyBufferToTexture(from: { buffer: StagingBuffer; bytesPerRow: number; rowsPerImage: number }, to: TextureTarget, size: { width: number; height: number; depthOrArrayLayers: number }): void;
  finish(): object;
}

/** The part of a `GPUDevice` used here (the project has no WebGPU type package). */
export interface UploadDevice {
  readonly queue: {
    writeBuffer(to: object, at: number, data: Source, offset?: number, count?: number): void;
    writeTexture(to: TextureTarget, data: Source, layout: TextureLayout, extent: Extent): void;
    submit(commands: readonly object[]): void;
  };
  createBuffer(options: { label: string; size: number; usage: number; mappedAtCreation: true }): StagingBuffer;
  createCommandEncoder(options: { label: string }): CopyEncoder;
}

const bytesOf = (data: Source, offset: number, size: number): Uint8Array =>
  ArrayBuffer.isView(data) ? new Uint8Array(data.buffer, data.byteOffset + offset, size) : new Uint8Array(data, offset, size);

/** Makes `device`'s queue take large writes through staging buffers. Call once, before anything is uploaded. */
export function stageLargeUploads(device: UploadDevice): void {
  const { queue } = device;
  const writeBuffer = queue.writeBuffer.bind(queue);
  const writeTexture = queue.writeTexture.bind(queue);

  /** False when no staging memory is left: the caller writes as before. */
  const staged = (size: number, fill: (target: Uint8Array) => void, copy: (encoder: CopyEncoder, from: StagingBuffer) => void): boolean => {
    let from: StagingBuffer;
    try {
      from = device.createBuffer({ label: "staged upload", size, usage: COPY_SRC, mappedAtCreation: true });
    } catch {
      return false;
    }
    fill(new Uint8Array(from.getMappedRange()));
    from.unmap();
    const encoder = device.createCommandEncoder({ label: "staged upload" });
    copy(encoder, from);
    queue.submit([encoder.finish()]);
    // Submitted work keeps its memory until it is done.
    from.destroy();
    return true;
  };

  queue.writeBuffer = (to, at, data, offset = 0, count) => {
    // A typed array counts its offset and size in elements, everything else in bytes.
    const unit = (data as Partial<Uint8Array>).BYTES_PER_ELEMENT ?? 1;
    const size = count === undefined ? data.byteLength - offset * unit : count * unit;
    if (size >= STAGED_UPLOAD_BYTES && size % 4 === 0 && at % 4 === 0 && offset * unit + size <= data.byteLength
      && staged(size, (target) => target.set(bytesOf(data, offset * unit, size)), (encoder, from) => encoder.copyBufferToBuffer(from, 0, to, at, size))) return;
    writeBuffer(to, at, data, offset, count);
  };

  queue.writeTexture = (to, data, layout, extent) => {
    const [width, height, depth] = Symbol.iterator in extent ? [...extent] as unknown as [number, number?, number?]
      : [extent.width, extent.height, extent.depthOrArrayLayers];
    const { offset = 0, bytesPerRow: row = 0, rowsPerImage: rows = height ?? 1 } = layout;
    const lines = rows * (depth ?? 1);
    // Block-compressed images load with their level, behind the warmup; their rows are blocks.
    if (row * lines >= STAGED_UPLOAD_BYTES && offset + row * lines <= data.byteLength && !/^(bc|etc|eac|astc)/.test(to.texture.format)) {
      const pitch = Math.ceil(row / ROW_ALIGNMENT) * ROW_ALIGNMENT;
      const fill = (target: Uint8Array): void => {
        const source = bytesOf(data, offset, row * lines);
        if (pitch === row) target.set(source);
        else for (let line = 0; line < lines; line += 1) target.set(source.subarray(line * row, (line + 1) * row), line * pitch);
      };
      if (staged(pitch * lines, fill, (encoder, from) => encoder.copyBufferToTexture(
        { buffer: from, bytesPerRow: pitch, rowsPerImage: rows }, to, { width, height: height ?? 1, depthOrArrayLayers: depth ?? 1 }))) return;
    }
    writeTexture(to, data, layout, extent);
  };
}

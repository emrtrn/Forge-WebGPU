// One frame's queue work as one submit, and three's uniforms as slices of shared buffers (Yuzey.7).
//
// Chrome's GPU process runs the page's WebGPU commands on one thread. three submits every pass on its own and
// writes every changed uniform with its own `queue.writeBuffer`: 40 submits and 800 writes a frame in a river
// world kept that thread busy the whole frame, and the page's main thread waited for it. Two things change here,
// both on the device, below three:
//
// - Between `begin()` and `end()` submits are kept and sent as one. What must stay in order stays in order: a
//   small buffer write becomes a copy recorded where the write was, everything else the queue does on its own
//   timeline (a texture write, a map, a fence) first sends what is kept, and a destroyed buffer, texture or query
//   set lives until the kept commands are sent.
// - A small uniform buffer is a slice of a shared one. Its writes change a CPU copy; the changed ranges are
//   copied to the GPU before the next submit, together. That is what `writeBuffer` means: a submit sees the last
//   write before it.
//
// `stageLargeUploads` comes first: its staging copies are submitted, and destroyed, through this.

type Source = ArrayBufferLike | ArrayBufferView;
type Extent = Iterable<number> | { readonly width: number; readonly height?: number; readonly depthOrArrayLayers?: number };

interface Buffer {
  readonly size: number;
  getMappedRange(): ArrayBuffer;
  unmap(): void;
  destroy(): void;
  mapAsync(mode: number, offset?: number, size?: number): Promise<void>;
}
interface CopyEncoder {
  copyBufferToBuffer(from: Buffer, fromOffset: number, to: object, at: number, size: number): void;
  finish(): object;
}
interface BufferDescriptor { readonly label?: string; readonly size: number; readonly usage: number; readonly mappedAtCreation?: boolean }
interface BindGroupDescriptor { readonly entries: Iterable<{ resource: unknown }> }

/** The part of a `GPUDevice` used here (the project has no WebGPU type package). */
export interface CommandDevice {
  readonly limits?: { readonly minUniformBufferOffsetAlignment?: number };
  readonly queue: {
    writeBuffer(to: object, at: number, data: Source, offset?: number, count?: number): void;
    writeTexture(to: object, data: Source, layout: object, extent: Extent): void;
    copyExternalImageToTexture(from: object, to: object, extent: Extent): void;
    onSubmittedWorkDone(): Promise<void>;
    submit(commands: Iterable<object>): void;
  };
  createBuffer(options: BufferDescriptor): Buffer;
  createTexture(options: object): { destroy(): void };
  createQuerySet(options: object): { destroy(): void };
  createBindGroup(options: BindGroupDescriptor): object;
  createCommandEncoder(options: { label: string }): CopyEncoder;
}

export interface FrameCommands {
  /** Keeps the submits that follow until `end`. */
  begin(): void;
  /** Sends what was kept. Always called in the task of its `begin`: the canvas texture ends with it. */
  end(): void;
}

export interface FrameCommandsOptions {
  /** One submit a frame (default on). */
  readonly merge?: boolean;
  /** Uniform buffers as slices of shared ones (default on). */
  readonly slices?: boolean;
}

const MAP_READ = 0x1, MAP_WRITE = 0x2, COPY_SRC = 0x4, COPY_DST = 0x8, UNIFORM = 0x40;
const GPU_MAP_WRITE = 0x2;
/** Larger uniform buffers (instance matrices) keep their own. */
export const MAX_SLICE_BYTES = 4096;
const PAGE_BYTES = 256 * 1024;
const STAGING_BYTES = 256 * 1024;
/** Unchanged bytes between two changed slices cost less than another copy. */
const MERGE_GAP_BYTES = 1024;

interface Page {
  readonly gpu: Buffer;
  readonly bytes: Uint8Array;
  used: number;
  dirty: Slice[];
}

/** What three holds as the `GPUBuffer` of a small uniform buffer. */
class Slice {
  dirty = false;
  private freed = false;
  readonly page: Page;
  readonly offset: number;
  readonly size: number;
  private readonly release: (slice: Slice) => void;

  constructor(page: Page, offset: number, size: number, release: (slice: Slice) => void) {
    this.page = page;
    this.offset = offset;
    this.size = size;
    this.release = release;
  }

  destroy(): void {
    if (this.freed) return;
    this.freed = true;
    this.release(this);
  }
}

const bytesOf = (data: Source, offset: number, size: number): Uint8Array =>
  ArrayBuffer.isView(data) ? new Uint8Array(data.buffer, data.byteOffset + offset, size) : new Uint8Array(data, offset, size);

/** `?gpuCommands=` (development measurement): `direct` leaves the device alone, `merge` / `slices` take one part. */
export function parseFrameCommands(value: string | null): FrameCommandsOptions {
  return { merge: value !== "direct" && value !== "slices", slices: value !== "direct" && value !== "merge" };
}

export function createFrameCommands(device: CommandDevice, { merge = true, slices = true }: FrameCommandsOptions = {}): FrameCommands {
  const { queue } = device;
  const alignment = Math.max(256, device.limits?.minUniformBufferOffsetAlignment ?? 256);
  const submit = queue.submit.bind(queue);
  const writeBuffer = queue.writeBuffer.bind(queue);
  const writeTexture = queue.writeTexture.bind(queue);
  const copyExternalImage = queue.copyExternalImageToTexture.bind(queue);
  const workDone = queue.onSubmittedWorkDone.bind(queue);
  const createBuffer = device.createBuffer.bind(device);
  const createTexture = device.createTexture.bind(device);
  const createQuerySet = device.createQuerySet.bind(device);
  const createBindGroup = device.createBindGroup.bind(device);

  let keeping = false;
  const kept: object[] = [];
  /** Destroyed while commands that may use them are kept. */
  const doomed: (() => void)[] = [];

  // Staging memory: mapped buffers filled front to back, mapped again once their copies are done.
  const ready: { buffer: Buffer; bytes: Uint8Array }[] = [];
  const filled: Buffer[] = [];
  let staging: { buffer: Buffer; bytes: Uint8Array } | null = null;
  let stagingAt = 0;
  let copies: CopyEncoder | null = null;

  const copy = (source: Uint8Array, to: object, at: number): void => {
    if (!staging || stagingAt + source.byteLength > STAGING_BYTES) {
      if (staging) filled.push(staging.buffer);
      staging = ready.pop() ?? null;
      if (!staging) {
        const buffer = createBuffer({ label: "frame staging", size: STAGING_BYTES, usage: MAP_WRITE | COPY_SRC, mappedAtCreation: true });
        staging = { buffer, bytes: new Uint8Array(buffer.getMappedRange()) };
      }
      stagingAt = 0;
    }
    staging.bytes.set(source, stagingAt);
    copies ??= device.createCommandEncoder({ label: "frame writes" });
    copies.copyBufferToBuffer(staging.buffer, stagingAt, to, at, source.byteLength);
    stagingAt += source.byteLength;
  };

  // Uniform pages.
  const pages: Page[] = [];
  const free = new Map<number, Slice[]>();
  const changed = new Set<Page>();
  const release = (slice: Slice): void => {
    const span = Math.ceil(slice.size / alignment) * alignment;
    const list = free.get(span);
    if (list) list.push(slice); else free.set(span, [slice]);
  };
  const allocate = (size: number): Slice => {
    const span = Math.ceil(size / alignment) * alignment;
    // Reused at once: commands sent or kept before read the old bytes, the copy of the new ones comes after them.
    const old = free.get(span)?.pop();
    let page: Page, offset: number;
    if (old) ({ page, offset } = old);
    else {
      page = pages[pages.length - 1]!;
      if (!page || page.used + span > PAGE_BYTES) {
        page = { gpu: createBuffer({ label: "uniform slices", size: PAGE_BYTES, usage: UNIFORM | COPY_DST }), bytes: new Uint8Array(PAGE_BYTES), used: 0, dirty: [] };
        pages.push(page);
      }
      offset = page.used;
      page.used += span;
    }
    const slice = new Slice(page, offset, size, release);
    if (old) {
      // A new buffer reads zero until it is written.
      page.bytes.fill(0, offset, offset + span);
      touch(slice);
    }
    return slice;
  };
  const touch = (slice: Slice): void => {
    if (slice.dirty) return;
    slice.dirty = true;
    slice.page.dirty.push(slice);
    changed.add(slice.page);
  };
  const copyChanged = (): void => {
    for (const page of changed) {
      const { dirty } = page;
      dirty.sort((a, b) => a.offset - b.offset);
      let start = dirty[0]!.offset, end = start;
      for (const slice of dirty) {
        slice.dirty = false;
        if (slice.offset - end > MERGE_GAP_BYTES) {
          copy(page.bytes.subarray(start, end), page.gpu, start);
          start = slice.offset;
        }
        end = Math.max(end, slice.offset + Math.ceil(slice.size / 4) * 4);
      }
      copy(page.bytes.subarray(start, end), page.gpu, start);
      dirty.length = 0;
    }
    changed.clear();
  };

  /** Closes the copies recorded so far: they come before whatever is kept next. */
  const closeCopies = (): void => {
    if (changed.size > 0) copyChanged();
    if (!copies) return;
    kept.push(copies.finish());
    copies = null;
  };

  const flush = (): void => {
    closeCopies();
    if (kept.length === 0) return;
    if (staging) { filled.push(staging.buffer); staging = null; }
    for (const buffer of filled) buffer.unmap();
    submit(kept);
    kept.length = 0;
    for (const destroy of doomed.splice(0)) destroy();
    for (const buffer of filled.splice(0)) {
      // Rejected when the device is lost: the buffer goes with it.
      buffer.mapAsync(GPU_MAP_WRITE).then(() => { ready.push({ buffer, bytes: new Uint8Array(buffer.getMappedRange()) }); }, () => undefined);
    }
  };

  /** The queue's own work comes after the commands before it. */
  const inOrder = (): void => { if (keeping || changed.size > 0) flush(); };

  const later = (object: { destroy(): void }): void => {
    const destroy = object.destroy.bind(object);
    object.destroy = () => { if (kept.length > 0 || copies) doomed.push(destroy); else destroy(); };
  };

  queue.submit = (commands) => {
    closeCopies();
    for (const command of commands) kept.push(command);
    if (!keeping) flush();
  };

  queue.writeBuffer = (to, at, data, offset = 0, count) => {
    const slice = to instanceof Slice ? to : null;
    if (!slice && !keeping) { writeBuffer(to, at, data, offset, count); return; }
    // A typed array counts its offset and size in elements, everything else in bytes.
    const unit = (data as Partial<Uint8Array>).BYTES_PER_ELEMENT ?? 1;
    const size = count === undefined ? data.byteLength - offset * unit : count * unit;
    if (slice) {
      if (at + size > slice.size) throw new RangeError(`A write of ${size} bytes at ${at} does not fit a uniform of ${slice.size}`);
      slice.page.bytes.set(bytesOf(data, offset * unit, size), slice.offset + at);
      touch(slice);
    } else if (size > 0 && size <= STAGING_BYTES / 4 && size % 4 === 0 && at % 4 === 0) {
      copy(bytesOf(data, offset * unit, size), to, at);
    } else {
      flush();
      writeBuffer(to, at, data, offset, count);
    }
  };

  queue.writeTexture = (...args) => { inOrder(); writeTexture(...args); };
  queue.copyExternalImageToTexture = (...args) => { inOrder(); copyExternalImage(...args); };
  queue.onSubmittedWorkDone = () => { inOrder(); return workDone(); };

  device.createBuffer = (options) => {
    if (slices && options.usage === (UNIFORM | COPY_DST) && !options.mappedAtCreation && options.size > 0 && options.size <= MAX_SLICE_BYTES) {
      return allocate(options.size) as unknown as Buffer;
    }
    const buffer = createBuffer(options);
    later(buffer);
    if (options.usage & MAP_READ) {
      const mapAsync = buffer.mapAsync.bind(buffer);
      buffer.mapAsync = (...args) => { inOrder(); return mapAsync(...args); };
    }
    return buffer;
  };
  device.createTexture = (options) => {
    const texture = createTexture(options);
    later(texture);
    return texture;
  };
  // three destroys a pass's occlusion queries when the pass is drawn again, which can be in the same frame.
  device.createQuerySet = (options) => {
    const queries = createQuerySet(options);
    later(queries);
    return queries;
  };
  if (slices) device.createBindGroup = (options) => {
    for (const entry of options.entries) {
      const { buffer } = entry.resource as { buffer?: unknown };
      if (buffer instanceof Slice) entry.resource = { buffer: buffer.page.gpu, offset: buffer.offset, size: buffer.size };
    }
    return createBindGroup(options);
  };

  return {
    begin() { keeping = merge; },
    end() { keeping = false; flush(); },
  };
}

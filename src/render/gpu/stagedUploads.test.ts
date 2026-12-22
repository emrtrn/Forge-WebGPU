import { expect, test } from "vitest";
import { STAGED_UPLOAD_BYTES, stageLargeUploads, type UploadDevice } from "./stagedUploads.ts";

function fakeDevice(memory = true) {
  const log: { kind: string; bytes?: Uint8Array; args: unknown[] }[] = [];
  const queue = {
    writeBuffer: (...args: unknown[]) => { log.push({ kind: "writeBuffer", args }); },
    writeTexture: (...args: unknown[]) => { log.push({ kind: "writeTexture", args }); },
    submit: () => {},
  };
  const device = {
    queue,
    createBuffer({ size }: { size: number }) {
      if (!memory) throw new RangeError("no memory");
      const data = new ArrayBuffer(size);
      return { data, getMappedRange: () => data, unmap() {}, destroy() {} };
    },
    createCommandEncoder: () => ({
      copyBufferToBuffer: (from: { data: ArrayBuffer }, ...args: unknown[]) => { log.push({ kind: "buffer", bytes: new Uint8Array(from.data), args }); },
      copyBufferToTexture: (from: { buffer: { data: ArrayBuffer } }, ...args: unknown[]) => { log.push({ kind: "texture", bytes: new Uint8Array(from.buffer.data), args: [from, ...args] }); },
      finish: () => ({}),
    }),
  };
  stageLargeUploads(device as unknown as UploadDevice);
  return { queue: (device as unknown as UploadDevice).queue, log };
}

const target = {};

test("a large buffer write copies exactly the asked elements, a small one stays a write", () => {
  const { queue, log } = fakeDevice();
  const whole = Float32Array.from({ length: 20_000 }, (_, i) => i);
  const view = whole.subarray(100);
  const count = STAGED_UPLOAD_BYTES / 4;
  queue.writeBuffer(target, 64, view, 50, count);
  expect(log[0]!.kind).toBe("buffer");
  expect(log[0]!.args).toEqual([0, target, 64, STAGED_UPLOAD_BYTES]);
  expect([...new Float32Array(log[0]!.bytes!.buffer)]).toEqual([...whole.subarray(150, 150 + count)]);
  queue.writeBuffer(target, 0, view, 0, count - 1);
  expect(log[1]!.kind).toBe("writeBuffer");
});

test("a large texture write pads its rows; compressed images and a full memory write as before", () => {
  const width = 300, height = 100, row = width;
  const data = Uint8Array.from({ length: row * height }, (_, i) => i % 251);
  const to = { texture: { format: "r8unorm" } };
  const { queue, log } = fakeDevice();
  queue.writeTexture(to, data, { bytesPerRow: row }, { width, height });
  expect(log[0]!.args.slice(1)).toEqual([to, { width, height, depthOrArrayLayers: 1 }]);
  expect(log[0]!.args[0]).toMatchObject({ bytesPerRow: 512, rowsPerImage: height });
  for (const line of [0, 1, height - 1]) expect([...log[0]!.bytes!.subarray(line * 512, line * 512 + row)]).toEqual([...data.subarray(line * row, (line + 1) * row)]);
  queue.writeTexture({ texture: { format: "bc7-rgba-unorm" } }, data, { bytesPerRow: row }, [width, height]);
  expect(log[1]!.kind).toBe("writeTexture");
  const full = fakeDevice(false);
  full.queue.writeTexture(to, data, { bytesPerRow: row }, [width, height]);
  full.queue.writeBuffer(target, 0, data);
  expect(full.log.map(({ kind }) => kind)).toEqual(["writeTexture", "writeBuffer"]);
});

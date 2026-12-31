import { expect, test } from "vitest";
import { createFrameCommands, MAX_SLICE_BYTES, type CommandDevice, type FrameCommandsOptions } from "./frameCommands.ts";

interface Memory { bytes: Uint8Array; destroyed: boolean; mapped: boolean; size: number; destroy(): void }
type Command = () => void;

/** A device whose buffers hold bytes: a submitted "read" records what a draw at that place in the queue sees. */
function fakeDevice() {
  const seen: number[][] = [];
  const submits: number[] = [];
  let created = 0;
  const alive = (buffer: Memory): Uint8Array => {
    if (buffer.destroyed || buffer.mapped) throw new Error("A submitted command uses a destroyed or mapped buffer");
    return buffer.bytes;
  };
  const buffer = ({ size, mappedAtCreation }: { size: number; mappedAtCreation?: boolean }): Memory => {
    created += 1;
    const memory = {
      bytes: new Uint8Array(size), size, destroyed: false, mapped: mappedAtCreation === true,
      getMappedRange: () => memory.bytes.buffer,
      unmap() { memory.mapped = false; },
      mapAsync() { memory.mapped = true; return Promise.resolve(); },
      destroy() { memory.destroyed = true; },
    };
    return memory;
  };
  const device = {
    queue: {
      writeBuffer(to: Memory, at: number, data: Uint8Array | Float32Array, offset = 0, count = data.length - offset) {
        const part = data.subarray(offset, offset + count);
        alive(to).set(new Uint8Array(part.buffer, part.byteOffset, part.byteLength), at);
      },
      writeTexture() { seen.push([-1]); },
      copyExternalImageToTexture() {},
      onSubmittedWorkDone: () => Promise.resolve(),
      submit(commands: Iterable<Command[]>) {
        const list = [...commands];
        submits.push(list.length);
        for (const command of list) for (const run of command) run();
      },
    },
    createBuffer: buffer,
    createTexture: () => ({ destroy() {} }),
    createQuerySet: () => {
      const queries = { destroyed: false, destroy() { queries.destroyed = true; } };
      return queries;
    },
    createBindGroup: ({ entries }: { entries: { resource: { buffer: Memory; offset?: number; size?: number } }[] }) => entries.map(({ resource }) => ({ ...resource })),
    createCommandEncoder() {
      const commands: Command[] = [];
      return {
        copyBufferToBuffer(from: Memory, fromAt: number, to: Memory, at: number, size: number) {
          commands.push(() => alive(to).set(alive(from).subarray(fromAt, fromAt + size), at));
        },
        finish: () => commands,
      };
    },
  };
  /** A pass that reads what a bind group holds. */
  const read = (group: { buffer: Memory; offset?: number; size?: number }[]): Command[] =>
    group.map(({ buffer: from, offset = 0, size = from.size }) => () => { seen.push([...alive(from).subarray(offset, offset + size)]); });
  return { device: device as unknown as CommandDevice, read, seen, submits, created: () => created };
}

const UNIFORM = 0x48, STORAGE = 0x88;

/** The same random frame of writes, draws, destroys and texture writes on a device. */
async function play(options: FrameCommandsOptions | null) {
  const fake = fakeDevice(), { device } = fake;
  const commands = options ? createFrameCommands(device, options) : null;
  let state = 7;
  const random = (below: number): number => { state = (state * 1103515245 + 12345) & 0x7fffffff; return (state >> 8) % below; };
  const make = () => {
    const size = 4 * (1 + random(200)), usage = random(3) === 0 ? STORAGE : UNIFORM;
    const buffer = device.createBuffer({ size, usage });
    return { size, buffer, group: device.createBindGroup({ entries: [{ resource: { buffer } }] }) };
  };
  const items = Array.from({ length: 40 }, make);
  for (let frame = 0; frame < 30; frame += 1) {
    if (frame % 5 !== 4) commands?.begin();
    for (let pass = 0; pass < 12; pass += 1) {
      for (let write = random(12); write > 0; write -= 1) {
        const { size, buffer } = items[random(items.length)]!;
        const count = 1 + random(size / 4), at = random(size / 4 - count + 1);
        device.queue.writeBuffer(buffer, at * 4, Float32Array.from({ length: count + 3 }, () => random(1000)), 3, count);
      }
      if (random(6) === 0) {
        const at = random(items.length);
        items[at]!.buffer.destroy();
        items[at] = make();
      }
      if (random(15) === 0) device.queue.writeTexture({}, new Uint8Array(4), {}, [1]);
      device.queue.submit(items.filter(() => random(3) === 0).map(({ group }) => fake.read(group as never)));
    }
    commands?.end();
    await Promise.resolve();
  }
  return fake;
}

test("draws see the same bytes as with the queue's own writes and submits", async () => {
  const direct = await play(null);
  for (const options of [{}, { merge: false }, { slices: false }]) expect((await play(options)).seen).toEqual(direct.seen);
});

test("a frame is one submit, and its uniforms share one buffer", () => {
  const { device, read, submits, created } = fakeDevice();
  const commands = createFrameCommands(device);
  const groups = Array.from({ length: 50 }, (_, i) => {
    const buffer = device.createBuffer({ size: 64, usage: UNIFORM });
    device.queue.writeBuffer(buffer, 0, Float32Array.of(i));
    return device.createBindGroup({ entries: [{ resource: { buffer } }] });
  });
  commands.begin();
  for (const group of groups) device.queue.submit([read(group as never) as object]);
  commands.end();
  // The writes' copies, then the 50 passes.
  expect(submits).toEqual([51]);
  // The shared buffer and its staging memory.
  expect(created()).toBe(2);
  commands.end();
  expect(submits).toHaveLength(1);
});

test("a large uniform buffer stays its own, and a write past a slice is refused", () => {
  const { device, created } = fakeDevice();
  createFrameCommands(device);
  device.createBuffer({ size: MAX_SLICE_BYTES + 4, usage: UNIFORM });
  expect(created()).toBe(1);
  const small = device.createBuffer({ size: 16, usage: UNIFORM });
  expect(() => device.queue.writeBuffer(small, 8, new Float32Array(3))).toThrow(RangeError);
});

test("a query set destroyed before its pass is sent lives until then", () => {
  const { device } = fakeDevice();
  const commands = createFrameCommands(device);
  const queries = device.createQuerySet({}) as { destroyed: boolean; destroy(): void };
  let destroyedWhenSent: boolean | null = null;
  commands.begin();
  device.queue.submit([[() => { destroyedWhenSent = queries.destroyed; }]]);
  queries.destroy();
  commands.end();
  expect(destroyedWhenSent).toBe(false);
  expect(queries.destroyed).toBe(true);
});

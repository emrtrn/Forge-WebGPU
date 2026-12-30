import { afterEach, expect, test, vi } from "vitest";
import { buildSnowCapRequest, type SnowCapRequest, type SnowCapResponse } from "./snowCapBuild.ts";
import { createSnowCapBuilder } from "./snowCapBuilder.ts";

const request: SnowCapRequest = {
  parts: [{ positions: [0, 0, 0, 0, 0, 1, 1, 0, 0], indices: null, local: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], accept: 1 }],
  placement: { scale: [2, 1, 1], up: [0, 1, 0], mirrored: false },
};

class FakeWorker {
  static last: FakeWorker;
  onmessage!: (event: { data: SnowCapResponse }) => void;
  onerror!: (event: { message: string }) => void;
  readonly sent: SnowCapRequest[] = [];
  terminated = false;
  constructor() { FakeWorker.last = this; }
  postMessage(message: SnowCapRequest): void { this.sent.push(message); }
  terminate(): void { this.terminated = true; }
}

afterEach(() => vi.unstubAllGlobals());

test("shells are built one at a time, models read at their turn, unwanted ones never", () => {
  vi.stubGlobal("Worker", FakeWorker);
  const builder = createSnowCapBuilder(), read: string[] = [], done: string[] = [];
  let wanted = true;
  const job = (name: string, want = () => true) => ({ request: () => { read.push(name); return request; }, wanted: want, done: () => { done.push(name); } });
  for (const one of [job("a"), job("b", () => wanted), job("c")]) builder.build(one);
  expect([read, builder.pending]).toEqual([["a"], 3]);
  wanted = false;
  const answer = () => FakeWorker.last.onmessage({ data: buildSnowCapRequest(FakeWorker.last.sent.at(-1)!) });
  answer();
  expect([read, done]).toEqual([["a", "c"], ["a"]]);
  answer();
  expect([done, builder.pending]).toEqual([["a", "c"], 0]);
});

test("a worker that fails leaves its shells to the main thread", () => {
  vi.stubGlobal("Worker", FakeWorker);
  vi.spyOn(console, "warn").mockImplementation(() => {});
  const builder = createSnowCapBuilder(), radii: number[] = [];
  const job = { request: () => request, wanted: () => true, done: ({ radius }: { radius: number }) => { radii.push(radius); } };
  builder.build(job);
  builder.build(job);
  FakeWorker.last.onerror({ message: "blocked" });
  builder.build(job);
  expect(FakeWorker.last.terminated).toBe(true);
  // 2 m long at a scale of 2 at most: 1 at size 1.
  expect(radii).toEqual([1, 1, 1]);
});

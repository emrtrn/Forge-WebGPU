import { expect, test } from "vitest";
import { Mesh, WebGPURenderer } from "three/webgpu";
import { endQueriesBeforeCopies } from "./occlusionQueries.ts";

test("a framebuffer copy ends the open occlusion query before the pass, once, and the next takes the next index", () => {
  const renderer = new WebGPURenderer({ canvas: { width: 1, height: 1 } as HTMLCanvasElement });
  const backend = renderer.backend as unknown as {
    get(context: object): { currentPass?: object | null };
    getOcclusionData(context: object): { lastOcclusionObject?: object | null; occlusionQueryIndex: number };
    copyFramebufferToTexture(texture: object, context: object, rectangle: object | null): void;
  };
  const calls: string[] = [], context = { camera: {} };
  backend.copyFramebufferToTexture = () => calls.push("copy");
  endQueriesBeforeCopies(renderer);

  backend.copyFramebufferToTexture({}, context, null);
  expect(calls.splice(0)).toEqual(["copy"]);

  backend.get(context).currentPass = { endOcclusionQuery: () => calls.push("end") };
  const queries = Object.assign(backend.getOcclusionData(context), { occlusionQueryIndex: 0, lastOcclusionObject: Object.assign(new Mesh(), { occlusionTest: true }) as object | null });
  backend.copyFramebufferToTexture({}, context, null);
  backend.copyFramebufferToTexture({}, context, null);
  expect(calls).toEqual(["end", "copy", "copy"]);
  expect(queries).toMatchObject({ occlusionQueryIndex: 1, lastOcclusionObject: null });
});

// Test-only WebGPU API instrumentation for the hitch measurements (measure:lod-hitch,
// measure:world-builder): no measurement hooks in the shipped game. Latency at the API boundary,
// not GPU execution; a sync pipeline's cost in the GPU process shows in the frame, not here.

export interface GpuApiEvent {
  name: string; sync: boolean;
  /** When the call was made (performance.now) and how long it took to return or settle, ms. */
  at: number; ms: number;
  label: string; bytes?: number;
}

/** Installed before navigation: every pipeline, shader module and resource the page makes, with its API latency (`window.__pipelines`). */
export function installGpuApiLog(): void {
  const log: GpuApiEvent[] = [];
  (window as unknown as { __pipelines: GpuApiEvent[] }).__pipelines = log;
  const ctor = (globalThis as unknown as { GPUDevice?: { prototype: Record<string, unknown> } }).GPUDevice;
  if (!ctor) return;
  // A render pipeline's descriptor in short: which part of a pipeline made on screen differs from the warmed one.
  const codes = new WeakMap<object, string>();
  /** Every module's WGSL by its hash (`window.__shaderSources`): what makes two variants differ. */
  const sources = new Map<string, string>();
  (window as unknown as { __shaderSources: Map<string, string> }).__shaderSources = sources;
  const hash = (text: string) => { let h = 2166136261; for (let i = 0; i < text.length; i += 1) h = Math.imul(h ^ text.charCodeAt(i), 16777619); return (h >>> 0).toString(36); };
  const describe = (descriptor: Record<string, any>) => JSON.stringify({
    v: codes.get(descriptor.vertex?.module) ?? "?", f: descriptor.fragment ? codes.get(descriptor.fragment.module) ?? "?" : null,
    targets: descriptor.fragment?.targets?.map((t: { format: string; blend?: unknown; writeMask?: number }) => `${t.format}/${t.writeMask ?? 15}/${t.blend ? "b" : "-"}`),
    depth: descriptor.depthStencil ? `${descriptor.depthStencil.format}/${descriptor.depthStencil.depthCompare}/${descriptor.depthStencil.depthWriteEnabled}/${descriptor.depthStencil.depthBias ?? 0}` : null,
    prim: `${descriptor.primitive?.topology}/${descriptor.primitive?.cullMode}/${descriptor.primitive?.frontFace}/${descriptor.primitive?.stripIndexFormat ?? ""}`,
    ms: descriptor.multisample?.count ?? 1, buffers: descriptor.vertex?.buffers?.length ?? 0,
  });
  for (const name of ["createShaderModule", "createRenderPipeline", "createRenderPipelineAsync", "createComputePipeline", "createComputePipelineAsync"]) {
    const original = ctor.prototype[name];
    if (typeof original !== "function") continue;
    ctor.prototype[name] = function (this: unknown, ...args: unknown[]) {
      const started = performance.now();
      const descriptor = args[0] as Record<string, any> | undefined;
      const label = name.startsWith("createRenderPipeline") && descriptor ? describe(descriptor) : String(descriptor?.label ?? "");
      if (name === "createShaderModule") {
        const result = original.apply(this, args) as object;
        codes.set(result, hash(String(descriptor?.code ?? "")));
        sources.set(codes.get(result)!, String(descriptor?.code ?? ""));
        log.push({ name, sync: true, at: started, ms: performance.now() - started, label: codes.get(result)! });
        return result;
      }
      const result: unknown = original.apply(this, args);
      const record = () => log.push({ name, sync: !name.endsWith("Async"), at: started, ms: performance.now() - started, label });
      if (result instanceof Promise) void result.then(record, record);
      else record();
      return result;
    };
  }
  // Resources made or filled, with their bytes: a first use besides a pipeline.
  const bytesOf = (value: unknown): number => {
    const data = value as { byteLength?: number; width?: number; height?: number; size?: number | number[] | { width: number; height?: number } } | undefined;
    if (typeof data?.byteLength === "number") return data.byteLength;
    if (typeof data?.size === "number") return data.size;
    return 0;
  };
  const wrap = (target: Record<string, unknown> | undefined, name: string, bytes: (args: unknown[]) => number) => {
    const original = target?.[name];
    if (!target || typeof original !== "function") return;
    target[name] = function (this: unknown, ...args: unknown[]) {
      const started = performance.now();
      const result: unknown = original.apply(this, args);
      log.push({ name, sync: true, at: started, ms: performance.now() - started, label: "", bytes: bytes(args) });
      return result;
    };
  };
  wrap(ctor.prototype, "createTexture", () => 0);
  wrap(ctor.prototype, "createBuffer", (args) => bytesOf(args[0]));
  wrap(ctor.prototype, "createBindGroup", () => 0);
  const queue = (globalThis as unknown as { GPUQueue?: { prototype: Record<string, unknown> } }).GPUQueue?.prototype;
  wrap(queue, "writeBuffer", (args) => (typeof args[4] === "number" ? args[4] : bytesOf(args[2])));
  wrap(queue, "writeTexture", (args) => bytesOf(args[1]));
  wrap(queue, "copyExternalImageToTexture", (args) => {
    const size = args[2] as number[] | { width: number; height?: number };
    return Array.isArray(size) ? (size[0] ?? 0) * (size[1] ?? 1) * 4 : size.width * (size.height ?? 1) * 4;
  });
}

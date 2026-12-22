// Attributes a frame's main-thread time to the call that spent it (FORGE_ROAD_FRAMES=1, diagnostics only).
// Exclusive wall time per kind for the whole host frame, and each call of 1 ms or more with its size,
// label and caller. The probe adds its own cost: its frame times are not acceptance numbers.
export async function installFrameProbe(page) {
  await page.evaluate(() => {
    const probe = window.__roadBudget, host = probe.host, renderer = host.renderer;
    const backend = renderer.backend;
    let row = null, last = null;
    const stack = [];
    const sizeOf = (data, offset = 0, size) => {
      const stride = data.BYTES_PER_ELEMENT ?? 1;
      return size === undefined ? data.byteLength - offset * stride : size * stride;
    };
    const wrap = (object, method, kind, describe) => {
      const original = object?.[method];
      if (typeof original !== "function") throw new Error(`No ${kind}.${method}`);
      object[method] = function (...args) {
        if (!row) return original.apply(this, args);
        const entry = { inner: 0 }, start = performance.now();
        stack.push(entry);
        try { return original.apply(this, args); } finally {
          const elapsed = performance.now() - start, own = elapsed - entry.inner;
          stack.pop();
          if (stack.length) stack[stack.length - 1].inner += elapsed;
          const total = row.kinds[kind] ??= { ms: 0, calls: 0, bytes: 0 };
          const what = describe?.(args, this);
          total.ms += own; total.calls++; total.bytes += what?.bytes ?? 0;
          if (own >= 1) row.long.push({ kind, ms: own, ...what,
            stack: new Error().stack.split("\n").slice(2, 9).map(line => line.trim().replace(/^at /, "").replace(/https?:\/\/[^/]+\//, "").replace(/\?[^:)]*/, "")) });
        }
      };
    };
    // The queue itself: large writes are staged there (render/gpu/stagedUploads.ts).
    const queue = backend.device.queue, device = GPUDevice.prototype;
    wrap(queue, "writeBuffer", "writeBuffer", ([buffer, , data, offset, size]) => ({ bytes: sizeOf(data, offset, size), label: buffer.label, of: buffer.size }));
    wrap(queue, "writeTexture", "writeTexture", ([to, data, , size]) => ({ bytes: data.byteLength, label: to.texture.label, of: `${to.texture.format} ${size.width ?? size[0]}x${size.height ?? size[1]}x${size.depthOrArrayLayers ?? size[2] ?? 1}` }));
    wrap(queue, "copyExternalImageToTexture", "copyImage");
    wrap(queue, "submit", "submit");
    wrap(device, "createBuffer", "createBuffer", ([d]) => ({ bytes: d.size, label: d.label, mapped: !!d.mappedAtCreation }));
    wrap(device, "createTexture", "createTexture", ([d]) => ({ label: d.label }));
    wrap(device, "createBindGroup", "createBindGroup");
    wrap(device, "createShaderModule", "createShaderModule", ([d]) => ({ label: d.label }));
    wrap(device, "createRenderPipeline", "createRenderPipeline", ([d]) => ({ label: d.label }));
    wrap(device, "createComputePipeline", "createComputePipeline", ([d]) => ({ label: d.label }));
    wrap(GPUBuffer.prototype, "getMappedRange", "mappedRange", (_, buffer) => ({ label: buffer.label, of: buffer.size }));
    wrap(GPUBuffer.prototype, "unmap", "unmap", (_, buffer) => ({ label: buffer.label, of: buffer.size }));
    wrap(GPUBuffer.prototype, "destroy", "destroyBuffer");
    wrap(GPUCommandEncoder.prototype, "finish", "finish");
    wrap(GPUCanvasContext.prototype, "getCurrentTexture", "acquire");
    const named = ([ro]) => ({ label: ro?.object?.name, material: ro?.material?.name });
    wrap(renderer._geometries, "updateForRender", "geometry", named);
    wrap(renderer._nodes, "updateBefore", "nodesBefore", named);
    wrap(renderer._nodes, "updateForRender", "nodes", named);
    wrap(renderer._nodes, "getForRender", "buildGraph", named);
    wrap(renderer._bindings, "updateForRender", "bindings", named);
    wrap(renderer._pipelines, "updateForRender", "pipelines", named);
    wrap(backend, "draw", "encodeDraw", named);
    wrap(renderer, "_renderObjects", "objects");
    wrap(renderer, "_renderScene", "scene");
    wrap(renderer, "compute", "compute");
    wrap(host.gpuDriven, "cull", "cull");
    wrap(host.triangles, "update", "triangles");
    if (host.world.zones) wrap(host.world.zones, "update", "zones");
    for (const [index, binding] of (host.world.bindings ?? []).entries()) if (binding?.sync) wrap(binding, "sync", `sync:${index}`);
    const frame = host.frame;
    host.frame = function (...args) {
      row = { kinds: {}, long: [] };
      const start = performance.now();
      try { return frame.apply(this, args); } finally { row.hostMs = performance.now() - start; last = row; row = null; stack.length = 0; }
    };
    probe.submitParts = () => last;
  });
}

// Optional three r187 probe. Intern exact sources in the page to avoid serializing WGSL per object.
export async function installCompileProbe(page) {
  await page.evaluate(() => {
    const renderer = window.__roadBudget.host.renderer;
    const nodes = renderer._nodes, pipelines = renderer._pipelines;
    const sources = new Map();
    const intern = code => {
      if (!sources.has(code)) sources.set(code, sources.size);
      return sources.get(code);
    };
    const reset = () => ({ calls: [], builds: [], items: 0, newPipelines: 0, warmPipelines: 0,
      warmBindingMs: 0, warmPipelineMs: 0, drawBindings: 0, drawBindingMs: 0, drawPipelineMs: 0 });
    let data = reset(), call = 0;
    window.__roadCompile = { take() { const result = data; data = reset(); return result; } };
    const compile = renderer.compileAsync;
    renderer.compileAsync = function (group, camera, ...args) {
      data.calls.push({ call: ++call, name: group.children[0]?.name, count: group.children.length,
        target: this.getRenderTarget()?.texture.name, camera: camera.type });
      return compile.call(this, group, camera, ...args);
    };
    const get = nodes.getForRenderAsync;
    nodes.getForRenderAsync = function (...args) {
      data.items++;
      return get.apply(this, args);
    };
    const create = nodes._createNodeBuilder;
    nodes._createNodeBuilder = function (ro, material) {
      const builder = create.call(this, ro, material);
      const record = (async, ms) => data.builds.push({ async, ms, call, name: ro.object.name, object: ro.object.id,
        material: material.name, id: material.id, type: material.type, shadow: !!material.isShadowPassMaterial,
        key: String(ro.initialCacheKey), specific: builder.objectSpecific,
        vertex: intern(builder.vertexShader), fragment: intern(builder.fragmentShader) });
      const sync = builder.build, build = builder.buildAsync;
      builder.build = function (...args) {
        const start = performance.now();
        const result = sync.apply(this, args);
        record(false, performance.now() - start);
        return result;
      };
      builder.buildAsync = async function (pause) {
        let start = performance.now(), ms = 0;
        const result = await build.call(this, async () => {
          ms += performance.now() - start;
          await pause();
          start = performance.now();
        });
        record(true, ms + performance.now() - start);
        return result;
      };
      return builder;
    };
    const warm = () => renderer._precompilationState !== null;
    const pipeline = pipelines._getRenderPipeline;
    pipelines._getRenderPipeline = function (...args) {
      data.newPipelines++;
      if (warm()) data.warmPipelines++;
      return pipeline.apply(this, args);
    };
    for (const [target, method, what] of [[renderer._bindings, "updateForRender", "Binding"],
      [renderer._bindings, "updateSharedForRender", "Binding"], [pipelines, "getForRender", "Pipeline"]]) {
      const original = target[method];
      target[method] = function (...args) {
        const start = performance.now();
        const result = original.apply(this, args);
        const elapsed = performance.now() - start;
        const prefix = warm() ? "warm" : "draw";
        data[prefix + what + "Ms"] += elapsed;
        if (what === "Binding" && prefix === "draw") data.drawBindings++;
        return result;
      };
    }
  });
}

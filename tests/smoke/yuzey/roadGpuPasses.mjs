// The GPU's own timeline of a frame by pass (FORGE_ROAD_GPU=1, diagnostics only): three's timestamp queries with
// their begin and end kept, so the time between passes (copies, barriers, submits, the browser's compositor)
// shows beside the passes. Rows: `{ passes: { name: [ms, count] }, gaps: { before name: ms }, frameMs }`.
export async function installGpuPassProbe(page) {
  await page.evaluate(() => {
    const { host } = window.__roadBudget, { renderer } = host, { backend } = renderer;
    const names = new Map(), rows = [];
    let pass = "?";
    const renderScene = renderer._renderScene;
    renderer._renderScene = function (scene, camera, ...args) {
      const outer = pass, target = renderer.getRenderTarget();
      pass = `${scene.isQuadMesh ? scene.name || scene.material?.name || "quad" : `${scene.name || "scene"} ${camera.type}`} ${target ? `${target.width}x${target.height}` : "canvas"}`;
      try { return renderScene.call(this, scene, camera, ...args); } finally { pass = outer; }
    };
    const begin = backend.beginRender;
    backend.beginRender = function (context) {
      names.set(backend.getTimestampUID(context), pass);
      return begin.call(this, context);
    };
    const { render: pool, compute } = backend.timestampQueryPool;
    // Both kinds share the GPU's clock.
    const batches = new Map();
    const collect = (from, kind) => {
      const resolve = from._resolveQueries;
      from._resolveQueries = async function () {
        const offsets = new Map(this.queryOffsets), buffer = this.resultBuffer, read = buffer.getMappedRange;
        let times = null;
        buffer.getMappedRange = function (...args) {
          const range = read.apply(this, args);
          times = new BigUint64Array(range.slice(0));
          return range;
        };
        try { return await resolve.call(this); } finally {
          delete buffer.getMappedRange;
          if (times) for (const [uid, at] of offsets) {
            const frame = +uid.match(/:f(\d+)$/)[1], list = batches.get(frame) ?? batches.set(frame, []).get(frame);
            list.push({ name: kind ?? names.get(uid) ?? uid, from: Number(times[at]) / 1e6, to: Number(times[at + 1]) / 1e6 });
            names.delete(uid);
          }
        }
      };
    };
    collect(pool);
    if (compute) {
      collect(compute, "compute");
      const frame = host.perf.frame;
      host.perf.frame = function (...args) { frame.apply(this, args); void renderer.resolveTimestampsAsync("compute"); };
    }
    window.__roadGpu = {
      reset() { batches.clear(); rows.length = 0; },
      take() {
        // three's frame number counts renders of one rAF; frames sort by their first pass.
        const all = [...batches.values()].flat().filter((entry) => entry.to >= entry.from && entry.from > 0).sort((a, b) => a.from - b.from);
        const canvas = all.flatMap((entry, index) => (entry.name.endsWith("canvas") ? [index] : []));
        for (let i = 1; i < canvas.length; i += 1) {
          const frame = all.slice(canvas[i - 1] + 1, canvas[i] + 1);
          let end = all[canvas[i - 1]].to;
          const row = { frameMs: all[canvas[i]].to - end, passes: {}, gaps: {} };
          for (const { name, from, to } of frame) {
            const gap = from - end;
            if (gap > 0) row.gaps[name] = (row.gaps[name] ?? 0) + gap;
            const own = Math.max(0, to - Math.max(from, end)), part = row.passes[name] ??= [0, 0];
            part[0] += own; part[1] += 1;
            end = Math.max(end, to);
          }
          rows.push(row);
        }
        return rows.splice(0);
      },
    };
  });
}

// Loaded by Vite so the probe uses the same Three.js and terrain material as Play.
import * as THREE from "three/webgpu";
import { setDevTerrainEdges } from "../../../src/render/materials/terrain.ts";
import { taggedTerrainViews } from "../../../src/render/sync/debugTags.ts";
import { createBrushRegion, createPolygonRegion, createSplineRegion } from "../../../src/engine/terrain/surfaceRegions.ts";

export async function measurePaint() {
  const dev = window.__forgeDev;
  const host = dev.host();
  const renderer = host.renderer;
  const [{ view, def }] = taggedTerrainViews(host.world.scene);
  const road = def.layers.findIndex(layer => layer.id === "road");
  const rock = def.layers.findIndex(layer => layer.id === "rock");
  const center = [0, -16.03];
  const identity = { id: "spline", source: "spline", version: 1, priority: 0, paintSpacing: 0.125, layer: road };
  const spline = createSplineRegion({ ...identity, smooth: false, transition: 0.25,
    points: [-25, 25].map(x => ({ x, z: center[1] + x * 0.15, height: 0, width: 1.5 })) });
  const cover = createPolygonRegion({ ...identity, id: "cover", priority: 1, transition: 0.25, layer: rock,
    polygon: [[-0.75, -17], [0.75, -17], [0.75, -15], [-0.75, -15]] });
  const brush = createBrushRegion({ ...identity, id: "erase", priority: 2, x: 0, z: center[1], radius: 0.75,
    falloff: 1, strength: 1, operation: "erase", layer: rock });
  dev.pause();
  dev.setWeatherDrivesSurface(false);
  dev.setSurface({ snowDepth: 0, snowCoverage: 0 });
  setDevTerrainEdges(false);

  async function move(x, z, frames = 16) {
    dev.moveCamera(x, 8, z, [0, 0, center[1]]);
    await dev.step(0);
    for (let i = 1; i < frames; i += 1) view.update(host.camera, [], false);
  }

  async function read(layer, centre = center, side = 128, size = 4) {
    const half = size / 2;
    const camera = new THREE.OrthographicCamera(-half, half, half, -half, 1, 400);
    camera.position.set(centre[0], 200, centre[1]);
    camera.up.set(0, 0, -1);
    camera.lookAt(centre[0], 0, centre[1]);
    camera.updateMatrixWorld();
    const scene = new THREE.Scene();
    const mesh = new THREE.Mesh(view.mesh.geometry, view.paintProbe(layer < 4 ? 0 : 1));
    mesh.frustumCulled = false;
    mesh.matrixAutoUpdate = false;
    view.mesh.updateWorldMatrix(true, false);
    mesh.matrix.copy(view.mesh.matrixWorld);
    scene.add(mesh);
    const target = new THREE.RenderTarget(side, side, { type: THREE.FloatType, format: THREE.RGBAFormat });
    const state = { target: renderer.getRenderTarget(), mrt: renderer.getMRT(),
      color: renderer.getClearColor(new THREE.Color()), alpha: renderer.getClearAlpha(), tone: renderer.toneMapping };
    try {
      renderer.toneMapping = THREE.NoToneMapping;
      renderer.setRenderTarget(target);
      renderer.setMRT(null);
      renderer.setClearColor(0, 0);
      renderer.clear();
      renderer.render(scene, camera);
      const pixels = await renderer.readRenderTargetPixelsAsync(target, 0, 0, side, side);
      return Float32Array.from({ length: side ** 2 }, (_, i) => pixels[i * 4 + layer % 4]);
    } finally {
      renderer.setRenderTarget(state.target);
      renderer.setMRT(state.mrt);
      renderer.setClearColor(state.color, state.alpha);
      renderer.toneMapping = state.tone;
      target.dispose();
    }
  }

  const difference = (a, b) => a.reduce((max, weight, i) => Math.max(max, Math.abs(weight - b[i])), 0);
  const centerIndex = 63 * 128 + 63;
  await move(...center);
  const baseline = await read(road);
  const basePatches = view.selection.nodes;
  view.setSurfaceRegions([spline]);
  await move(...center);
  await dev.step(0);
  await window.capturePaint("near");
  view.update(host.camera, [], false);
  const trail = await read(road);
  const trailPatches = view.selection.nodes;
  const initial = view.regionalPaintStats;
  const widths = [];
  let edgeGroups = 0;
  for (let col = 0; col < 128; col += 1) {
    const edges = [];
    for (let row = 1; row < 128; row += 1) {
      const prev = trail[(row - 1) * 128 + col], next = trail[row * 128 + col];
      if ((prev >= 0.5) !== (next >= 0.5)) edges.push((row - 1 + (0.5 - prev) / (next - prev)) / 32);
    }
    if (edges.length !== 2) edgeGroups += 1;
    else widths.push((edges[1] - edges[0]) / Math.hypot(1, 0.15));
  }
  const widthError = widths.reduce((sum, width) => sum + Math.abs(width - 1.75), 0) / widths.length;
  const seamWidthDifference = Math.abs(widths[64] - widths[63]);

  // Moving exactly one near page only advances one column in the 64 m window.
  await move(8.01, center[1]);
  const shifted = view.regionalPaintStats;
  const afterShift = await read(road);
  const movingWidths = [];
  let largestCameraStep = 0;
  let previous = await read(road, center, 64);
  for (const x of [23.875, 24, 24.125, 32, 44, 64, 92, 128]) {
    await move(x, center[1]);
    const samples = await read(road, center, 64);
    if (x === 24 || x === 24.125) largestCameraStep = Math.max(largestCameraStep, difference(previous, samples));
    previous = samples;
    movingWidths.push({ x, peak: Math.max(...samples),
      thresholdCrossings: samples.filter((w, i) => i % 64 === 31 && i >= 64 && (w >= 0.5) !== (samples[i - 64] >= 0.5)).length });
  }
  const far = await read(road);
  await move(...center);
  const returned = await read(road);

  const beforeEdit = view.regionalPaintStats;
  view.setSurfaceRegions([cover, spline]);
  await move(...center);
  const afterEdit = view.regionalPaintStats;
  const coveredRoad = await read(road), coveredRock = await read(rock);
  view.setSurfaceRegions([spline, cover, brush]);
  await move(...center);
  const erasedRock = await read(rock);
  view.setSurfaceRegions([spline, cover]);
  await move(...center);
  const undo = await read(rock);
  view.setSurfaceRegions([spline]);
  await move(...center);
  const afterRemove = await read(road);
  view.setSurfaceRegions([]);
  await move(...center);
  const reset = await read(road);

  return { basePatches, trailPatches, widthError, seamWidthDifference, edgeGroups, movingWidths, largestCameraStep,
    initial, shifted, beforeEdit, afterEdit, afterShiftDiff: difference(trail, afterShift), farDiff: difference(baseline, far),
    returnDiff: difference(trail, returned), coveredRoad: coveredRoad[centerIndex], coveredRock: coveredRock[centerIndex],
    erasedRock: erasedRock[centerIndex], undoDiff: difference(coveredRock, undo), removeDiff: difference(trail, afterRemove),
    resetDiff: difference(baseline, reset), gpuTrailPeak: Math.max(...trail) };
}

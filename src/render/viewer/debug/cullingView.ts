// The culling view (debug): F8 in Play, or "Freeze culling" on the `?debug`
// panel. What Unreal does with FreezeRendering and its debug camera: culling,
// LODs and streaming stay with the game camera as it was, the simulation
// pauses, and the view flies free with the frozen frustum drawn as lines.
// What is missing outside the lines is what the frame left out.
//
// Some content is drawn beyond the frustum on purpose: terrain tiles that cast
// into the view, meshes the engine never culls (skinned, particles, sky).
// Far foliage billboards and HLOD landmarks pick by the distance to the drawn
// camera in their shaders, so they follow the free camera.
//
// Reached only through a dynamic import from `main.ts`.

import { BufferGeometry, Float32BufferAttribute, LineBasicNodeMaterial, LineSegments, Scene, type PerspectiveCamera } from "three/webgpu";
import type { TimeControl } from "../../../engine/time/timeControl.ts";
import { createCanvasLayer } from "../../host/canvasLayer.ts";
import type { RenderOverlay } from "../../host/renderHost.ts";
import { attachFlyCamera, createFlyCamera } from "../flyCamera.ts";
import type { LevelViewer } from "../levelViewer.ts";

const TIME_HOLDER = "culling view";
export const CULLING_VIEW_KEY = "F8";
/** Metres per second; Shift multiplies it. */
const SPEED = 20;
const SHIFT_BOOST = 5;
/** Cross sections drawn between the near and far plane, metres from the camera. */
const RINGS = [10, 50, 100, 500, 1000];

export interface CullingView {
  readonly active: boolean;
  toggle(): void;
}

/** Line segments (pairs of points, camera space) of a perspective frustum: its four edges, near, far and the rings between. */
export function frustumLines(camera: Pick<PerspectiveCamera, "fov" | "aspect" | "zoom" | "near" | "far">): number[] {
  const slope = Math.tan((camera.fov * Math.PI) / 360) / camera.zoom;
  const corners = (distance: number): [number, number, number][] => {
    const y = slope * distance, x = y * camera.aspect;
    return [[-x, -y, -distance], [x, -y, -distance], [x, y, -distance], [-x, y, -distance]];
  };
  const lines: number[] = [];
  for (const distance of [camera.near, ...RINGS.filter((ring) => ring > camera.near && ring < camera.far), camera.far]) {
    const ring = corners(distance);
    ring.forEach((corner, i) => lines.push(...corner, ...ring[(i + 1) % 4]!));
  }
  for (const corner of corners(camera.far)) lines.push(0, 0, 0, ...corner);
  return lines;
}

function createFrustumOverlay(frozen: PerspectiveCamera): RenderOverlay & { dispose(): void } {
  const scene = new Scene();
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(frustumLines(frozen), 3));
  const layer = createCanvasLayer();
  const material = new LineBasicNodeMaterial({ color: 0xffd91a, depthTest: false, depthWrite: false });
  const lines = new LineSegments(geometry, material);
  lines.frustumCulled = false;
  lines.matrixAutoUpdate = false;
  lines.matrix.copy(frozen.matrixWorld);
  scene.add(lines);
  return {
    render: ({ renderer, camera }) => layer.render(renderer, scene, camera),
    dispose() {
      layer.dispose();
      geometry.dispose();
      material.dispose();
    },
  };
}

/** Wires F8 for the page's life; `time` holds the simulation still while the view is on. */
export function attachCullingView(document: Document, viewer: LevelViewer, time?: TimeControl): CullingView {
  const window = document.defaultView!;
  let close: (() => void) | null = null;

  const open = (): void => {
    const { host, camera } = viewer;
    // Before the first drawn frame the camera has no WebGPU projection to cull with.
    if (!host || host.lost || host.canvas.dataset.forgeReady !== "1") return;
    const scope = new AbortController();
    const fly = createFlyCamera(camera, SPEED);
    const unwire = attachFlyCamera(fly, window, host.canvas);
    let boost = 1;
    const shift = (event: KeyboardEvent): void => { boost = event.shiftKey ? SHIFT_BOOST : 1; };
    window.addEventListener("keydown", shift, { signal: scope.signal });
    window.addEventListener("keyup", shift, { signal: scope.signal });
    const label = document.createElement("div");
    label.dataset.testid = "culling-view";
    label.textContent = "Culling frozen · WASD / E / Q fly, Shift faster, right-drag look · F8 returns";
    label.style.cssText = "position: fixed; left: 50%; bottom: 16px; transform: translateX(-50%); z-index: 45; pointer-events: none; padding: 4px 10px; border-radius: 3px; background: rgba(0, 0, 0, 0.65); color: #ffd91a; font: 12px/1.6 monospace;";
    document.body.append(label);
    if (document.pointerLockElement) document.exitPointerLock();
    time?.pause(TIME_HOLDER);
    let overlay: ReturnType<typeof createFrustumOverlay> | null = null;
    viewer.spectate((frozen) => {
      overlay = createFrustumOverlay(frozen);
      return { overlay, update: (dt) => void fly.update(dt * boost) };
    });
    close = () => {
      viewer.spectate(null);
      overlay?.dispose();
      time?.resume(TIME_HOLDER);
      label.remove();
      unwire();
      scope.abort();
    };
  };

  const view: CullingView = {
    get active() { return close !== null; },
    toggle() {
      if (!close) return open();
      close();
      close = null;
    },
  };
  window.addEventListener("keydown", (event) => {
    if (event.code !== CULLING_VIEW_KEY || event.repeat) return;
    event.preventDefault();
    view.toggle();
  });
  return view;
}

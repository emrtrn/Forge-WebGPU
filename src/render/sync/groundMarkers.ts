// Ground markers (forge.groundMarker): rings and rectangles painted on the
// ground under them, all of a world's in one instanced draw of the late layer
// (pipeline/lateLayer.ts), so they stay sharp and leave the scene's history,
// normals and velocities alone.
//
// - Each marker is a box around its spot. Where the frame's depth can be read,
//   the fragment looks up the surface behind it and measures its distance to
//   the outline in the marker's own plane: the outline drapes over terrain,
//   roads and floors at no cost for the ground's shape. Steep faces (a wall, a
//   standing body) are left out.
// - Drawn straight to the canvas (no pipeline) there is no depth to read: the
//   box is flat then, pulled towards the eye so a gentle slope does not swallow it.
//
// The colour is shown as authored: unlit, without fog, the frame's exposure
// divided out. TSL's typings reject several valid uses here; taken untyped.

import { BackSide, BoxGeometry, Color, DynamicDrawUsage, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, MeshBasicNodeMaterial, type Camera, type Matrix4 } from "three/webgpu";
import * as TSLTyped from "three/tsl";
import type { LateLayer } from "../pipeline/lateLayer.ts";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyNode = any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const TSL = TSLTyped as unknown as Record<string, any>;
const { abs, attribute, cameraPosition, cameraProjectionMatrix, clamp, cos, cross, dFdx, dFdy, Fn, length, max, min, mix, normalize, positionGeometry, screenSize, sin, smoothstep, uniform, varying, vec2, vec3 } = TSL;

/** Metres a flat marker sits above its plane; how much of its reach it is pulled towards the eye. */
const FLAT_LIFT = 0.02;
const FLAT_PULL = 0.5;
/** An outline is never drawn thinner, pixels. */
const MIN_PIXELS = 1.5;
/** The upward part of a surface's normal over which a marker fades in. */
const STEEP = [0.4, 0.6] as const;

export interface GroundMarkerLook {
  readonly shape: "ring" | "rectangle";
  readonly size: readonly [number, number];
  readonly thickness: number;
  readonly fill: number;
  readonly color: string;
  readonly opacity: number;
  readonly height: number;
}

/** Floats of one marker in each instanced attribute. */
const WIDTH = { markerAt: 4, markerSize: 4, markerColor: 4, markerFill: 1 } as const;
type Name = keyof typeof WIDTH;
const NAMES = Object.keys(WIDTH) as Name[];
export type GroundMarkerData = { readonly [K in Name]: Float32Array };

export const groundMarkerData = (capacity: number): GroundMarkerData =>
  Object.fromEntries(NAMES.map((name) => [name, new Float32Array(capacity * WIDTH[name])])) as unknown as GroundMarkerData;

const color = new Color();

/** Writes marker `index`: where its world matrix puts it (its spot, its turn about up, its scale) and how it looks. */
export function writeGroundMarker(data: GroundMarkerData, index: number, matrix: Matrix4, look: GroundMarkerLook): void {
  const e = matrix.elements;
  const halfWidth = (look.size[0] * Math.hypot(e[0]!, e[1]!, e[2]!)) / 2;
  const halfDepth = (look.size[1] * Math.hypot(e[8]!, e[9]!, e[10]!)) / 2;
  data.markerAt.set([e[12]!, e[13]!, e[14]!, Math.atan2(-e[2]!, e[0]!)], index * 4);
  data.markerSize.set([halfWidth, halfDepth, look.height, look.thickness], index * 4);
  color.set(look.color);
  // The sign of the opacity carries the shape: a ring is a rectangle with the roundest corners.
  data.markerColor.set([color.r, color.g, color.b, look.shape === "ring" ? look.opacity : -look.opacity], index * 4);
  data.markerFill[index] = look.fill;
}

export interface GroundMarkers {
  /** Draws `count` markers written by `write` this frame. */
  update(frame: { readonly camera: Camera; readonly exposure: number; readonly count: number }, write: (data: GroundMarkerData) => void): void;
  hide(): void;
  dispose(): void;
}

export function createGroundMarkers(late: LateLayer): GroundMarkers {
  let main: Camera | null = null;
  // The frame's own camera only: drawn straight to the canvas, the layer hangs in the scene that reflections draw too.
  const shown = uniform(1).onRenderUpdate(({ camera }: { camera: Camera }) => (main === null || camera === main ? 1 : 0));
  const light = uniform(1);
  const at: AnyNode = attribute("markerAt", "vec4"), size: AnyNode = attribute("markerSize", "vec4");
  const paint: AnyNode = attribute("markerColor", "vec4"), inside: AnyNode = attribute("markerFill", "float");
  const readable: AnyNode = late.depthReadable;

  /** The box's corner in the marker's own axes. */
  const corner = positionGeometry.mul(vec3(size.x, size.z, size.y)).mul(2).mul(vec3(1, readable, 1));
  const turned = vec3(
    cos(at.w).mul(corner.x).add(sin(at.w).mul(corner.z)),
    corner.y.add(mix(FLAT_LIFT, 0, readable)),
    cos(at.w).mul(corner.z).sub(sin(at.w).mul(corner.x)),
  );
  const material = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: BackSide, fog: false });
  material.name = "ground-markers";
  material.positionNode = Fn(() => {
    const world = at.xyz.add(turned.mul(shown)).toVar();
    return world.add(normalize(cameraPosition.sub(world)).mul(size.z.mul(FLAT_PULL).mul(readable.oneMinus())));
  })();
  const vAt = varying(at.xyz), vTurn = varying(vec2(cos(at.w), sin(at.w))), vSize = varying(size), vPaint = varying(paint), vInside = varying(inside), vCorner = varying(corner);
  material.colorNode = vPaint.xyz.mul(light);
  material.opacityNode = Fn(() => {
    const surface: AnyNode = late.surfacePosition().toVar();
    const slope = abs(normalize(cross(dFdx(surface), dFdy(surface))).y).toVar();
    const offset = surface.sub(vAt).toVar();
    // The surface in the marker's axes; the box's own floor where there is no depth.
    const local = mix(vCorner.xz, vec2(
      vTurn.x.mul(offset.x).sub(vTurn.y.mul(offset.z)),
      vTurn.y.mul(offset.x).add(vTurn.x.mul(offset.z)),
    ), readable).toVar();
    const half = vSize.xy;
    const round = vPaint.w.greaterThan(0).select(min(half.x, half.y), 0).toVar();
    const outside = abs(local).sub(half).add(round).toVar();
    const distance = min(max(outside.x, outside.y), 0).add(length(max(outside, 0))).sub(round).toVar();
    // A pixel on the ground, wider where the eye grazes it.
    const toEye = cameraPosition.sub(surface).toVar();
    const pixel = length(toEye).mul(2).div(cameraProjectionMatrix.element(1).element(1).mul(screenSize.y))
      .div(max(abs(normalize(toEye).y), 0.2)).toVar();
    const cover = clamp(distance.div(pixel).negate().add(0.5), 0, 1).toVar();
    const line = cover.mul(clamp(distance.add(max(vSize.w, pixel.mul(MIN_PIXELS))).div(pixel).add(0.5), 0, 1));
    const reach = smoothstep(vSize.z, vSize.z.mul(0.9), abs(offset.y)).mul(smoothstep(STEEP[0], STEEP[1], slope));
    return max(line, cover.mul(vInside)).mul(abs(vPaint.w)).mul(mix(1, reach, readable));
  })();

  const box = new BoxGeometry(1, 1, 1);
  const mesh = new Mesh(new InstancedBufferGeometry(), material);
  mesh.name = "ground-markers";
  mesh.frustumCulled = false;
  mesh.visible = false;
  mesh.renderOrder = -1;
  mesh.raycast = () => {};
  let capacity = 0;
  let data = groundMarkerData(0);
  const grow = (count: number): void => {
    capacity = Math.max(16, 2 ** Math.ceil(Math.log2(count)));
    data = groundMarkerData(capacity);
    const geometry = new InstancedBufferGeometry();
    geometry.setIndex(box.getIndex());
    geometry.setAttribute("position", box.getAttribute("position"));
    for (const name of NAMES) geometry.setAttribute(name, new InstancedBufferAttribute(data[name], WIDTH[name]).setUsage(DynamicDrawUsage));
    mesh.geometry.dispose();
    mesh.geometry = geometry;
  };
  grow(1);
  late.root.add(mesh);
  return {
    update({ camera, exposure, count }, write) {
      main = camera;
      mesh.visible = count > 0 && late.prepared.has(mesh);
      if (count === 0) return;
      if (count > capacity) grow(count);
      write(data);
      const geometry = mesh.geometry as InstancedBufferGeometry;
      geometry.instanceCount = count;
      for (const name of NAMES) geometry.getAttribute(name).needsUpdate = true;
      light.value = 1 / Math.max(exposure, 1e-3);
    },
    hide() { mesh.visible = false; },
    dispose() {
      mesh.removeFromParent();
      mesh.geometry.dispose();
      box.dispose();
      material.dispose();
    },
  };
}

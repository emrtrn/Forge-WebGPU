// The snow shells of static models read back from the GPU (KAR-04): drawn from above into a float target, a pixel per
// 6.25 cm around each point. A measurement outside the frame loop. World Y of the shell's surface, null where none is drawn.
import {
  Color, FloatType, Mesh, MeshBasicNodeMaterial, NoToneMapping, OrthographicCamera, RenderTarget, RGBAFormat, Scene, type MeshStandardNodeMaterial, type WebGPURenderer,
} from "three/webgpu";
import * as TSL from "three/tsl";
import { SCENE_SOURCE_KEY } from "../../../engine/perf/sceneCost.ts";
import type { RenderHost } from "../../host/renderHost.ts";

const SIDE = 16;

/** `points`: world X, the height to look down from, Z. */
export async function readSnowCaps(host: RenderHost, points: readonly (readonly [number, number, number])[]): Promise<(number | null)[]> {
  const world = host.world, renderer = host.renderer as WebGPURenderer;
  if (!world?.surfaceWeather) return points.map(() => null);
  const material = new MeshBasicNodeMaterial();
  material.positionNode = (world.surfaceWeather.snowCap.material as MeshStandardNodeMaterial).positionNode;
  // Offset, so a covered pixel at the origin differs from a clear one.
  material.colorNode = TSL.vec4(TSL.positionWorld.y.add(10_000), 0, 0, 1);
  material.fog = false;
  const scene = new Scene();
  world.scene.traverse((object) => {
    if (object.userData[SCENE_SOURCE_KEY] !== "snowCaps" || !object.visible) return;
    const mesh = new Mesh((object as Mesh).geometry, material);
    mesh.frustumCulled = false;
    scene.add(mesh);
  });
  const target = new RenderTarget(SIDE, SIDE, { type: FloatType, format: RGBAFormat, depthBuffer: true });
  const clear = renderer.getClearColor(new Color()), alpha = renderer.getClearAlpha();
  const before = { target: renderer.getRenderTarget(), mrt: renderer.getMRT(), tone: renderer.toneMapping };
  const heights: (number | null)[] = [];
  for (const [x, y, z] of points) {
    const camera = new OrthographicCamera(-0.5, 0.5, 0.5, -0.5, 0, 200);
    camera.position.set(x, y, z);
    camera.up.set(0, 0, -1);
    camera.lookAt(x, y - 1, z);
    camera.updateMatrixWorld();
    try {
      renderer.toneMapping = NoToneMapping;
      renderer.setRenderTarget(target);
      renderer.setMRT(null);
      renderer.setClearColor(0x000000, 0);
      renderer.clear();
      renderer.render(scene, camera);
    } finally {
      renderer.setRenderTarget(before.target);
      renderer.setMRT(before.mrt);
      renderer.setClearColor(clear, alpha);
      renderer.toneMapping = before.tone;
    }
    const pixels = (await renderer.readRenderTargetPixelsAsync(target, 0, 0, SIDE, SIDE)) as Float32Array;
    const middle = ((SIDE / 2) * SIDE + SIDE / 2) * 4;
    heights.push(pixels[middle]! > 1 ? pixels[middle]! - 10_000 : null);
  }
  target.dispose();
  material.dispose();
  return heights;
}

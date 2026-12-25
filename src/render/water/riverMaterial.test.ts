import { expect, test } from "vitest";
import { BufferAttribute, Mesh, PerspectiveCamera, PlaneGeometry, Scene, Texture, WebGPURenderer } from "three/webgpu";
import { RiverSurfaceQuery } from "../../engine/water/riverSurface.ts";
import { riverObstacles } from "../../engine/water/riverObstacles.ts";
import { createServices } from "../../core/index.ts";
import { createRiverCurrentMap } from "./riverCurrentMap.ts";
import { createWaterMaterial } from "./waterMaterial.ts";
import { WATER_PLANT_ALPHA } from "./waterPlant.ts";
import { createWaterSceneColor } from "./waterSceneColor.ts";
import { createWaterSceneDepth } from "./waterSceneDepth.ts";

// Exercise both TSL builders without claiming driver compilation or a rendered frame.
test.each([[false, false], [false, true], [true, false], [true, true]] as const)(
  "river with its current and a fall builds its shader graph (forceWebGL=%s, calm=%s)", (forceWebGL, hasCalm) => {
  const renderer = new WebGPURenderer({ forceWebGL, canvas: { width: 1, height: 1 } as HTMLCanvasElement });
  renderer.hasFeature = () => false;
  Object.assign(renderer, { _bindings: { getSharedBindGroup: (group: unknown) => group } });
  const backend = renderer.backend as unknown as {
    capabilities: { getUniformBufferLimit(): number };
    createNodeBuilder(mesh: Mesh, renderer: WebGPURenderer): {
      camera: PerspectiveCamera; scene: Scene; build(): void; fragmentShader: string;
    };
  };
  Object.assign(backend, { renderer });
  if (backend.capabilities) backend.capabilities.getUniformBufferLimit = () => 65536;
  const geometry = new PlaneGeometry();
  if (hasCalm) geometry.setAttribute("waterCalm", new BufferAttribute(new Float32Array(4), 1));
  for (const [name, count] of Object.entries({ waterFlow: 4, waterFoam: 4, waterFall: 4, waterPlunge: 1, waterDepth: 1 })) {
    geometry.setAttribute(name, new BufferAttribute(new Float32Array(4 * count), count));
  }
  const sceneDepth = createWaterSceneDepth(false), color = createWaterSceneColor();
  const ribbon = { positions: [0, 0, 0, 1, 0, 0, 0, 0, 1], indices: [0, 1, 2], bedDepths: [1, 1, 1],
    flowDirections: [1, 0, 1, 0, 1, 0], flowSpeedMultipliers: [1, 1, 1], plunge: [] };
  const current = createRiverCurrentMap({ ribbon, origin: [0, 0, 0], state: new Float32Array(12), flowSpeed: 1.2, bankFoam: 1, obstacleFoam: 1 },
    new RiverSurfaceQuery(ribbon), riverObstacles(createServices()));
  const water = createWaterMaterial({
    appearance: { roughness: 0.2, reflectionMode: "ssr", reflectionStrength: 0.34, foamStrength: 0.75,
      absorptionDistance: 2, shallowColor: "#779a82", deepColor: "#234f4b" },
    sceneColor: color.capture, foamTexture: new Texture(), waveHeight: 0, ssr: { sceneDepth, quality: "medium" },
    falls: { foam: 0.75, breakup: 0.45, strands: 1, plunge: 1 },
    river: { sceneDepth, ripples: new Texture(), normalScale: 1, surfaceStrength: 2, shoreBlendDepth: 0.25,
      opacity: 0.35, bedVisibility: 0.9, refractionStrength: 0.65, flowSpeed: 1.2, waveHeight: 0.015,
      current, foamPattern: new Texture(), hasFalls: true, hasCalm, bankFoam: 1, driftFoam: 1, obstacleFoam: 1, currentMotion: 1 },
  });
  try {
    const builder = backend.createNodeBuilder(new Mesh(geometry, water.material), renderer);
    builder.camera = new PerspectiveCamera();
    builder.scene = new Scene();
    builder.build();
    const shader = builder.fragmentShader;
    expect(shader).not.toMatch(/NaN|undefined/);
    expect(shader.split(String(WATER_PLANT_ALPHA))).toHaveLength(2);
    const samplers = shader.match(forceWebGL ? /uniform (?:\w+ )?sampler\w+/g : /: texture_\w+/g);
    expect(samplers?.length).toBeGreaterThanOrEqual(5);
    expect(samplers?.length).toBeLessThanOrEqual(16);
  } finally {
    geometry.dispose(); water.dispose(); sceneDepth.dispose(); color.dispose(); current.dispose();
  }
});

// Top-down terrain surface cache pass (TGE.2). Derivatives of the local quad
// coordinates give the terrain composite the cache texel's footprint.

import {
  BufferAttribute, DoubleSide, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, NodeMaterial, NoBlending, Vector3,
} from "three/webgpu";
import * as TSLTyped from "three/tsl";
import { TERRAIN_RENDER_LAYERS, TERRAIN_WEIGHT_BLOCKS } from "../../engine/terrain/terrainRenderData.ts";
import type { TerrainMaterialInput } from "./terrain.ts";
import { regionalPaintWeights } from "./terrainRegionalPaint.ts";
import { terrainComposite, terrainLayerWorldNormal, terrainNormalFromXZ, terrainSlotHeight } from "./terrainComposite.ts";
import type { SurfaceQuad } from "../sync/terrainSurfaceLayout.ts";
import { seasonalWeight } from "./terrainSeason.ts";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const TSL = TSLTyped as unknown as Record<string, any>;
const { attribute, clamp, floor, int, mix, mrt, positionGeometry, sqrt, texture, uniform, varying, vec3, vec4 } = TSL;

export const SURFACE_COLOR = "surfaceColor";
export const SURFACE_GROUND = "surfaceGround";

export type TerrainSurfaceInput = Pick<TerrainMaterialInput, "heights" | "normals" | "weights" | "spacing" | "tileVertices" | "layers" | "layerTextures" | "regionalPaint" | "roadLayer" | "season">;

export function createSurfaceBatch(input?: TerrainSurfaceInput, seasonSlot = 0) {
  const resolution = uniform(1);
  const origin = uniform(new Vector3());
  const material = new NodeMaterial();
  material.name = input ? "terrain-surface-tile" : "terrain-surface-clear";
  material.depthTest = material.depthWrite = material.fog = material.toneMapped = false;
  material.blending = NoBlending;
  material.side = DoubleSide;
  const uv = positionGeometry.xy;
  const rect = attribute("surfaceTexels", "vec4");
  const pixel = mix(rect.xy, rect.zw, uv);
  // WebGPU viewport Y is down. The same row is used by textureLoad and readback.
  material.vertexNode = vec4(pixel.x.div(resolution).sub(1), pixel.y.mul(-2).div(resolution).add(1), 0, 1);
  if (input) {
    const localRect = attribute("surfaceLocal", "vec4");
    const local = varying(mix(localRect.xy, localRect.zw, uv));
    const tile = varying(attribute("surfaceTile", "vec3"));
    const slot = int(floor(tile.z.add(0.5)));
    const grid = local.sub(tile.xy).div(input.spacing);
    const tileUv = grid.add(0.5).div(input.tileVertices);
    const weightSlice = slot.mul(TERRAIN_WEIGHT_BLOCKS);
    const w0 = texture(input.weights, tileUv).depth(weightSlice);
    const w1 = texture(input.weights, tileUv).depth(weightSlice.add(1));
    const base = terrainNormalFromXZ(texture(input.normals, tileUv).depth(slot).rg);
    // Omitting the far copy is the near (zero mix) case.
    const world = local.add(origin.xz);
    const paint = input.regionalPaint ? regionalPaintWeights(input.regionalPaint, world, w0, w1) : null;
    const composite = terrainComposite(
      input.layers.slice(0, TERRAIN_RENDER_LAYERS), input.layerTextures, local, world, paint?.w0 ?? w0, paint?.w1 ?? w1,
      undefined, undefined, undefined, input.roadLayer,
    );
    const { albedo, roughness, normalSum, painted } = composite;
    const normal = input.layerTextures.normals ? terrainLayerWorldNormal(base, normalSum, painted) : base;
    // RGBA32F. Zero is clear. Each terrain owns [1 + 2i, 2 + 2i] for its seasonal paint share.
    const alpha = seasonalWeight(input.season, composite).add(uniform(1 + 2 * seasonSlot));
    const height = terrainSlotHeight(input.heights, grid, slot, input.tileVertices).add(origin.y);
    material.fragmentNode = mrt({
      [SURFACE_COLOR]: vec4(sqrt(clamp(albedo, vec3(0), vec3(1))), roughness),
      [SURFACE_GROUND]: vec4(height, normal.xz, alpha),
    });
  } else {
    material.fragmentNode = mrt({ [SURFACE_COLOR]: vec4(0), [SURFACE_GROUND]: vec4(0) });
  }

  const mesh = new Mesh(new InstancedBufferGeometry(), material);
  mesh.frustumCulled = false;
  mesh.visible = false;
  let capacity = 0;
  let texels: InstancedBufferAttribute, local: InstancedBufferAttribute, tile: InstancedBufferAttribute;
  return {
    mesh,
    update(quads: readonly SurfaceQuad[], size: number, worldOrigin?: Vector3) {
      mesh.visible = quads.length > 0;
      if (!mesh.visible) return;
      if (quads.length > capacity) {
        capacity = 2 ** Math.ceil(Math.log2(quads.length));
        const geometry = new InstancedBufferGeometry();
        geometry.setAttribute("position", new BufferAttribute(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 1, 0]), 3));
        geometry.setIndex([0, 1, 2, 2, 1, 3]);
        texels = new InstancedBufferAttribute(new Float32Array(capacity * 4), 4);
        local = new InstancedBufferAttribute(new Float32Array(capacity * 4), 4);
        tile = new InstancedBufferAttribute(new Float32Array(capacity * 3), 3);
        geometry.setAttribute("surfaceTexels", texels);
        geometry.setAttribute("surfaceLocal", local);
        geometry.setAttribute("surfaceTile", tile);
        mesh.geometry.dispose();
        mesh.geometry = geometry;
      }
      resolution.value = size;
      if (worldOrigin) origin.value.copy(worldOrigin);
      quads.forEach((quad, i) => {
        const { texels: t, local: p } = quad;
        texels.setXYZW(i, t.minX, t.minZ, t.maxX, t.maxZ);
        local.setXYZW(i, p.minX, p.minZ, p.maxX, p.maxZ);
        tile.setXYZ(i, quad.tileX, quad.tileZ, quad.slot);
      });
      texels.needsUpdate = local.needsUpdate = tile.needsUpdate = true;
      mesh.geometry.instanceCount = quads.length;
    },
    dispose() {
      mesh.removeFromParent();
      mesh.geometry.dispose();
      material.dispose();
    },
  };
}

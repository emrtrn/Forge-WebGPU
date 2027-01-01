// Runtime tracks drawn into the terrain (plan phase 8b, INV-G15; decision
// F8-B). The GPU half of Forge WebGL's TerrainDeformationTexture and its GLSL
// (engine/render-three/terrain/terrainDeformation.ts @ forge-webgl-final,
// 04b5fb23) in TSL; the packing, window and the CPU mirrors of the shader
// functions are the engine's (engine/terrain/terrainTrackTexels.ts).
//
// One TerrainTracks per render world, shared by its terrains: each frame it
// follows the World's deformation service (attach on a new field, detach
// without one) and sends the changed texels. Native WebGPU copies each dirty
// rectangle from a small staging texture (`copyTextureToTexture`, the partial
// path Forge's spike measured); the WebGL2 fallback re-uploads the texture.
//
// The terrain material compiles it in where a paint layer takes tracks or
// the world can accumulate snow. Every vertex pass (lit, shadow, probe) dents
// the surface and lifts an uneven berm, in weather snow too; the lit pass tilts the normal by the
// displacement's gradient, tints the disturbed ground by its layers' profiles,
// darkens it with depth and lowers its roughness, and darkens the wet tyre
// prints. Wet rut floors also take an animated reflective film.

import * as THREE from "three/webgpu";
import * as TSLTyped from "three/tsl";
import type { DeckTracks, TerrainDeformationService } from "../../engine/terrain/terrainDeformation.ts";
import type { TerrainLayerInput } from "../resources/terrains.ts";
import { SNOW_BERM_DEPTH_SHARE, SNOW_RUT_DEPTH_SHARE } from "../../engine/environment/terrainSnow.ts";
import { createTerrainRutWater } from "./terrainRutWater.ts";
import { trackBroken, trackLumps, trackWander } from "./trackCrumble.ts";
import { trackTread } from "./trackTread.ts";
import { valueNoiseNode } from "./waterRipples.ts";
import {
  TerrainTrackTexels,
  TERRAIN_DEFORMATION_BERM,
  TERRAIN_DEFORMATION_BERM_LENGTH,
  TERRAIN_DEFORMATION_BERM_MAX,
  TERRAIN_DEFORMATION_BERM_RADIUS,
  TERRAIN_DEFORMATION_BERM_SHARE,
  TERRAIN_DEFORMATION_DEPTH_RANGE,
  TERRAIN_DEFORMATION_EDGE_FADE,
  type TerrainTrackUpload,
} from "../../engine/terrain/terrainTrackTexels.ts";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyNode = any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const TSL = TSLTyped as unknown as Record<string, any>;
const { Fn, If, clamp, float, floor, ivec2, max, min, mix, select, smoothstep, texture, textureLoad, uniform, vec2, vec4 } = TSL;

/** A paint layer's track look, from its physical material's soft profile. */
export interface TerrainLayerTracks {
  /** Disturbed ground colour (linear RGB 0..1) and how far it replaces the layer's. */
  readonly tint: readonly [number, number, number];
  readonly tintStrength: number;
  /** How much a disturbed track's roughness drops (0..1). */
  readonly wetness: number;
}

interface SnowTrackSlope {
  /** The vertex stage's snow berm, interpolated. */
  readonly berm: AnyNode;
  readonly blend: AnyNode;
  readonly blendGradient: AnyNode;
  readonly limit: AnyNode;
  readonly limitGradient: AnyNode;
}

/** Track wetness (roughness drop) a fully wet tyre print lends a disturbed track; it never adds puddles. */
const TRAIL_TRACK_WETNESS = 0.7;
/** Staging textures are this size or a power of two above it. */
const STAGING_MIN = 16;

export class TerrainTracks {
  readonly texels = new TerrainTrackTexels();
  /** World X/Z of the window's min corner, window size, cell size (m). */
  readonly window = uniform(new THREE.Vector4(0, 0, 1, 1));
  readonly active = uniform(0);
  readonly snowCover = uniform(0);
  readonly rutWater = createTerrainRutWater();
  /** Two layers in one binding (a terrain is near the sampled texture limit): the tracks, and the tyres' tread. */
  private texture: THREE.DataArrayTexture;
  /** Every sampling node made, so a resized texture reaches them all. */
  private readonly nodes = new Set<{ value: THREE.Texture }>();
  private readonly staging = new Map<string, THREE.DataTexture>();
  private readonly box = new THREE.Box2();
  private readonly at = new THREE.Vector3();

  constructor() {
    this.texture = this.createLayers(new Uint8Array(8), 1);
  }

  /**
   * Follows the World's track field: attaches a new one (a full upload),
   * detaches when it is gone, else packs and sends its changed texels.
   * `renderer`: the native WebGPU renderer for partial copies; absent, the
   * texture is uploaded whole when anything changed.
   */
  sync(service: TerrainDeformationService | undefined, dt: number, renderer?: THREE.WebGPURenderer): void {
    this.snowCover.value = service?.snowCoverDepth() ?? 0;
    this.rutWater.update(dt, service?.rutRipples() ?? []);
    this.syncField(service, undefined, renderer);
  }

  /** A deck uses just the snow and tread channels, never the soil or wet trail. */
  syncDeck(deck: DeckTracks | undefined, renderer?: THREE.WebGPURenderer): void {
    this.syncField(undefined, deck, renderer);
  }

  private syncField(service: TerrainDeformationService | undefined, deck: DeckTracks | undefined, renderer?: THREE.WebGPURenderer): void {
    const field = deck?.field ?? service?.field() ?? null;
    if (field !== this.texels.attached()) {
      if (!field) {
        this.texels.detach();
        this.active.value = 0;
        return;
      }
      if (deck) {
        field.takeDirty();
        this.texels.attach(field, null, field, deck.tread);
      } else {
        service!.takeDirty();
        this.texels.attach(field, service!.trail(), service!.snowField(), service!.tread());
      }
      const size = this.texels.size;
      if ((this.texture.image as { width: number }).width !== size) {
        this.texture.dispose();
        this.texture = this.createLayers(this.texels.layers!, size);
        for (const node of this.nodes) node.value = this.texture;
      } else {
        this.texture.clearLayerUpdates();
        this.texture.needsUpdate = true;
      }
    } else if (field) {
      const uploads = this.texels.update(deck ? field.takeDirty() : service!.takeDirty());
      if (uploads.length > 0) this.upload(uploads, 0, renderer);
      const treads = this.texels.updateTread();
      if (treads.length > 0) this.upload(treads, 1, renderer);
    }
    const window = this.texels.window();
    if (window) {
      (this.window.value as THREE.Vector4).set(window.minX, window.minZ, window.size, this.texels.cellSize);
      this.active.value = 1;
    }
  }

  dispose(): void {
    this.texels.detach();
    this.texture.dispose();
    for (const staging of this.staging.values()) staging.dispose();
    this.staging.clear();
    this.nodes.clear();
  }

  /** Texels at `uv` (world / window size), level 0: valid in any control flow. */
  sample(uv: AnyNode): AnyNode {
    const node = texture(this.texture, uv).depth(0).level(0);
    this.nodes.add(node);
    return node;
  }

  /** The tread texel of a world cell (terrainTread.ts). */
  private treadAt(cell: AnyNode): AnyNode {
    const size = this.window.z.div(this.window.w).round();
    const node = textureLoad(this.texture, ivec2(cell.sub(floor(cell.div(size)).mul(size)))).depth(1);
    this.nodes.add(node);
    return node;
  }

  /** Edge fade at world X/Z: 1 inside, smoothly 0 on and past the window's edge (terrainDeformationFade). */
  fade(world: AnyNode): AnyNode {
    const t = world.sub(this.window.xy).div(this.window.z);
    const inside = t.x.greaterThanEqual(0).and(t.y.greaterThanEqual(0)).and(t.x.lessThanEqual(1)).and(t.y.lessThanEqual(1));
    const edge = smoothstep(0, TERRAIN_DEFORMATION_EDGE_FADE, t).mul(float(1).sub(smoothstep(1 - TERRAIN_DEFORMATION_EDGE_FADE, 1, t)));
    return select(inside, edge.x.mul(edge.y), float(0));
  }

  /** Faded track depth (m) at world X/Z (terrainDeformationDepthAt). */
  depthAt(world: AnyNode): AnyNode {
    return this.sample(world.div(this.window.z)).r.mul(TERRAIN_DEFORMATION_DEPTH_RANGE).mul(this.fade(world));
  }

  /** How much of the pushed-out ground lies at world X/Z (terrainBermShare). */
  bermShare(world: AnyNode): AnyNode {
    const [least, most] = TERRAIN_DEFORMATION_BERM_SHARE;
    return valueNoiseNode(world.div(TERRAIN_DEFORMATION_BERM_LENGTH)).mul(most - least).add(least);
  }

  /**
   * vec4(soil height change, soil berm, snow track depth, snow berm) at world X/Z (terrainDeformationDisplacement);
   * 0 while inactive. Weather snow shares the texture and its reads, in its own channel.
   */
  displacement(world: AnyNode, share: AnyNode): AnyNode {
    const r = TERRAIN_DEFORMATION_BERM_RADIUS;
    const both = (at: AnyNode): AnyNode => this.sample(at.div(this.window.z)).ra.mul(this.fade(at).mul(TERRAIN_DEFORMATION_DEPTH_RANGE));
    const depth = both(world);
    const ring = both(world.add(vec2(r, 0))).add(both(world.sub(vec2(r, 0))))
      .add(both(world.add(vec2(0, r)))).add(both(world.sub(vec2(0, r)))).mul(0.25);
    const berm = min(vec2(TERRAIN_DEFORMATION_BERM_MAX), max(ring.sub(depth), 0).mul(share.mul(TERRAIN_DEFORMATION_BERM))).mul(this.fade(world));
    return select(this.active.greaterThan(0.5), vec4(berm.x.sub(depth.x), berm.x, depth.y, berm.y), vec4(0));
  }

  /**
   * The lit pass at world X/Z: depth (m), disturbance and wet print (0..1),
   * faded, and the displacement's gradient along world X/Z (computed only on
   * touched ground; `berm` is the vertex stage's, interpolated). The edge wanders and breaks into lumps
   * (trackCrumble.ts), and the tyre's lugs mark its floor (trackTread.ts); `lumps` is their shade,
   * `level` the up component of the track's normal without the lugs: water covers those.
   */
  surface(world: AnyNode, berm: AnyNode, snow: SnowTrackSlope): { depth: AnyNode; disturbance: AnyNode; wet: AnyNode; gradient: AnyNode; touched: AnyNode; snowRut: AnyNode; lumps: AnyNode; level: AnyNode } {
    // The pixel on the ground, before any branch.
    const pixel = max(TSL.length(TSL.dFdx(world)), TSL.length(TSL.dFdy(world))).toVar();
    const live = this.active.greaterThan(0.5);
    // Only a track and its rim wander: the rim is wider than the edge ever moves.
    const at = Fn(() => {
      const here = this.sample(world.div(this.window.z)), result = world.toVar();
      const marked = max(max(here.r, here.g), max(here.b, here.a)).add(berm).add(snow.berm);
      If(live.and(marked.greaterThan(0)), () => { result.assign(trackWander(world)); });
      return result;
    })().toVar();
    const c = this.sample(at.div(this.window.z)).toVar();
    const fade = select(live, this.fade(world), float(0));
    const depth = c.r.mul(TERRAIN_DEFORMATION_DEPTH_RANGE).mul(fade);
    const disturbance = c.g.mul(fade);
    const wet = c.b.mul(fade);
    const baseTouched = live.and(c.r.greaterThan(0).or(c.g.greaterThan(0)).or(berm.greaterThan(0)));
    const snowTouched = live.and(snow.blend.greaterThan(0)).and(c.a.greaterThan(0).or(snow.berm.greaterThan(0)));
    const relief = Fn(() => {
      const result = vec2(0, 0).toVar(), shade = float(1).toVar(), level = float(1).toVar();
      const step = this.window.w;
      const dx = vec2(step, 0), dz = vec2(0, step);
      // Derivatives of the interpolated cover must be evaluated before the per-pixel branches.
      const blendGradient = snow.blendGradient.toVar();
      const limitGradient = snow.limitGradient.toVar();
      If(baseTouched.or(snowTouched), () => {
        // The same height function as every vertex pass, including the berm and
        // window fade: no triangle-constant derivatives of interpolated rim heights.
        const share = this.bermShare(at).toVar();
        const right = this.displacement(at.add(dx), share).toVar(), left = this.displacement(at.sub(dx), share).toVar();
        const far = this.displacement(at.add(dz), share).toVar(), near = this.displacement(at.sub(dz), share).toVar();
        result.assign(vec2(right.x.sub(left.x), far.x.sub(near.x)).div(step.mul(2)));
        const rim = berm.toVar();
        If(snow.blend.greaterThan(0), () => {
          // CPU twin: terrainSnowTrackOffset applies the same snow rut and berm limits.
          const height = (read: AnyNode, limitChange: AnyNode): AnyNode => {
            const limit = max(snow.limit.add(limitChange), 0);
            return min(read.w, limit.mul(SNOW_BERM_DEPTH_SHARE / SNOW_RUT_DEPTH_SHARE)).sub(min(read.z, limit));
          };
          const limitX = limitGradient.x.mul(step), limitZ = limitGradient.y.mul(step);
          const deltaX = height(right, limitX).sub(height(left, limitX.negate()));
          const deltaZ = height(far, limitZ).sub(height(near, limitZ.negate()));
          result.assign(mix(result, vec2(deltaX, deltaZ).div(step.mul(2)), snow.blend));
          If(snow.blend.lessThan(1), () => {
            // The blend also contributes a slope where snow covers older soil ruts.
            const snowDepth = min(c.a.mul(TERRAIN_DEFORMATION_DEPTH_RANGE).mul(fade), snow.limit);
            result.subAssign(blendGradient.mul(snowDepth.add(berm).sub(depth)));
          });
          rim.addAssign(snow.berm.mul(snow.blend));
        });
        const broken = trackBroken(result, rim).toVar();
        const lumps = trackLumps(world, broken, pixel, snow.blend).toVar();
        const pressed = mix(depth, min(c.a.mul(TERRAIN_DEFORMATION_DEPTH_RANGE).mul(fade), max(snow.limit, 0)), snow.blend).toVar();
        const tread = trackTread(world, step, (at: AnyNode) => this.treadAt(at), pressed, pixel, broken, snow.blend);
        result.addAssign(lumps.xy);
        level.assign(TSL.inverseSqrt(TSL.dot(result, result).add(1)));
        result.addAssign(tread.xy);
        shade.assign(lumps.z.mul(tread.z));
      });
      return vec4(result, shade, level);
    })().toVar();
    return { depth, disturbance, wet, gradient: relief.xy, lumps: relief.z, level: relief.w, touched: baseTouched.or(snowTouched),
      snowRut: min(c.a.mul(TERRAIN_DEFORMATION_DEPTH_RANGE).mul(fade), max(snow.limit, 0)).mul(snow.blend) };
  }

  /**
   * The lit look: `albedo` and `roughness` with the tracks' tint, depth
   * darkening, profile wetness and wet prints. `weights(i)` is paint layer
   * `i`'s weight, `total` their sum; layers without a profile tint nothing.
   */
  shade(
    surface: ReturnType<TerrainTracks["surface"]>,
    layers: readonly TerrainLayerInput[],
    weights: (i: number) => AnyNode,
    total: AnyNode,
    wetFilm: AnyNode,
    albedo: AnyNode,
    roughness: AnyNode,
  ): { albedo: AnyNode; roughness: AnyNode; profileWet: AnyNode } {
    let tint: AnyNode = vec4(0, 0, 0, 0);
    let wetSum: AnyNode = float(0);
    const accumulate = (profile: TerrainLayerTracks | null | undefined, weight: AnyNode) => {
      if (!profile) return;
      tint = tint.add(vec4(profile.tint[0], profile.tint[1], profile.tint[2], profile.tintStrength).mul(weight));
      wetSum = wetSum.add(weight.mul(profile.wetness));
    };
    layers.forEach(({ tracks, wetTracks, weather }, i) => {
      const weight = weights(i);
      if (wetTracks === undefined) {
        accumulate(tracks, weight);
        return;
      }
      const soaked = wetFilm.mul(weather?.wetting ?? 1);
      accumulate(tracks, weight.mul(float(1).sub(soaked)));
      accumulate(wetTracks, weight.mul(soaked));
    });
    const weightSum = max(total, 0.0001);
    const { depth, disturbance, wet } = surface;
    tint = tint.div(weightSum);
    // A profile's tint is its dry disturbed look; under a wet print the track keeps the layer's albedo and turns wet.
    const strength = tint.a.mul(float(1).sub(wet));
    let color = mix(albedo, tint.rgb, clamp(strength.mul(disturbance), 0, 1));
    color = color.mul(float(1).sub(clamp(depth.div(TERRAIN_DEFORMATION_DEPTH_RANGE), 0, 1).mul(0.3)));
    const profileWet = clamp(wetSum.div(weightSum).mul(disturbance), 0, 1);
    const wetness = max(profileWet, wet.mul(disturbance).mul(TRAIL_TRACK_WETNESS));
    // Wet tyre prints darken the ground the way a Lake shore does.
    color = color.mul(mix(float(1), float(0.62), wet));
    let rough = max(roughness.mul(float(1).sub(wetness.mul(0.45))), smoothstep(0, 0.5, wetness).mul(0.32));
    rough = mix(rough, min(rough, 0.32), wet);
    const touched = disturbance.greaterThan(0).or(wet.greaterThan(0)).or(depth.greaterThan(0));
    // The lumps reach past the disturbed ground, onto the rim.
    return { albedo: select(touched, color, albedo).mul(surface.lumps), roughness: select(touched, rough, roughness), profileWet };
  }

  /** Sends `uploads`: texel rectangles of one layer. */
  private upload(uploads: readonly TerrainTrackUpload[], layer: 0 | 1, renderer?: THREE.WebGPURenderer): void {
    if (!renderer) {
      this.texture.addLayerUpdate(layer);
      this.texture.needsUpdate = true;
      return;
    }
    const size = this.texels.size, data = this.texels.layers!.subarray(layer * size * size * 4);
    for (const rect of uploads) {
      const width = Math.max(STAGING_MIN, 2 ** Math.ceil(Math.log2(rect.width)));
      const height = Math.max(STAGING_MIN, 2 ** Math.ceil(Math.log2(rect.height)));
      const key = `${width}x${height}`;
      let staging = this.staging.get(key);
      if (!staging) {
        staging = this.createStaging(width, height);
        staging.name = `terrain-tracks-staging-${key}`;
        this.staging.set(key, staging);
      }
      const target = staging.image.data as Uint8Array;
      for (let row = 0; row < rect.height; row += 1) {
        const start = ((rect.y + row) * size + rect.x) * 4;
        target.set(data.subarray(start, start + rect.width * 4), row * width * 4);
      }
      staging.needsUpdate = true;
      this.box.min.set(0, 0);
      this.box.max.set(rect.width, rect.height);
      this.at.set(rect.x, rect.y, layer);
      renderer.copyTextureToTexture(staging, this.texture, this.box, this.at);
    }
  }

  private createLayers(data: Uint8Array, size: number): THREE.DataArrayTexture {
    const texture = new THREE.DataArrayTexture(data as Uint8Array<ArrayBuffer>, size, size, 2);
    texture.name = "terrain-tracks";
    return this.setUp(texture);
  }

  private createStaging(width: number, height: number): THREE.DataTexture {
    return this.setUp(new THREE.DataTexture(new Uint8Array(width * height * 4), width, height, THREE.RGBAFormat, THREE.UnsignedByteType));
  }

  private setUp<T extends THREE.Texture>(texture: T): T {
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
    texture.minFilter = texture.magFilter = THREE.LinearFilter;
    texture.generateMipmaps = false;
    texture.flipY = false;
    texture.needsUpdate = true;
    return texture;
  }
}

import { Color, DoubleSide, LinearMipmapLinearFilter, MeshPhysicalNodeMaterial, RepeatWrapping, TextureLoader, Vector4, type Material, type Node, type Texture } from "three/webgpu";
import * as TSL from "three/tsl";
import { createWaterRipples, hash12Node, type WaterRippleInput } from "../materials/waterRipples.ts";
import type { PuddleReflection } from "../materials/puddle.ts";
import { WET_GROUND_ROUGHNESS } from "../materials/waterLighting.ts";
import { setGroundFilm } from "../pipeline/groundFilm.ts";
import { planarReflectionUv } from "../materials/planarUv.ts";
import type { OceanCascadeTexture } from "./oceanSimulation.ts";
import type { createOceanDepth } from "./oceanDepth.ts";
import type { OceanWaves } from "../../engine/water/oceanSpectrum.ts";
import { OCEAN_FILM_BLEND_DEPTH } from "../../engine/water/shoreSwash.ts";
import { createOceanSurf } from "./oceanSurf.ts";
import { LAKE_MAX_RIPPLES, type LakeRipple } from "../../engine/water/lakeInteraction.ts";
import { lakeWaveTime } from "../../engine/water/lakeWaves.ts";
import { waterColumn, waterPlanarColor } from "./inlandWater.ts";
import { createLakeRipples, createLakeWaveNodes, type LakeMaterialOptions } from "./lakeMaterial.ts";
import { DiffuseEnvironmentNode, lakeIceLook } from "./lakeIce.ts";
import { swashWater, type ShoreMotion } from "./shoreSwash.ts";
import { ScreenReflectionEnvironmentNode, waterScreenReflection, type WaterSsrQuality } from "./waterSsr.ts";
import type { createWaterSceneColor } from "./waterSceneColor.ts";
import { isWaterPlant } from "./waterPlant.ts";
import { riverBankEdge } from "./riverBankEdge.ts";
import { createRiverFallNodes, type RiverFallLook } from "./riverFall.ts";
import { createRiverNodes, type RiverMaterialOptions } from "./riverMaterial.ts";
import { oceanRefraction, type createWaterSceneDepth } from "./waterSceneDepth.ts";
import foamUrl from "./water-foam.png?url";

/** Forge WebGL's procedural, repeating foam texture (tools/bake-water-foam.mjs). */
export function loadWaterFoamTexture(): Texture {
  const foam = new TextureLoader().load(foamUrl);
  foam.name = "water foam material";
  foam.wrapS = foam.wrapT = RepeatWrapping;
  foam.minFilter = LinearMipmapLinearFilter;
  return foam;
}

// TSL does not retain the overloaded result types of mixed vector/scalar expressions.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type ShaderNode = any;
const { abs, attribute, cameraPosition, cameraViewMatrix, clamp, cos, dot, exp, float, floor, Fn, fract, length, max, mix,
  modelWorldMatrix, normalView, normalize, positionGeometry, positionView, positionViewDirection, positionWorld, pow,
  screenUV, sin, smoothstep, texture, vec2, vec3, vec4, uniform, varying } = TSL;
const OceanDisplacement = TSL.struct({ displacement: "vec3", surfSlope: "vec2" });

function createWheelRipples(ocean: boolean) {
  const rings = Array.from({ length: LAKE_MAX_RIPPLES }, () => new Vector4());
  const ringArray = TSL.uniformArray(rings, "vec4");
  const count = uniform(0, "uint");
  const params = uniform(new Vector4(0, 1, 1, 1));
  const wavelength = uniform(1);
  const bounds = ocean ? uniform(new Vector4()) : null;
  const slope = Fn(([xz]: ShaderNode[]) => {
    const result = vec2(0).toVar();
    const footprint = max(length(TSL.dFdx(xz)), length(TSL.dFdy(xz)));
    const resolved = float(1).sub(smoothstep(wavelength.mul(.22), wavelength, footprint));
    const accumulate = () => {
      TSL.Loop({ start: TSL.uint(0), end: count, type: "uint", condition: "<" }, ({ i }) => {
        const ring: ShaderNode = ringArray.element(i);
        const delta = xz.sub(ring.xy).toVar();
        const distance = length(delta).toVar();
        const band = distance.sub(ring.z.mul(params.y).add(.15));
        const spread = band.div(params.z);
        const ageFade = max(0, float(1).sub(ring.z.div(params.w)));
        const envelope = exp(spread.mul(spread).negate()).mul(smoothstep(0, .06, ring.z)).mul(ageFade.mul(ageFade));
        const gradient = cos(band.mul(2 * Math.PI).div(wavelength)).mul(envelope).mul(ring.w).mul(1.6);
        result.addAssign(delta.div(max(distance, .001)).mul(gradient));
      });
    };
    if (bounds) {
      // Ocean fills the horizon; only shade the neighbourhood of live wheel rings.
      const inside = xz.x.greaterThanEqual(bounds.x).and(xz.x.lessThanEqual(bounds.z))
        .and(xz.y.greaterThanEqual(bounds.y)).and(xz.y.lessThanEqual(bounds.w));
      TSL.If(inside, accumulate);
    } else accumulate();
    return result.mul(resolved).mul(params.x);
  });
  return {
    slope,
    set(ripples: readonly LakeRipple[], settings: { strength: number; speed: number; width: number; lifetime: number; wavelength: number }) {
      count.value = Math.min(ripples.length, rings.length);
      if (count.value === 0) return;
      params.value.set(settings.strength, settings.speed, settings.width, settings.lifetime);
      wavelength.value = settings.wavelength;
      const extent = bounds?.value.set(Infinity, Infinity, -Infinity, -Infinity);
      for (let i = 0; i < count.value; i++) {
        const ring = ripples[i]!;
        rings[i]!.set(ring.x, ring.z, ring.age, ring.strength);
        if (extent) {
          const radius = ring.age * settings.speed + 0.15 + settings.width * 4;
          extent.set(Math.min(extent.x, ring.x - radius), Math.min(extent.y, ring.z - radius),
            Math.max(extent.z, ring.x + radius), Math.max(extent.w, ring.z + radius));
        }
      }
    },
  };
}

interface WaterMaterialOptions {
  readonly appearance: {
    readonly shallowColor: string;
    readonly deepColor: string;
    readonly absorptionDistance: number;
    readonly foamStrength: number;
    readonly roughness: number;
    readonly reflectionMode: "off" | "environment" | "planar" | "ssr";
    readonly reflectionStrength: number;
  };
  readonly ocean?: ReturnType<typeof createOceanDepth>;
  readonly oceanWaves?: OceanWaves;
  readonly oceanSun?: Node<"vec3">;
  readonly oceanSceneDepth?: ReturnType<typeof createWaterSceneDepth>;
  readonly sceneColor: ReturnType<typeof createWaterSceneColor>["capture"];
  readonly lake?: LakeMaterialOptions;
  readonly river?: RiverMaterialOptions;
  readonly cascades?: readonly OceanCascadeTexture[];
  /** The ocean's, where its spectrum does not run. */
  readonly waveHeight: number;
  /** Set for a lake or river that reflects the screen (waterSsr.ts). */
  readonly ssr?: { readonly sceneDepth: ReturnType<typeof createWaterSceneDepth>; readonly quality: WaterSsrQuality };
  /** Set only for a river whose ribbon has falls: its geometry then carries `waterFall` and `waterPlunge`. */
  readonly falls?: RiverFallLook;
  readonly foamTexture: Texture;
  readonly sheltered?: (position: Node<"vec3">) => Node<"float">;
  /** The lake's or ocean's shore motion (PLE-11): its clock, the shore wave and the foam's open-water direction. */
  readonly shore?: ShoreMotion;
}

/** The ice's scattered light as a lit albedo: about the open water's own brightness under a noon sky. */
const ICE_SCATTER = 0.2;
/** A river's: a pool in the shade of trees keeps its colour. */
const RIVER_SCATTER = 0.45;
const FOAM_WHITE = vec3(0.86, 0.94, 0.93);
/** Water full of bubbles. */
const FOAM_CLOUD = vec3(0.33, 0.52, 0.5);

/** What a variant needs of a water material: typed apart, so the factory can build its own (`variant`). */
interface WaterVariantSource { readonly material: Material; setReflection(next: PuddleReflection | null): void; dispose(): void }
const buildVariant = (options: WaterMaterialOptions): WaterVariantSource => createWaterMaterial(options);

export function createWaterMaterial(options: WaterMaterialOptions) {
  const { appearance, lake, river, ocean, sheltered, shore: motion } = options;
  const cascades = options.cascades ?? [];
  const shallow = uniform(new Color(appearance.shallowColor));
  const deep = uniform(new Color(appearance.deepColor));
  const absorption = uniform(appearance.absorptionDistance);
  const foamStrength = uniform(appearance.foamStrength);
  const roughness = uniform(appearance.roughness);
  const reflectionStrength = uniform(appearance.reflectionStrength);
  const time = uniform(0);
  const waveTime = lake ? motion?.time ?? uniform(0) : null;
  const shoreClock = motion?.time ?? time;
  const ripple = createWaterRipples();
  const wheelRipples = lake || ocean ? createWheelRipples(Boolean(ocean)) : null;
  const tracks = Array.from({ length: 12 }, () => new Vector4());
  const trackArray = TSL.uniformArray(tracks, "vec4");
  const trackCount = uniform(0, "uint");
  const wheelEffect = Fn(() => {
    const result = vec3(0).toVar();
    if (!ocean) TSL.Loop({ start: TSL.uint(0), end: trackCount, type: "uint", condition: "<" }, ({ i }) => {
      const mark: ShaderNode = trackArray.element(i);
      const delta = meanPosition.xz.sub(mark.xy).toVar();
      const radius = length(delta).toVar();
      const distanceToRing = radius.sub(mark.z.mul(1.2)).toVar();
      const profile: ShaderNode = exp(distanceToRing.mul(distanceToRing).mul(-8)).mul(exp(mark.z.mul(-1.8))).mul(mark.w);
      const slope = delta.div(max(radius, 0.001)).mul(sin(distanceToRing.mul(16))).mul(profile.mul(0.16));
      result.addAssign(vec3(slope.x, slope.y, profile.mul(0.55)));
    });
    return result;
  })();

  const world = modelWorldMatrix.mul(vec4(positionGeometry, 1)).xyz;
  const meanPosition = varying(world, "waterMeanPosition");
  const surf = ocean && options.oceanWaves && motion?.settings.enabled ? createOceanSurf(options.oceanWaves) : null;
  const surfSlope = surf ? TSL.varyingProperty("vec2", "waterSurfSlope") : null;
  const lakeWaves = lake ? createLakeWaveNodes(lake.waves, waveTime, lake.iceState) : null;
  const current = river ? createRiverNodes(river, options.foamTexture, meanPosition.xz) : null;
  const fall = options.falls ? createRiverFallNodes(options.falls, options.foamTexture, meanPosition, time) : null;
  const depthOf = (at: ShaderNode): ShaderNode => ocean ? ocean.depthAndWet(at.xz) : vec2(attribute("waterDepth", "float"), 1);
  const wavePhase = (at: ShaderNode, rate: number) => at.x.mul(rate).add(at.z.mul(rate * 0.67)).sub(time.mul(1.5));
  const analyticHeight = (at: ShaderNode) => sin(wavePhase(at, 2.3)).add(sin(wavePhase(at.zxy, 1.1).add(1.7)).mul(0.43)).mul(options.waveHeight);

  // Sample the same world-space phase at every LOD. On ring seams, the fine
  // edge interpolates exactly the adjoining coarse ring's displaced vertices.
  const wave = (xz: ShaderNode, step: ShaderNode): ShaderNode => {
    let displacement: ShaderNode = vec3(0);
    for (const cascade of cascades) {
      const scale = float(1).sub(smoothstep(cascade.length / 70, cascade.length / 16, step));
      displacement = displacement.add(texture(cascade.displacement, xz.div(cascade.length)).level(float(0)).xyz.mul(scale));
    }
    return displacement;
  };
  const oceanWave: ShaderNode = Fn(([at, cell]: ShaderNode[]) => {
    const sample = (surf ? ocean!.bedSample(at.xz) : depthOf(at)).toVar();
    const depth = sample.x;
    const taper = smoothstep(0, 4, depth);
    const shoreWave = vec3(0).toVar();
    if (surf) TSL.If(depth.greaterThan(0).and(depth.lessThan(6)).and(sample.y.greaterThan(0.5)), () => {
      shoreWave.assign(surf.geometry(at.xz, depth, sample.zw, ocean!.shoreTiming(at.xz), shoreClock, cell));
    });
    const main = cascades.length ? wave(at.xz, cell) : vec3(0, analyticHeight(at), 0);
    const fade = ocean!.mouthFade(at.xz).toVar();
    return OceanDisplacement(main.mul(taper).add(vec3(0, shoreWave.x, 0)).mul(fade), shoreWave.yz.mul(fade));
  });

  const material = new MeshPhysicalNodeMaterial({ metalness: 0, ior: 1.333, transparent: true, depthWrite: false, side: DoubleSide });
  material.name = ocean ? "ocean" : river ? "river" : "lake";
  material.userData.forgePlanarReflection = true;
  material.positionNode = ocean ? Fn(() => {
    const cell = attribute("gridStep", "float");
    const blend = attribute("edgeBlend", "float");
    const wave = oceanWave(world, cell).toVar();
    const displaced = vec3(wave.get("displacement")).toVar();
    const slope = surfSlope ? vec2(wave.get("surfSlope")).toVar() : null;
    TSL.If(blend.greaterThan(0), () => {
      const coarseStep = cell.mul(2);
      const coarse = positionGeometry.xz.div(coarseStep);
      const origin = world.xz.sub(positionGeometry.xz).add(floor(coarse).mul(coarseStep)).toVar();
      const f = TSL.fract(coarse);
      const corner = (x: number, z: number) => {
        const at = origin.add(vec2(x, z).mul(coarseStep));
        return oceanWave(vec3(at.x, world.y, at.y), coarseStep).toVar();
      };
      const corners = [corner(0, 0), corner(1, 0), corner(0, 1), corner(1, 1)];
      const interpolate = (member: string) => {
        const [a, b, c, d] = corners.map(value => value.get(member));
        return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
      };
      displaced.assign(mix(displaced, interpolate("displacement"), blend));
      if (slope) slope.assign(mix(slope, interpolate("surfSlope"), blend));
    });
    if (surfSlope && slope) surfSlope.assign(slope);
    return positionGeometry.add(displaced);
  })() : lakeWaves?.position ?? positionGeometry.add(current!.position);

  const sample = (surf ? ocean!.bedSample(meanPosition.xz) : depthOf(meanPosition)).toVar();
  const depth: ShaderNode = sample.x.toVar();
  const shoreTiming: ShaderNode = surf ? ocean!.shoreTiming(meanPosition.xz).toVar() : null;
  const mouth: ShaderNode = ocean ? ocean.mouthFade(meanPosition.xz).toVar() : null;
  // Not `normalView`: here that is the lit normal, with the ripples' and the foam's slopes in it.
  const plane: ShaderNode = river ? TSL.normalViewGeometry.mul(TSL.faceDirection).toVar() : null;
  const column = lake ? waterColumn(lake, depth, options.sceneColor,
    { below: scene => meanPosition.y.sub(scene.world.y), covers: lake.coverage.contains })
    // A river's surface leans with its course: what lies below it is measured from its own plane.
    : river ? waterColumn(river, depth, options.sceneColor, { below: scene => dot(positionView.sub(scene.point), plane)
      .div(max(dot(plane, cameraViewMatrix.mul(vec4(0, 1, 0, 0)).xyz), 0.2)) }) : null;
  // Behind a falling sheet the rock is beside the water, not under it.
  const edgeDepth: ShaderNode = fall ? mix(column!.edge, depth, fall.share) : column?.edge ?? depth;
  const lakeEdge = lake ? smoothstep(0, Math.max(lake.shoreBlendDepth, 0.001), edgeDepth) : float(1);
  const lakeRipples = lake ? createLakeRipples(lake, options.foamTexture, meanPosition.xz, lakeEdge) : null;
  const swash = motion?.settings.enabled ? swashWater(motion, meanPosition.xz,
    surf ? { grade: length(sample.zw), fade: mouth } : undefined) : null;
  const lakeDepthSlope = lake ? attribute("waterDepthSlope", "vec2") : null;
  const lakeCrest = lake && swash && lakeDepthSlope ? Fn(() => {
    // Measure across the crest in metres over the bed: a fixed depth difference
    // would spread the foam far from the wave on a flat shore.
    const bedSlope = length(lakeDepthSlope).toVar();
    const fromWash = depth.sub(swash.retreat).div(clamp(bedSlope, 0.01, 0.65)).toVar();
    const lead = swash.offshore.mul(0.15 + lake.foamWidth * 0.21).add(0.095);
    const width = mix(0.105, 0.16 + lake.foamWidth * 0.038, swash.offshore);
    const across = fromWash.sub(lead).div(width).toVar();
    const visible = swash.crestStrength.mul(smoothstep(0.015, 0.17, fromWash))
      .mul(smoothstep(0.004, 0.024, bedSlope)).toVar();
    const crest = exp(across.pow2().negate()).mul(visible).toVar();
    const wake = exp(across.sub(0.9).div(1.35).pow2().negate()).mul(smoothstep(0, 0.95, across)).mul(visible);
    return vec3(crest, across.mul(crest).mul(-0.17), wake);
  })().toVar() : null;
  const spectrum = cascades.map(cascade => ({
    length: cascade.length, sample: texture(cascade.slopes, meanPosition.xz.div(cascade.length)).toVar(),
  }));
  const waterSlope: ShaderNode = Fn(() => {
    let slope: ShaderNode = vec2(0);
    if (cascades.length) {
      for (const cascade of spectrum) {
        const fade = float(1).sub(smoothstep(cascade.length * 5, cascade.length * 11, length(positionWorld.sub(cameraPosition))));
        slope = slope.add(cascade.sample.xy.mul(fade));
      }
      slope = slope.mul(smoothstep(0, 4, depth)).mul(mouth);
    } else if (lake && lakeWaves) {
      slope = lakeWaves.slope.add(lakeRipples!.slope)
        .add(wheelRipples!.slope(meanPosition.xz).mul(smoothstep(0, .08, depth)));
      if (lakeCrest && lakeDepthSlope) {
        slope = slope.add(lakeDepthSlope.mul(lakeCrest.y.div(max(length(lakeDepthSlope), 0.12))));
      }
    } else if (current) slope = current.slope;
    else {
      const phase = wavePhase(meanPosition, 2.3);
      slope = vec2(cos(phase), cos(phase.add(1.3)).mul(0.55)).mul(options.waveHeight * 2.3).mul(smoothstep(0, 4, depth)).mul(mouth);
    }
    if (surfSlope) slope = slope.add(surfSlope);
    if (ocean && wheelRipples) slope = slope.add(wheelRipples.slope(meanPosition.xz).mul(smoothstep(0, .08, depth)));
    const open = sheltered ? float(1).sub(sheltered(positionWorld.add(vec3(0, 0.04, 0)))) : float(1);
    return slope.add(ripple.slope(positionWorld, smoothstep(0, 0.12, depth).mul(open), null) as Node<"vec2">).add(wheelEffect.xy);
  })();
  // The ripples know what a pixel averaged away (riverRippleNodes.ts). The rain's rings and the wheels' tracks do not.
  const rippled = current ?? lakeRipples;
  const added = rippled ? waterSlope.sub(rippled.slope) : waterSlope;
  const base = rippled ? pow(pow(roughness, 4).add(rippled.variance.mul(2)), 0.25) : roughness;
  const filteredRoughness = column
    ? clamp(base.add(max(length(TSL.dFdx(added)), length(TSL.dFdy(added))).mul(1.25)), 0.04, 1)
    : surfSlope ? mix(roughness, max(roughness, 0.26), smoothstep(0.04, 0.28, length(surfSlope))) : roughness;
  const ice = lake ? lakeIceLook(lake.iceState, lake.iceTextures, meanPosition.xz, depth, motion?.openDirection ?? [1, 0], {
    slope: waterSlope, shallow, deep, absorption, roughness: filteredRoughness, reflection: reflectionStrength,
  }) : null;
  const normalSlope: ShaderNode = ice?.slope ?? waterSlope;
  const reflectionGain = ice?.reflection ?? reflectionStrength;
  const crest: ShaderNode = Fn(() => {
    if (!cascades.length) return float(0);
    let white: ShaderNode = float(0);
    for (const cascade of spectrum) white = max(white, cascade.sample.w);
    return white.mul(smoothstep(0.45, 3, depth)).mul(mouth);
  })();
  const foamScale = lake?.foamScale ?? 1, foamSpeed = lake?.foamSpeed ?? 1;
  const grain: ShaderNode = (motion ? Fn(() => {
    let direction: ShaderNode;
    if (ocean) {
      const gradient = shoreTiming ? shoreTiming.yz.negate().toVar() : vec2(0);
      const toShore = gradient.div(max(length(gradient), 1e-6));
      const weight = shoreTiming ? smoothstep(0.004, 0.04, length(gradient)).mul(smoothstep(16, 22, shoreTiming.x).oneMinus()) : float(0);
      const mixed = mix(vec2(...motion.openDirection), toShore, weight).toVar();
      direction = mixed.div(max(length(mixed), 1e-4));
    } else {
      const slope = lakeDepthSlope!.negate().toVar();
      const steepness = length(slope).toVar();
      // Flow toward shallower water. Fade the drift where a flat bed gives no reliable direction.
      direction = slope.div(max(steepness, 1e-6)).mul(smoothstep(0.01, 0.05, steepness));
    }
    direction = direction.toVar();
    // Two-phase flow map: each layer resets while its twin is fully shown, so the texture flows without a seam.
    const layer = (scale: number, seconds: number, shift: number, offset: readonly [number, number]) => {
      const p = meanPosition.xz.mul(scale * foamScale).toVar();
      const reach = 0.08 * foamSpeed * seconds;
      const a = fract(time.div(seconds).add(shift)).toVar(), b = fract(a.add(0.5));
      const first = texture(options.foamTexture, p.sub(direction.mul(a.mul(reach)))).r;
      const second = texture(options.foamTexture, p.sub(direction.mul(b.mul(reach))).add(vec2(...offset))).r;
      return mix(first, second, abs(a.mul(2).sub(1)));
    };
    return mix(layer(0.31, 3, 0, [0.37, 0.61]), layer(1.13, 2.3, 0.25, [0.53, 0.19]), 0.36);
  })() : Fn(() => {
    const drift = vec2(time.mul(0.07), time.mul(-0.04)).mul(foamSpeed);
    return mix(texture(options.foamTexture, meanPosition.xz.mul(0.31 * foamScale).add(drift)).r,
      texture(options.foamTexture, meanPosition.xz.mul(1.13 * foamScale).sub(drift)).r, 0.36);
  })()).mul(0.85).add(0.15).toVar();
  const retreat: ShaderNode = swash ? (ice ? swash.retreat.mul(ice.open) : swash.retreat).toVar() : float(0);
  const shoreEdge: ShaderNode = edgeDepth.sub(retreat);
  const shoreDepth: ShaderNode = depth.sub(retreat);
  const shore = lake ? Fn(() => {
    if (lakeCrest) {
      const front = lakeCrest.x.mul(smoothstep(0.31, 0.78, grain)).mul(0.94);
      const wake = lakeCrest.z.mul(smoothstep(0.52, 0.85, grain)).mul(0.31);
      return front.add(wake);
    }
    const wet = smoothstep(0.006, 0.05, shoreEdge);
    const center = shoreEdge.sub(0.049).div(0.025 + lake.foamWidth * 0.018);
    const lip = exp(center.pow2().negate()).mul(smoothstep(0.36, 0.76, grain)).mul(0.58);
    const wash = float(1).sub(smoothstep(0.065, 0.085 + lake.foamWidth * 0.16, shoreEdge))
      .mul(smoothstep(0.52, 0.85, grain)).mul(0.32);
    return lip.add(wash).mul(wet);
  })() : float(0);
  // The lake crest already accounts for the swash's strength.
  const shorePhase = lakeCrest ? float(1) : swash ? mix(0.5, 1, swash.uprush) : motion ? float(0.7)
    : sin(depth.mul(4.5).add(time).mul(2).add(grain.mul(3))).mul(0.3).add(0.7);
  const ambient = ocean ? smoothstep(0.65, 0.9, grain.mul(hash12Node(floor(meanPosition.xz.mul(0.23))).mul(0.4).add(0.6)))
    .mul(smoothstep(0.1, 0.6, crest)).mul(0.12) : float(0);
  const surfFoam = surf && motion ? Fn(() => {
    const masks = vec3(0).toVar();
    TSL.If(depth.greaterThan(0).and(depth.lessThan(3)), () => {
      const fadeSeconds = clamp(motion.settings.foamFade * 3.6, 0.65, 3.4);
      masks.assign(surf.foam(meanPosition.xz, depth, sample.zw, shoreTiming.x, shoreClock, fadeSeconds));
    });
    const gradient = shoreTiming.yz.toVar();
    const direction = gradient.div(max(0.04, length(gradient)));
    // The paired strokes move seaward. The second stroke covers the first
    // during its reset, so old foam can cross the next wave's phase boundary.
    const flow = fract(shoreClock.div(motion.period * 2)).toVar(), twin = fract(flow.add(0.5));
    const point = meanPosition.xz.mul(0.48).toVar();
    const stroke = (phase: ShaderNode, offset: ShaderNode) => {
      const head = point.sub(direction.mul(phase.mul(0.6))).add(offset);
      return texture(options.foamTexture, head).r.add(texture(options.foamTexture, head.add(direction.mul(0.24))).r).mul(0.5);
    };
    const residueGrain = mix(stroke(flow, vec2(0)), stroke(twin, vec2(0.28, 0.57)), abs(flow.mul(2).sub(1)));
    const broken = masks.x.mul(smoothstep(0.28, 0.65, grain)).mul(1.5);
    const wash = masks.y.mul(smoothstep(0.37, 0.74, grain)).mul(0.98);
    const residue = masks.z.mul(smoothstep(0.37, 0.72, residueGrain)).mul(motion.settings.foam * 0.85);
    return broken.add(wash).add(residue).mul(foamStrength.mul(3.5)).mul(mouth)
      .mul(smoothstep(0, OCEAN_FILM_BLEND_DEPTH, shoreDepth));
  })() : float(0);
  // A blade can shorten the visible water column without making a rock's foam.
  const foamDepth = river ? TSL.select(river.sceneDepth.available.and(isWaterPlant(options.sceneColor.sample(screenUV).a)),
    depth, edgeDepth).toVar() : edgeDepth;
  const riverFoam = current?.foam(foamDepth) ?? null;
  const surfaceFoam = riverFoam ? riverFoam.get("white") : crest.add(shore.mul(shorePhase)).add(ambient).mul(grain);
  const waterFoam = clamp(surfaceFoam.mul(foamStrength).add(surfFoam).add(wheelEffect.z), 0, 1);
  const foam = ice ? waterFoam.mul(ice.open) : fall ? fall.foam(waterFoam) : waterFoam;
  // Diffuse scattering in a layer of bubbles supplies the fill that a
  // planar reflection cannot provide. Let it follow the daylight at dusk.
  const foamLight = ocean && options.oceanSun ? vec3(0.74, 0.88, 0.93).mul(foam)
    .mul(smoothstep(-0.12, 0.35, options.oceanSun.y).mul(1.48).add(0.04)) : null;
  // Beer–Lambert optical thickness grows for grazing views and deeper beds.
  const opticalPath = max(depth, 0).div(max(abs(dot(normalView, positionViewDirection)), 0.22));
  const transmittance = exp(opticalPath.div(absorption).negate());
  const slope = vec3(normalSlope.x.negate(), 0, normalSlope.y.negate());
  const finalNormal = normalize(normalView.add(cameraViewMatrix.mul(vec4(slope, 0)).xyz));
  // Foam has a relief of its own; what the water reflects does not bend by it.
  const relief = riverFoam?.get("slope").mul(foamStrength);
  material.normalNode = relief ? normalize(finalNormal.add(cameraViewMatrix.mul(vec4(relief.x.negate(), 0, relief.y.negate(), 0)).xyz)) : finalNormal;
  // Where the wave has drawn back the lake leaves the ground's own normal and reflection alone.
  const covered = sample.y.greaterThan(0.5).and(depth.greaterThan(0));
  const bank: ShaderNode = river ? riverBankEdge(meanPosition.xz, depth, edgeDepth, column!.seen) : null;
  // A fall ends at its own sides.
  const bankEdge = fall ? mix(bank.x, edgeDepth, fall.share) : bank?.x;
  material.maskNode = lake ? covered.and(shoreEdge.greaterThan(0)) : river ? covered.and(bankEdge.greaterThan(0)) : covered;
  const finalRoughness = mix(ice?.roughness ?? filteredRoughness, 0.68, foam);
  material.roughnessNode = finalRoughness;
  const bodyLight = column?.body(current ? waterSlope.sub(current.slope).add(current.bend)
    : lakeRipples && ice ? normalSlope.sub(lakeRipples.slope.sub(lakeRipples.broad).mul(ice.open)) : normalSlope, ice?.shallow ?? shallow, ice?.deep ?? deep, ice?.absorption ?? absorption) ?? null;
  // Open water scatters a light of its own; what the ice scatters, and the white in it (which hides the column), is
  // lit as a surface (colorNode), so a frozen lake takes the shadows and darkens with the day.
  const lakeBody = bodyLight && ice ? bodyLight.get("through").add(bodyLight.get("scatter").mul(ice.open)).mul(ice.white.oneMinus()) : null;
  const lakeFoam = (body: ShaderNode) => mix(body, vec3(0.86, 0.94, 0.93), foam);
  // A river runs under trees and through the night: all its own light, the foam's too, is lit as a surface.
  const riverBody = bodyLight && river ? bodyLight.get("through") : null;
  const body = lakeBody ?? riverBody;
  const lit = riverBody ? (light: ShaderNode) => light.mul(foam.oneMinus()) : lakeFoam;
  if (riverBody) {
    // Under the foam the water is full of bubbles: it scatters more light and shows less of the bed.
    const cloud = riverFoam.get("cloud").mul(foamStrength);
    material.colorNode = mix(mix(bodyLight.get("scatter").mul(RIVER_SCATTER), FOAM_CLOUD, cloud.mul(0.42)),
      FOAM_WHITE.mul(mix(0.5, 1, riverFoam.get("shade"))), foam);
    material.emissiveNode = lit(riverBody).mul(cloud.mul(0.55).oneMinus());
    const opacity = smoothstep(0, bank.y, bankEdge);
    material.opacityNode = fall ? opacity.mul(fall.cover) : opacity;
  } else if (lakeBody) {
    // The lake already includes the scene below it. Keep PBR's direct glint,
    // with the volume and reflection entering once as scene-linear radiance.
    material.colorNode = ice!.whiteColor.mul(ice!.white).add(bodyLight!.get("scatter").mul(ICE_SCATTER).mul(ice!.open.oneMinus()).mul(ice!.white.oneMinus()));
    material.emissiveNode = lakeFoam(lakeBody);
    const waterOpacity = smoothstep(0, 0.065, shoreEdge);
    const lakeOpacity = (lakeCrest ? max(waterOpacity, foam.mul(smoothstep(0, 0.016, shoreEdge)).mul(0.9)) : waterOpacity).toVar();
    material.opacityNode = lakeOpacity;
    // Under a clear edge lies sand the shore wave keeps wet (waterLighting.ts): it reflects the scene, and must go on
    // doing so into the water, or the surface's edge shows as a line.
    if (swash && lakeDepthSlope) setGroundFilm(material, {
      // A log or a stone that comes near the surface is no sand: there the bed is deeper than what is seen.
      share: lakeOpacity.oneMinus().mul(smoothstep(0.01, 0.03, depth.sub(edgeDepth)).oneMinus()),
      roughness: mix(0.5, WET_GROUND_ROUGHNESS, ice!.open) as Node<"float">,
      normal: normalize(cameraViewMatrix.mul(vec4(lakeDepthSlope.x, 1, lakeDepthSlope.y, 0)).xyz) as Node<"vec3">,
    });
  } else {
    const foamColor = foamLight ? vec3(0.28, 0.34, 0.35) : vec3(0.86, 0.94, 0.93);
    material.colorNode = mix(mix(deep, shallow, transmittance), foamColor, foam);
    if (foamLight) material.emissiveNode = foamLight;
    const crestDepth = max(depth.add(positionWorld.y.sub(meanPosition.y)), 0);
    const fallbackPath = crestDepth.div(max(abs(dot(finalNormal, positionViewDirection)), 0.22));
    const ray = options.oceanSceneDepth ? oceanRefraction(options.oceanSceneDepth, normalSlope, crestDepth, meanPosition.y, fallbackPath) : null;
    const path = ray?.z ?? fallbackPath;
    const clear = exp(path.div(absorption).negate());
    // Red is absorbed more quickly. Short rays through a thin sheet still
    // show the bed and longer rays through the crest show the water column.
    const columnTint = exp(path.div(absorption).mul(vec3(2.8, 0.78, 0.41)).negate());
    material.opacityNode = mix(float(1).sub(transmittance.mul(0.42)), 0.98, foam)
      .mul(smoothstep(0, surf ? OCEAN_FILM_BLEND_DEPTH : 0.025, shoreDepth));
    material.backdropNode = options.sceneColor.sample(ray?.xy ?? screenUV).rgb.mul(columnTint);
    material.backdropAlphaNode = clear.mul(float(1).sub(foam)).mul(0.87);
  }
  const screenReflection = uniform(true);
  const { ssr } = options;
  // Half a lake's ripples bend the ray: the full slope scatters far banks into noise. A river's are already averaged over
  // the pixel, and bend it whole as they bend the sky. Foam and falls reflect little (roughness).
  const seen = ssr ? waterScreenReflection(ssr.sceneDepth, options.sceneColor, river ? finalNormal : normalize(normalView.add(finalNormal)), ssr.quality, screenReflection) : null;
  // Three uses scene.environmentIntensity for the scene-owned PMREM.
  // Apply the body's own reflection control to that radiance as well.
  if (body || ocean || seen) {
    const setupEnvironment = material.setupEnvironment.bind(material);
    material.setupEnvironment = (builder) => {
      const environment = setupEnvironment(builder);
      const scene = (builder as unknown as { environmentNode: Node | null }).environmentNode;
      if (body && material.envNode !== null && scene) return new DiffuseEnvironmentNode(scene);
      if (seen && material.envNode === null) return new ScreenReflectionEnvironmentNode(scene ?? vec3(0), seen, reflectionGain);
      if (environment?.envNode && material.envNode === null) {
        const radiance: ShaderNode = environment.envNode;
        environment.envNode = radiance.mul(reflectionGain);
      }
      return environment;
    };
    material.envNode = appearance.reflectionMode === "off" ? vec3(0) : null;
  }
  material.envMapIntensity = appearance.reflectionMode === "off" ? 0 : appearance.reflectionStrength;
  let reflection: PuddleReflection | null = null;

  return {
    material,
    get reflection() { return reflection; },
    setReflection(next: PuddleReflection | null) {
      if (reflection === next) return;
      reflection = next;
      material.envMapIntensity = appearance.reflectionMode === "off" || next ? 0 : appearance.reflectionStrength;
      if (body || ocean) {
        material.envNode = next || appearance.reflectionMode === "off" ? vec3(0) : null;
      }
      if (body) {
        material.emissiveNode = lit(next
          ? waterPlanarColor(body, next, normalSlope, finalNormal, finalRoughness, edgeDepth, reflectionGain, ice ? ice.open.oneMinus() : float(0))
          : body);
      } else {
        const fresnel = float(0.02).add(pow(float(1).sub(max(dot(normalView, positionViewDirection), 0)), 5).mul(0.98));
        const reflectionUv = next ? planarReflectionUv(next).add(normalSlope.mul(0.009)) : null;
        const glossy = ocean ? foam.mul(0.82).oneMinus() : float(1);
        const reflected = next
          ? next.node.sample(ocean ? reflectionUv.clamp(0.004, 0.996) : reflectionUv).rgb.mul(fresnel).mul(glossy).mul(reflectionStrength)
          : null;
        material.emissiveNode = reflected && foamLight ? reflected.add(foamLight) : reflected ?? foamLight;
      }
      material.needsUpdate = true;
    },
    update(seconds: number, input: WaterRippleInput | null) {
      time.value = seconds % (2 * Math.PI * 1000);
      rippled?.update(seconds);
      if (motion) motion.update(seconds);
      else if (lake && waveTime) waveTime.value = lakeWaveTime(seconds, lake.waves);
      ripple.update(input);
    },
    setTracks(puffs: readonly LakeRipple[]) {
      const count = Math.min(puffs.length, tracks.length);
      trackCount.value = count;
      for (let i = 0; i < count; i++) {
        const mark = puffs[puffs.length - count + i]!;
        tracks[i]!.set(mark.x, mark.z, mark.age, mark.strength);
      }
    },
    /** Screen space reflection on or off (the quality profile); no rebuild. */
    setScreenReflection(on: boolean) { screenReflection.value = on; },
    setIce: lake?.iceState.set,
    setWheelRipples: wheelRipples?.set,
    /**
     * A material of its own, built from the same options, drawing with `reflection`: compiled off the frame
     * before this surface switches to it (sync/puddleReflections.ts), so the switch finds its pipelines.
     * This material is untouched; the caller disposes the returned one.
     */
    variant(next: PuddleReflection | null) {
      const other = buildVariant(options);
      other.setReflection(next);
      return { material: other.material, dispose: () => other.dispose() };
    },
    dispose() { material.dispose(); },
  };
}

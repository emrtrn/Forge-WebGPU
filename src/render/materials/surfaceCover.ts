// WES visual cover: phase 5a step 7, v2 in plan phase W4. Uniforms only: no
// writes to terrain data or shader permutation changes as the weather changes.
//
// The rule is engine/environment/surfaceResponse.ts (its CPU twin; the
// formulas below repeat it): the wetness falls by the face's world normal (up
// all of it, standing `verticalWetting` and more on the windward side, down
// none), snow by the slope window and the altitude floor; under the
// precipitation cover (plan phase W3: a roof, an overhang; `sheltered`,
// render/sync/precipitationCover.ts) only terrain snow accumulates. A material takes its share
// (`wetting`, `snowAccept`) and shows it by its porosity: porous darkens, hard
// turns glossy; snow softens the underlying material normal. Its colour and
// roughness come from LT_Snow at every depth when the project ships that asset.
//
// Plan phase W5, user decisions 2026-11-26: three layers of wet. The wetness
// darkens every face, with a sheen on bare paving only. Standing water makes wet
// patches by how late a point dries, world-space noise and its hollowness (a
// material's ambient occlusion; terrain's concave ground), up to `wetSpread`,
// with `wetGloss`, and puddles in their inner part (`puddleCore`), a mirror
// with the fine normal flattened (`patchyWater` / `dryingLateness`, the same
// formulas). Patches and puddles only on flat ground (`poolShare`). Snow
// takes the same pattern (`patchySnow`, hollows first) up to `snowSpread`;
// `patchSize` scales the noise. Terrain thickness uses only the broad layer
// inside a patch. Raised terrain stays white even between noise samples.
//
// Plan phase W6: rain rings on a puddle (a wet patch faintly) and the wind's
// crests on a puddle (waterRipples.ts; the CPU twin
// engine/environment/rainRipples.ts) bend the normal; a material's
// `puddleAccept` scales its patches, puddles and so their ripples.
//
// In dry, snowless weather the factors are zero behind one uniform branch and
// the cover is not read. Terrain applies it through the contribution order
// (`nodes`, with its layers' blended response and its concavity); every other
// static surface through the world's surface weather (surfaceWeather.ts).
import { Color, Vector2, Vector3, Vector4 } from "three/webgpu";
import * as TSLTyped from "three/tsl";
import { WORLD_ENVIRONMENT_DEFAULTS, type ResolvedWorldEnvironment } from "../../engine/environment/worldEnvironment.ts";
import type { SurfaceCondition } from "../../engine/environment/surfaceCondition.ts";
import {
  COVER_READ_LIFT, COVER_READ_OUT, DRY_BAND, DRY_NOISE, DRY_NOISE_EDGE, MATERIAL_WEATHER_DEFAULTS, SNOW_NORMAL_SOFTEN, SNOW_PATCH_BAND, SNOW_ROUGHNESS,
  PUDDLE_ROUGHNESS, SURFACE_PATTERN_DEFAULTS, WET_DARKEN, WET_DOWN_DRY, WET_GLOSS, WET_UP_FULL, patchSizeOf, poolSlopeWindow, type SurfaceWind,
} from "../../engine/environment/surfaceResponse.ts";
import {
  ROAD_SNOW_FULL_LIFT_DEPTH, ROAD_SNOW_LATE, ROAD_SNOW_PATTERN, ROAD_SNOW_VARIATION,
  SNOW_DRIFT_BEND, SNOW_DRIFT_BEND_AMOUNT, SNOW_DRIFT_DEPTH_SHARE, SNOW_DRIFT_PRIMARY, SNOW_DRIFT_PRIMARY_WEIGHT, SNOW_DRIFT_SECONDARY,
  SNOW_PATCH_FOOT, SNOW_PATCH_RIM, snowCoverDepth,
} from "../../engine/environment/snowSurface.ts";
import { RIPPLE_PATCH_SHARE, type WaterRippleSettings } from "../../engine/environment/rainRipples.ts";
import { snowLookSetting, type SnowLookSettings } from "../../engine/environment/snowLook.ts";
import { ROAD_MELT_WATER as m, ROAD_WATER, ROAD_WET, roadMeltWater } from "../../engine/environment/roadWater.ts";
import { roadWaterNode, type RoadWaterBindings } from "./roadWater.ts";
import { createSnowGrain, type SampleSnowNormal } from "./snowGrain.ts";
import { createWaterRipples, valueNoiseNode } from "./waterRipples.ts";

type Node = any;
const TSL = TSLTyped as unknown as Record<string, any>;

export interface SurfaceCoverInput {
  readonly state: Pick<SurfaceCondition, "snowDepth" | "snowCoverage" | "wetness" | "puddleFill"> & Partial<SurfaceCondition>;
  readonly settings: ResolvedWorldEnvironment["surface"] & Partial<WaterRippleSettings & SnowLookSettings>;
  /** The wind the rain is driven by; absent: none (the windward share is off, the puddles' crests still). */
  readonly wind?: (SurfaceWind & { readonly gust?: number }) | null;
  /** Plan phase W6: the live rain, 0..1 (`livePrecipitation`); absent: none (no rings). */
  readonly rain?: number;
  /** Plan phase W6: simulation seconds, the ripples' clock; absent: 0. */
  readonly seconds?: number;
}

/** A material's response as shader values (constants or material references). */
export interface SurfaceResponseNodes {
  readonly wetting: Node;
  readonly porosity: Node;
  readonly snowAccept: Node;
  /** How much standing water it holds (wet patches, puddles, their ripples); absent: 1. */
  readonly puddleAccept?: Node;
}

/** The default response (`MATERIAL_WEATHER_DEFAULTS`) as constants. */
export function defaultResponseNodes(): SurfaceResponseNodes {
  const { float } = TSL;
  return { wetting: float(MATERIAL_WEATHER_DEFAULTS.wetting), porosity: float(MATERIAL_WEATHER_DEFAULTS.porosity), snowAccept: float(MATERIAL_WEATHER_DEFAULTS.snowAccept) };
}

/** A surface's hollowness (0..1), built where the factors need it (inside their weather branch). */
export type CavityNode = () => Node;

/** Terrain's own: its layers' blended response and its concave ground. */
export interface SurfaceCoverTerrain {
  readonly response: SurfaceResponseNodes;
  readonly cavity?: CavityNode;
  /** The terrain's base point, even when the drawing is raised by snow. */
  readonly position: Node;
  readonly geometryNormal: Node;
  readonly snowRise: Node;
  readonly roadMask?: Node;
  /** Interpolated coverage, wetness, fill and explicit standing water. */
  readonly paintedAmounts?: Node;
  readonly snowWear?: { cover: Node; tint(snow: Node): Node; roughness(r: Node): Node; glow: Node };
  readonly snowMask?: () => Node;
  /** How deep a track is pressed into the snow here (m). */
  readonly snowRut?: Node;
  /** The shade between the lumps a track leaves (trackCrumble.ts). */
  readonly snowLumps?: Node;
}

/** LT_Snow as the cover reads it. */
export interface SnowMaterialSampling {
  /** Linear albedo (RGB) and roughness (A). */
  readonly look: () => Node;
  /** Its normal map; absent: the snow is smooth. */
  readonly normal?: SampleSnowNormal;
}

/** A rut of this depth (m) hides `RUT_HIDES` of the sky; light bouncing between its walls loses red first. */
const RUT_DEPTH = 0.3;
const RUT_HIDES = 0.6;
const SNOW_BOUNCE = [0.68, 0.8, 0.91] as const;

export function snowRutShade(rut: Node, lumps: Node): Node {
  const { float, smoothstep, vec3 } = TSL;
  const hidden = smoothstep(0, RUT_DEPTH, rut).mul(RUT_HIDES);
  return vec3(float(1).sub(hidden)).div(vec3(1).sub(vec3(...SNOW_BOUNCE).mul(hidden))).mul(lumps);
}

const clamp01 = (value: number): number => Math.min(1, Math.max(0, value));

/**
 * Snow this thick (m) is white whatever the fine noise says. Terrain snow comes out of a road about 12 mm thick
 * (roadSnowOffset): both are white by then, so neither the ground's colour nor an edge shows on the road.
 */
export const RAISED_SNOW_WHITE = 0.01;

/** Coverage at which a road starts to whiten, how much that wanders, and the coverage from there to white. */
const ROAD_WHITE = { from: 0.1, variation: 0.06, band: 0.5 };
// Exposed asphalt opens earlier during thaw, while held snow lasts by the kerb.
const ROAD_MELT = { from: .34, held: .08, variation: .1, band: .42 };

function lateness(patches: Node, cavity: Node | null): Node {
  return cavity ? patches.add(TSL.float(1).sub(patches).mul(cavity)) : patches;
}

function snowPatch(amount: Node, late: Node): Node {
  const start = TSL.float(1).sub(late).mul(1 - SNOW_PATCH_BAND);
  return TSL.smoothstep(start, start.add(SNOW_PATCH_BAND), amount);
}

/**
 * surfaceResponse.ts `hash12` / `valueNoise` / `dryingLateness` / `patchyWater` / `patchySnow`: the noise once per
 * pixel, wet patches, puddles and snow from it. `amount` x snow (× its spread), y wetness (even), z standing water
 * (× its spread); `core` the puddle's share of it; `noiseScale` the reciprocal noise sizes (× patch size).
 */
function patchyNode(amount: Node, core: Node, noiseScale: Node, position: Node, cavity: Node | null): { patch: Node; puddle: Node; snow: Node } {
  const { float, smoothstep } = TSL;
  const noise = valueNoiseNode(position.xz.mul(noiseScale.x)).mul(DRY_NOISE[0][1]).add(valueNoiseNode(position.xz.mul(noiseScale.y)).mul(DRY_NOISE[1][1]));
  const late = lateness(smoothstep(...DRY_NOISE_EDGE, noise), cavity);
  const start = float(1).sub(late).mul(1 - DRY_BAND);
  const end = start.add(DRY_BAND);
  return {
    patch: smoothstep(start, end, amount.z),
    puddle: smoothstep(start, end, amount.z.mul(core)),
    snow: snowPatch(amount.x, late),
  };
}

export interface StaticSurfaceWater {
  readonly snowMask: (() => Node) | undefined;
}

export function createSurfaceCover(sheltered?: (position: Node, sharp?: boolean) => Node, terrain?: SurfaceCoverTerrain,
  snowSampling?: SnowMaterialSampling, staticWater?: StaticSurfaceWater) {
  const { Fn, If, color: rgbNode, uniform, vec4 } = TSL;
  /** x snow coverage × its spread, y wetness (the even film), z standing water × its spread (`SurfacePattern`). */
  const globalAmount = uniform(new Vector3());
  const depth = uniform(0);
  const painted = terrain?.paintedAmounts;
  const film = painted?.y ?? globalAmount.y;
  const localSnow = painted ? uniform(0) : null;
  const snowEnabled = localSnow ? globalAmount.x.add(localSnow).greaterThan(0) : globalAmount.x.greaterThan(0);
  // x traffic, y thaw with traffic, z traffic in exposed or thawing snow, w raw thaw.
  const road = uniform(new Vector4());
  const roadWeather = uniform(new Vector4());
  // x melt water, y wheel line strength, z standing water on paving × wet spread.
  const melt = uniform(new Vector4(0, 0, 0, 0));
  /** Used roads seen from far (farSnowRoad.ts): `on` 1 while they are drawn, from which eye, and where the terrain's own end (m). */
  const farRoads = { on: uniform(0), eye: uniform(new Vector3()), range: uniform(48) };
  /** The reciprocal sizes of the two noise layers, × patch size. */
  const noiseScale = uniform(new Vector2(1 / DRY_NOISE[0][0], 1 / DRY_NOISE[1][0]));
  const defaultSnowColor = WORLD_ENVIRONMENT_DEFAULTS.surface.snowColor;
  const snowColor = uniform(new Color(defaultSnowColor));
  const readSnow = (sampling: SnowMaterialSampling | undefined): Node | undefined => sampling && Fn(() => {
    const sample = vec4(snowColor, SNOW_ROUGHNESS).toVar();
    // Coverage activates the texture even at zero depth. The uniform branch keeps its texture gradients valid.
    If(snowEnabled, () => {
      const base = sampling.look().toVar();
      sample.assign(vec4(base.rgb.mul(snowColor.div(rgbNode(defaultSnowColor))), base.a));
    });
    return sample;
  })();
  const snowMaterial = readSnow(snowSampling);
  const grain = snowSampling?.normal ? createSnowGrain(snowSampling.normal) : null;
  /** vec3(slope along world X / Z, shade): one read per pixel, shared by the colour and the normal. */
  const grainAt = grain?.node((terrain?.position ?? TSL.positionWorld).xz, snowEnabled) ?? null;
  const glow = uniform(1);
  /** The snow's own shade: its gaps, and the light lost between the walls of a rut. */
  const snowShade = (grainAt: Node | null): Node => {
    const { float } = TSL;
    const pits = grainAt ? grainAt.z : float(1);
    if (!terrain?.snowRut) return pits;
    return snowRutShade(terrain.snowRut, terrain.snowLumps ?? float(1)).mul(pits);
  };
  const slope = uniform(new Vector2(Math.cos(55 * Math.PI / 180), Math.cos(30 * Math.PI / 180)));
  const altitude = uniform(new Vector2(-1000000, 1));
  /** The normal Y window of wet patches and puddles (`poolSlopeWindow`). */
  const pool = uniform(new Vector2(...poolSlopeWindow()));
  /** x the puddle's share of a patch (`puddleCore`), y the wet patches' gloss (`wetGloss`). */
  const waterShape = uniform(new Vector2(SURFACE_PATTERN_DEFAULTS.puddleCore, WET_GLOSS));
  /** x vertical share, y windward share × wind strength, zw the wind's XZ direction. */
  const share = uniform(new Vector4(0.35, 0, 1, 0));
  const ripples = createWaterRipples();
  const snowShape = (position: Node, normalY: Node): Node => {
    const { max, smoothstep } = TSL;
    return smoothstep(slope.x, max(slope.x.add(0.00001), slope.y), normalY)
      .mul(smoothstep(altitude.x, altitude.x.add(altitude.y), position.y));
  };
  const broadPatches = (position: Node): Node =>
    TSL.smoothstep(...DRY_NOISE_EDGE, valueNoiseNode(position.xz.mul(noiseScale.x)));
  const roadFilm = (amount: Node, patches: Node): Node =>
    snowPatch(amount, patches.sub(0.5).mul(ROAD_SNOW_VARIATION).add(ROAD_SNOW_LATE));
  /** A road's whiteness and its share of the snow's depth. It whitens over the first half of the coverage, long before it is deep. */
  const roadCover = (position: Node, hold?: Node): Node => {
    const { mix, smoothstep, vec2 } = TSL;
    const amount = painted?.x ?? globalAmount.x, patches = broadPatches(position).toVar();
    const whiteStart = patches.sub(0.5).mul(-ROAD_WHITE.variation).add(ROAD_WHITE.from);
    const meltStart = mix(ROAD_MELT.from, ROAD_MELT.held, hold ?? 0).sub(patches.sub(0.5).mul(ROAD_MELT.variation));
    const start = mix(whiteStart, meltStart, road.w).toVar();
    const band = mix(ROAD_WHITE.band, ROAD_MELT.band, road.w);
    const deep = roadFilm(amount, patches).toVar();
    return vec2(smoothstep(start, start.add(band), amount), deep.mul(deep).mul(deep));
  };
  const roadPattern = (mask: Node): Node => TSL.smoothstep(...ROAD_SNOW_PATTERN, mask);
  /** Twin of snowPatchShare. Full cover leaves the original rise untouched. */
  const patchDepth = (rise: Node, position: Node, hollow: Node, coverage = globalAmount.x, roadMask?: Node): Node => {
    const local = rise.toVar();
    TSL.If(coverage.lessThan(1), () => {
      const patches = broadPatches(position);
      const late = lateness(patches, hollow);
      const p = snowPatch(coverage, late);
      const share = TSL.max(0, p.sub(SNOW_PATCH_RIM).div(1 - SNOW_PATCH_RIM)).toVar();
      const t = TSL.min(1, share.div(SNOW_PATCH_FOOT)).toVar();
      const ground = share.mul(t).mul(TSL.float(2).sub(t));
      if (roadMask) {
        const cover = roadFilm(coverage, patches).toVar();
        local.mulAssign(TSL.mix(ground, cover.mul(cover).mul(cover), roadPattern(roadMask)));
      } else {
        local.mulAssign(ground);
      }
    });
    return local;
  };
  /** Twin of terrainSnowDriftDepth. */
  const drifted = (rise: Node, xz: Node): Node => {
    const { dot, sin, vec2 } = TSL;
    const phase = (wave: readonly [number, number]): Node => dot(xz, vec2(...wave));
    const primary = sin(phase(SNOW_DRIFT_PRIMARY).add(sin(phase(SNOW_DRIFT_BEND)).mul(SNOW_DRIFT_BEND_AMOUNT)));
    const wave = primary.mul(SNOW_DRIFT_PRIMARY_WEIGHT).add(sin(phase(SNOW_DRIFT_SECONDARY)).mul(1 - SNOW_DRIFT_PRIMARY_WEIGHT));
    return rise.mul(wave.mul(SNOW_DRIFT_DEPTH_SHARE).add(1));
  };
  const filmShare = (normal: Node): Node => {
    const { dot, float, length, max, min, smoothstep } = TSL;
    const facing = max(dot(normal.xz, share.zw).negate(), 0).div(max(length(normal.xz), 0.0001));
    const side = min(share.x.add(share.y.mul(facing)), 1);
    return side.mul(float(1).sub(smoothstep(0, WET_DOWN_DRY, normal.y.negate())))
      .add(float(1).sub(side).mul(smoothstep(0, WET_UP_FULL, normal.y)));
  };
  const exposure = (normal: Node, position: Node): Node => {
    const { float, vec3 } = TSL;
    if (!sheltered) return float(1);
    // Read above the point and out along the face (surfaceResponse.ts `coverReadPoint`).
    const read = position.add(vec3(normal.x.mul(COVER_READ_OUT), COVER_READ_LIFT, normal.z.mul(COVER_READ_OUT)));
    return float(1).sub(sheltered(read));
  };
  /**
   * vec4(wet, snow, patch, puddle) on a face (world normal, unit) before the material's acceptance; zero without a
   * cover read in dry, snowless weather. `wet` is the even darkening (the look takes at least the patch's), `patch` and `puddle` the
   * standing water the point holds by how late it dries (`cavity`: its hollowness) where its slope allows (`poolShare`).
   * A static surface whitens with the thickness of the snow that rises out of it (the terrain's on a road, its shell elsewhere).
   */
  const factors = (normal: Node, position: Node, cavity?: CavityNode, fallbackMask?: () => Node, wear?: Node,
    dust?: { wear: { cover: Node }; wet: Node; patch: Node }, drain?: RoadWaterBindings & { use: Node; paved: Node; line?: Node }): Node => {
    const { Fn, If, float, select, smoothstep, vec3, vec4 } = TSL;
    return Fn(() => {
      // A material can be created before the level's water actors arrive. Decide at shader build.
      const snowMask = staticWater?.snowMask ?? fallbackMask;
      // Evaluate the shared track sample before the separate colour, roughness and normal branches.
      const cover = terrain?.snowWear?.cover.toVar();
      const filmCover = dust?.wear.cover.toVar();
      const out = vec4(0, 0, 0, 0).toVar("forgeWeatherFactors");
      const amount = painted?.xyz ?? globalAmount;
      // The road fill includes ordinary puddles. The film can linger even at zero wet spread.
      const fill = drain ? melt.z : amount.z;
      const total = amount.x.add(amount.y).add(fill);
      If((drain?.line ? total.add(melt.y) : total).greaterThan(0), () => {
        const patches = vec3(0, 0, select(amount.x.greaterThanEqual(1), float(1), float(0))).toVar();
        const water = fill.greaterThan(0);
        const partial = amount.x.greaterThan(0).and(amount.x.lessThan(1));
        const wet = drain ? amount.y.toVar() : amount.y;
        if (drain) {
          // Lying snow keeps the film even, so only standing water needs the section then.
          If(water.or(amount.y.greaterThan(0).and(amount.y.lessThan(1)).and(amount.x.lessThan(ROAD_WATER.evenSnow))), () => {
            // Sample AO before the per-pixel fork so its texture gradients stay valid.
            const hollow = cavity ? cavity().toVar() : null;
            const size = float(1).div(noiseScale.x.mul(DRY_NOISE[0][0]));
            const standing = select(drain.paved.greaterThan(0), fill, amount.z);
            const local = roadWaterNode(drain, amount, standing, waterShape.x, size, normal.y, hollow, (localAmount) => {
              const p = patchyNode(localAmount, waterShape.x, noiseScale, position, hollow);
              return TSL.vec2(p.patch, p.puddle);
            });
            wet.assign(local.x);
            patches.xy.assign(local.yz);
          });
          if (!dust) If(partial, () => { patches.z.assign(roadCover(position).x); });
        } else {
          If(dust ? water : water.or(partial), () => {
            const patchy = patchyNode(amount, waterShape.x, noiseScale, position, cavity ? cavity() : null);
            let snow = wear && !dust ? roadCover(position).x : patchy.snow;
            if (terrain?.roadMask) snow = TSL.mix(snow, roadCover(position).x, roadPattern(terrain.roadMask));
            patches.assign(vec3(patchy.patch, patchy.puddle, snow));
          });
        }
        if (painted) {
          patches.x.assign(TSL.max(patches.x, painted.w));
          patches.y.assign(TSL.max(patches.y, painted.w));
        }
        const up = normal.y;
        const open = exposure(normal, position);
        const flat = smoothstep(pool.x, pool.y, up).mul(open);
        let whiteness = filmCover;
        if (!dust) {
          const thickness = () => terrain ? terrain.snowRise : patchDepth(wear ? drifted(depth, position.xz) : depth, position, float(0), globalAmount.x, wear ? float(1) : undefined);
          // Rain alone needs neither of the road's world-space snow samples.
          const thick = drain ? float(0).toVar() : thickness();
          if (drain) If(snowEnabled, () => { thick.assign(thickness()); });
          // Fade over the foot of a deep bank, retaining the road threshold.
          const whiteDepth = terrain ? TSL.max(RAISED_SNOW_WHITE, depth.mul(SNOW_PATCH_RIM)) : float(RAISED_SNOW_WHITE);
          const threshold = terrain?.roadMask ? TSL.mix(whiteDepth, RAISED_SNOW_WHITE, terrain.roadMask) : whiteDepth;
          whiteness = TSL.max(patches.z, smoothstep(0, threshold, thick));
        }
        const accumulation = whiteness.mul(snowShape(position, up));
        const snow = snowMask || wear ? accumulation.toVar() : accumulation;
        if (snowMask) If(amount.x.greaterThan(0), () => { snow.mulAssign(snowMask()); });
        if (wear && !dust) If(road.x.greaterThan(0).and(road.y.greaterThan(0)), () => {
          const traffic = wear.mul(road.x).toVar();
          const near = smoothstep(0, .15, road.y).mul(TSL.max(farRoads.on, smoothstep(34, 44, TSL.distance(position, TSL.cameraPosition)).oneMinus()));
          const far = smoothstep(.45, 1, road.y).mul(smoothstep(.3, .8, traffic));
          // Keep exposed paths clear as the remaining snow breaks into patches.
          const suppression = smoothstep(0, .15, TSL.abs(traffic)).mul(TSL.max(near, far));
          snow.mulAssign(suppression.oneMinus());
        });
        const white = cover ? snow.mul(cover) : snow;
        out.assign(vec4(wet.mul(filmShare(normal)).mul(open), terrain ? white : white.mul(open), patches.x.mul(flat), patches.y.mul(flat)));
        if (dust) {
          out.x.assign(TSL.max(out.x, dust.wet.mul(open)));
          out.z.assign(TSL.max(out.z, dust.patch.mul(flat)));
        }
        if (drain?.line) {
          const wetLine = drain.line.mul(smoothstep(...m.dry, melt.x)).mul(TSL.mix(m.damp, 1, smoothstep(...m.shine, melt.x)));
          out.x.assign(TSL.max(out.x, wetLine.mul(open)));
        }
      });
      return out;
    })();
  };

  const water = (response: SurfaceResponseNodes): Node => (response.puddleAccept ? response.wetting.mul(response.puddleAccept) : response.wetting);
  const patchOf = (f: Node, response: SurfaceResponseNodes): Node => f.z.mul(water(response));
  const puddleOf = (f: Node, response: SurfaceResponseNodes): Node => f.w.mul(water(response));
  /** The darkening: the film, at least the patch's (surfaceResponse.ts `surfaceWeatherAt`). */
  const wetOf = (f: Node, response: SurfaceResponseNodes): Node => TSL.max(f.x.mul(response.wetting), patchOf(f, response));

  const lookWith = (grainAt: Node | null, snowMaterial: Node | undefined, wear = terrain?.snowWear, paved?: Node, line?: Node) => {
    const bare = paved && paved.mul(TSL.max(TSL.smoothstep(0, ROAD_WATER.evenSnow, globalAmount.x).oneMinus(), melt.x));
    const sheen = (f: Node, response: SurfaceResponseNodes): Node => {
      const even = TSL.smoothstep(ROAD_WET.glossFrom, 1, wetOf(f, response)).mul(ROAD_WET.gloss).mul(bare);
      return line ? even.mul(TSL.mix(1, TSL.mix(m.between, 1, line), melt.y)) : even;
    };
    return {
      /** Linear rgb under the factors. */
      color(rgb: Node, f: Node, response: SurfaceResponseNodes): Node {
        const { float, mix } = TSL;
        const amount = wetOf(f, response).mul(response.porosity.mul(WET_DARKEN[1]).add(WET_DARKEN[0]));
        const darken = bare
          ? TSL.max(0, amount.mul(mix(1, ROAD_WET.darken, bare)).oneMinus()).mul(puddleOf(f, response).mul(ROAD_WET.pool).mul(bare).oneMinus())
          : float(1).sub(amount);
        const snow = snowMaterial ? snowMaterial.rgb : snowColor;
        return mix(rgb.mul(darken), (wear?.tint(snow) ?? snow).mul(snowShade(grainAt)), f.y.mul(response.snowAccept));
      },
      roughness(roughness: Node, f: Node, response: SurfaceResponseNodes): Node {
        const { float, min, mix } = TSL;
        // surfaceResponse.ts `wetPatchRoughness`: 1 - gloss at porosity 0.5, × (0.5 + porosity).
        const patchFloor = min(float(1).sub(waterShape.y).mul(response.porosity.add(0.5)), 1);
        const patch = patchOf(f, response);
        const patched = mix(roughness, min(roughness, patchFloor), bare ? TSL.max(patch, sheen(f, response)) : patch);
        const pooled = mix(patched, min(patched, PUDDLE_ROUGHNESS), puddleOf(f, response));
        const snow = snowMaterial ? snowMaterial.a : float(SNOW_ROUGHNESS);
        return mix(pooled, wear?.roughness(snow) ?? snow, f.y.mul(response.snowAccept));
      },
      metalness(metalness: Node, f: Node, response: SurfaceResponseNodes): Node {
        return TSL.mix(metalness, 0, f.y.mul(response.snowAccept));
      },
      /**
       * Snow softens the underlying normal and lays its own grain over it. A puddle flattens the surface and adds rain rings and wind crests.
       */
      normal(normal: Node, geometry: Node, f: Node, response: SurfaceResponseNodes, position: Node): Node {
        const { cameraViewMatrix, float, max, mix, normalize, vec4 } = TSL;
        const snow = f.y.mul(response.snowAccept);
        const puddle = puddleOf(f, response);
        const mask = max(snow.mul(terrain || wear ? 1 : SNOW_NORMAL_SOFTEN), puddle);
        const flat = normalize(mix(normal, geometry, bare ? max(mask, sheen(f, response).mul(ROAD_WET.smooth)) : mask));
        const open = float(1).sub(snow);
        const rings = max(puddle, patchOf(f, response).mul(RIPPLE_PATCH_SHARE)).mul(open);
        const crests = puddle.mul(open);
        const slope = ripples.slope(position, rings, bare ? crests.mul(mix(1, ROAD_WET.crest, bare)) : crests);
        const bent = grainAt ? slope.add(grainAt.xy.mul(snow)) : slope;
        return normalize(flat.add(cameraViewMatrix.mul(vec4(bent.x.negate(), 0, bent.y.negate(), 0)).xyz));
      },
      /** How much of the light answers as snow (snowLighting.ts). */
      glow: (f: Node, response: SurfaceResponseNodes): Node => f.y.mul(response.snowAccept).mul(wear ? glow.mul(wear.glow) : glow),
    };
  };
  const look = lookWith(grainAt, snowMaterial);
  /** One node for the terrain's own factors: what asks early (`snowShare`) and the look share it. */
  let own: Node = null;
  const ownFactors = (normal: Node): Node =>
    own ??= factors(normal, terrain?.position ?? TSL.positionWorld, terrain?.cavity, terrain?.snowMask);

  return {
    amount: globalAmount, depth, localSnow, road, roadWeather, melt, farRoads,
    snowShape,
    patchDepth,
    roadCover,
    roadDepth: (xz: Node, share: Node) => drifted(depth, xz).mul(share),
    roadLook: (wear: SurfaceCoverTerrain["snowWear"], paved?: Node, line?: Node) => lookWith(grainAt, snowMaterial, wear, paved, line),
    /** The snow's thickness on an open static surface that takes all of it: twin of sampleSnowSurface. */
    staticRise: (normal: Node, position: Node, roadMask?: Node): Node =>
      patchDepth(drifted(depth, position.xz).mul(snowShape(position, normal.y)), position, TSL.float(0), globalAmount.x, roadMask),
    /** How covered a world point is from falling snow, 0..1; the cover's own texel, unblended (many reads a vertex). */
    sheltered: (position: Node): Node => (sheltered ? sheltered(position, true) : TSL.float(0)),
    /** `look` with the snow's grain and colour (`sampling`) laid at `xz` (metres) instead of straight down. */
    lookAt: (xz: Node, sampling?: SnowMaterialSampling, wear?: SurfaceCoverTerrain["snowWear"]) =>
      lookWith(grain?.node(xz, snowEnabled) ?? null, readSnow(sampling), wear),
    /** The even film, before layer wetting. Track profiles follow this rather than visual puddle patches. */
    wetFilm(normal: Node, position: Node): Node {
      const { Fn, If, float } = TSL;
      return Fn(() => {
        const result = float(0).toVar();
        If(film.greaterThan(0), () => result.assign(film.mul(filmShare(normal)).mul(exposure(normal, position))));
        return result;
      })();
    },
    /** Identifies this cover's uniforms in a material's program cache key. */
    key: String(globalAmount.id),
    factors,
    look,
    /** The snow a terrain pixel shows before its layers' acceptance; from the normal `nodes` gets. */
    snowShare: (baseNormal: Node): Node => ownFactors(baseNormal).y,
    update(input: SurfaceCoverInput | null) {
      const s = input?.settings;
      depth.value = input ? snowCoverDepth(input.state, s?.snowSpread) : 0;
      const wetSpread = clamp01(s?.wetSpread ?? 1);
      globalAmount.value.set(
        (input?.state.snowCoverage ?? 0) * clamp01(s?.snowSpread ?? 1),
        input?.state.wetness ?? 0,
        (input?.state.puddleFill ?? 0) * wetSpread,
      );
      const traffic = s?.snowTraffic ?? 0;
      const { water, lines, fill } = roadMeltWater(input?.state ?? { puddleFill: 0 }, input?.rain ?? 0, traffic);
      melt.value.set(water, lines, fill * wetSpread, 0);
      const thaw = input?.state.snowThaw ?? 0;
      const buried = globalAmount.value.x >= 1 && depth.value * (1 - SNOW_DRIFT_DEPTH_SHARE) > ROAD_SNOW_FULL_LIFT_DEPTH;
      const filmTraffic = globalAmount.value.x > 0 && ((depth.value > 0 && !buried) || thaw > 0) ? traffic : 0;
      road.value.set(traffic, traffic ? thaw : 0, filmTraffic, thaw);
      roadWeather.value.set(input?.state.freshSnow ?? 0, road.value.y, input?.state.snowAge ?? 0, s?.snowDirt ?? 1);
      ripples.update(input && s ? { rain: input.rain ?? 0, seconds: input.seconds ?? 0, settings: s, wind: input.wind ?? null } : null);
      if (!input || !s) return;
      grain?.update(s);
      glow.value = snowLookSetting(s, "snowGlow");
      const patchSize = patchSizeOf(s);
      noiseScale.value.set(1 / (DRY_NOISE[0][0] * patchSize), 1 / (DRY_NOISE[1][0] * patchSize));
      snowColor.value.set(s.snowColor);
      const start = Math.min(s.snowSlopeStartDeg, s.snowSlopeEndDeg);
      const end = Math.max(s.snowSlopeStartDeg, s.snowSlopeEndDeg);
      slope.value.set(Math.cos(end * Math.PI / 180), Math.cos(start * Math.PI / 180));
      altitude.value.set(s.snowMinAltitude ?? -1000000, Math.max(.001, s.snowAltitudeBlend));
      pool.value.set(...poolSlopeWindow(s.puddleMaxSlopeDeg));
      waterShape.value.set(clamp01(s.puddleCore ?? SURFACE_PATTERN_DEFAULTS.puddleCore!), clamp01(s.wetGloss ?? WET_GLOSS));
      const wind = input.wind ?? null;
      share.value.set(
        clamp01(s.verticalWetting ?? 0.35),
        clamp01(s.windwardWetting ?? 0) * clamp01(wind?.strength ?? 0),
        wind?.direction[0] ?? 1,
        wind?.direction[1] ?? 0,
      );
    },
    /**
     * Terrain (the contribution order's wetness slot): colour, roughness and (with a normal node) the normal from its
     * geometric world normal; its layers' response and concavity when given, else the defaults.
     */
    nodes(color: Node, roughness: Node, baseNormal: Node) {
      const { positionWorld, transformNormalToView, vec4 } = TSL;
      const response = terrain?.response ?? defaultResponseNodes();
      const position = terrain?.position ?? positionWorld;
      const f = ownFactors(baseNormal);
      const c = vec4(color);
      return {
        color: vec4(look.color(c.rgb, f, response), c.a),
        roughness: look.roughness(roughness, f, response),
        glow: look.glow(f, response),
        normal: (normal: Node) => look.normal(normal, transformNormalToView(terrain?.geometryNormal ?? baseNormal), f, response, position),
      };
    },
  };
}

export type SurfaceCover = ReturnType<typeof createSurfaceCover>;

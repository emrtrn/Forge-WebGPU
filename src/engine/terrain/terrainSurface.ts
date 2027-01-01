// Ported from Forge WebGL engine/terrain/terrainSurface.ts @ forge-webgl-final (04b5fb23); docs/PORT_LOG.md §2.
/**
 * Vehicle surface response from terrain paint layers (TERRAIN_DEFORMATION Faz
 * 1b). Each paint layer may name a built-in physical material; a point's
 * response is the weight-blended profile of its layers, so grip and drag fade
 * across a mud/grass border instead of switching.
 *
 * World Terrain can also read the live World Environment at the contact.
 */
import {
  NEUTRAL_SURFACE_SAMPLE, surfaceSampleFromProfile, softGroundParameter,
  type SurfaceSample, type VehicleSurfaceContact, type VehicleSurfaceProvider,
} from "../physics/surface/surfaceResponse.ts";
import type { VehicleVec3 } from "../physics/vehicle/vehicleTypes.ts";
import type { PhysicalMaterialDef } from "../physics/collision.ts";
import type { SurfaceDeformationSample } from "../physics/surface/surfaceDeformationSample.ts";
import { LAYER_WEATHER_DEFAULTS, resolveLayerWeather, type LayerWeather } from "../environment/layerWeather.ts";
import { localWeather } from "./terrainWeatherPaint.ts";
import { snowWear, type SnowWear, type WheelSnow } from "../environment/snowTraffic.ts";
import type { SurfaceCondition } from "../environment/surfaceCondition.ts";
import { wetShare, type SurfacePattern, type SurfaceResponseSettings, type SurfaceWind } from "../environment/surfaceResponse.ts";
import { sampleSnowSurface, snowCoverDepth, snowGripShare } from "../environment/snowSurface.ts";
import { terrainSnowSlope } from "../environment/terrainSnow.ts";

import type { Vec3 } from "../../core/index.ts";
import { createCoastSampler } from "./coastSampler.ts";
import type { CoastSegmentKind } from "./terrainGeologyCoast.ts";
import { terrainFaceNormalAt, terrainHeightAt, terrainLayerWeightsAt, terrainTileAddressAt, type TerrainTileLookup } from "./terrainHeightQuery.ts";
import { createFormationSampler, createGeologySampler, GEOLOGY_EXCLUSION_THRESHOLD, type GeologyFormation,
  type GeologyInfluence, type TerrainGeologySelection } from "./terrainGeology.ts";
import type { WorldTerrainDocument } from "./terrainLoader.ts";
import { resolveTerrainPhysicalMaterial, resolveTerrainWetPhysicalMaterial, type TerrainPhysicalMaterialOverrides } from "./terrainPhysicalMaterial.ts";
import { TERRAIN_RENDER_LAYERS } from "./terrainRenderData.ts";
import { terrainTileNormalXZAt, worldTerrainRenderSource } from "./terrainRenderSource.ts";
import { tileKey, type WorldTerrainDef } from "./terrainTypes.ts";

export type TerrainSurfaceResult =
  | { status: "outside" }
  | { status: "unloaded"; tile: string }
  | {
    status: "ready";
    tile: string;
    height: number;
    normal: Vec3;
    /** Weights in definition layer order. Includes recorded paint and spline edits. */
    weights: number[];
    geology: TerrainGeologySelection | null;
    influence: Readonly<GeologyInfluence>;
    /** Generated footprint in the terrain frame. Moving a rock actor leaves the marker in place. */
    formation?: GeologyFormation["kind"];
    coast?: { kind: CoastSegmentKind; rocky: boolean };
    excludesPlacement: boolean;
  };

/** Height, normal and weights describe the ground under the rock. Ask physics for the walkable rock surface. */
export function createTerrainSurfaceQuery(terrainId: string, def: WorldTerrainDef, tiles: TerrainTileLookup) {
  const declared = new Set(def.tiles.map(({ key }) => key));
  const geologyAt = createGeologySampler(def.geology);
  const formationAt = createFormationSampler(def.geology);
  const shore = def.geology?.coast;
  const sampler = shore && createCoastSampler(shore.shoreSeed, shore, def.geology?.offset);
  return (id: string, x: number, z: number): TerrainSurfaceResult => {
    if (id !== terrainId) return { status: "outside" };
    const address = terrainTileAddressAt(def, x, z, (tx, tz) => declared.has(tileKey(tx, tz)));
    if (!address) return { status: "outside" };
    const [tx, tz] = address;
    const key = tileKey(tx, tz);
    const tile = tiles.tile(tx, tz);
    if (!tile) return { status: "unloaded", tile: key };
    // Stick to the declared owner at a seam so a neighbour entering memory cannot change the normal.
    const owner = { tile: (cx: number, cz: number) => cx === tx && cz === tz ? tile : undefined };
    const influence = geologyAt(x, z);
    const formation = formationAt(x, z);
    const coast = sampler?.sample(x, z);
    return {
      status: "ready", tile: key,
      height: terrainHeightAt(def, owner, x, z)!,
      normal: terrainFaceNormalAt(def, owner, x, z)!,
      weights: terrainLayerWeightsAt(def, owner, x, z)!,
      geology: def.geology?.selection ?? null,
      influence,
      ...(formation ? { formation } : {}),
      ...(coast ? { coast } : {}),
      excludesPlacement: formation !== undefined || !!coast?.rocky || influence.exclusion >= GEOLOGY_EXCLUSION_THRESHOLD,
    };
  };
}

export interface TerrainSurfaceSource {
  /** Physical material id per paint layer (`null` = neutral), aligned with `weightsAt`. */
  readonly physicalMaterials: readonly (string | null)[];
  readonly physicalMaterialOverrides?: readonly (TerrainPhysicalMaterialOverrides | undefined)[];
  readonly layerWeather?: readonly LayerWeather[];
  /** Writes the layer weights under a world point into `out`; false off the terrain. */
  weightsAt(point: VehicleVec3, out: number[]): boolean;
  localWeatherAt?(point: VehicleVec3, weather: TerrainContactWeather): TerrainContactWeather;
  weatherPointAt?(point: VehicleVec3, snow: boolean): TerrainWeatherPoint | null;
}

interface TerrainWeatherPoint {
  readonly snowRoad?: boolean;
  readonly snowDeck?: string | undefined;
  readonly snowJoin?: boolean;
  readonly position: VehicleVec3;
  readonly normal: VehicleVec3;
  readonly wornSnow?: (depth: number, wear: SnowWear) => WheelSnow | null;
  readonly snowNormalY: number;
  readonly hollow: number;
  readonly road?: number;
}

export interface TerrainContactWeather {
  readonly surface: Readonly<Pick<SurfaceCondition, "snowDepth" | "snowCoverage" | "wetness"> & Partial<SurfaceCondition>>;
  readonly settings: SurfaceResponseSettings & Partial<SurfacePattern>;
  readonly wind?: SurfaceWind | null | undefined;
  readonly sheltered?: (point: VehicleVec3, normal: VehicleVec3) => boolean;
  /** Under a lake, a river, the sea or a puddle: takes no snow and is soaked whatever the weather. */
  readonly submerged?: (point: VehicleVec3) => boolean;
}

// SurfaceDeformationSample was declared here in Forge; physics owns it now
// (src/engine/physics/surface/surfaceDeformationSample.ts).

type DeformationProfile = NonNullable<PhysicalMaterialDef["deformation"]>;

function deformationProfile(material: PhysicalMaterialDef | null): DeformationProfile | null {
  const profile = material?.deformation;
  return profile && profile.maxDepth > 0 ? profile : null;
}

/** Per-layer physical material ids, or `null` when no layer has one. */
export function terrainLayerPhysicalMaterials(
  layers: readonly { readonly physicalMaterial?: string | null }[],
): (string | null)[] | null {
  const ids = layers.map((layer) => layer.physicalMaterial || null);
  return ids.some((id) => id !== null) ? ids : null;
}

/** A multi-tile World Terrain in world space; reads the document's live (streamed) tile map. */
export function worldTerrainSurfaceSource({ def, tiles }: WorldTerrainDocument, includeNeutral = false): TerrainSurfaceSource | null {
  const physicalMaterials = includeNeutral ? def.layers.map((layer) => layer.physicalMaterial || null) : terrainLayerPhysicalMaterials(def.layers);
  if (!physicalMaterials) return null;
  const lookup = worldTerrainRenderSource(def, tiles);
  return {
    physicalMaterials,
    physicalMaterialOverrides: def.layers.map((layer) => layer.physicalMaterialOverrides),
    layerWeather: def.layers.map((layer, index) => resolveLayerWeather({ weather: layer.weather, physicalMaterial: physicalMaterials[index] ?? null })),
    weightsAt: (point, out) => terrainLayerWeightsAt(def, lookup, point[0], point[2], out) !== null,
    localWeatherAt(point, weather) {
      const [x, , z] = point;
      const address = terrainTileAddressAt(def, x, z, (tx, tz) => lookup.tile(tx, tz) !== undefined);
      if (!address) return weather;
      const tile = lookup.tile(...address)!;
      if (!tile.weatherPaint) return weather;
      const gx = (x - def.origin[0]) / def.spacing - tile.x * def.tileQuads;
      const gz = (z - def.origin[2]) / def.spacing - tile.z * def.tileQuads;
      return { ...weather, surface: localWeather(weather.surface, tile.weatherPaint, tile.size, tile.size, gx, gz) };
    },
    weatherPointAt(point, snow) {
      const [x, , z] = point;
      const address = terrainTileAddressAt(def, x, z, (tx, tz) => lookup.tile(tx, tz) !== undefined);
      if (!address) return null;
      const [tx, tz] = address;
      const tile = lookup.tile(tx, tz)!;
      const gx = (x - def.origin[0]) / def.spacing - tx * def.tileQuads;
      const gz = (z - def.origin[2]) / def.spacing - tz * def.tileQuads;
      const at = (sx: number, sz: number) => terrainTileNormalXZAt(lookup, tile, sx, sz);
      const [nx, nz] = at(gx, gz);
      const ny = Math.sqrt(Math.max(1 - nx * nx - nz * nz, 0));
      const edge = Math.min(gx, gz, def.tileQuads - gx, def.tileQuads - gz);
      const slope = snow ? terrainSnowSlope(gx, gz, edge, def.spacing, at) : null;
      return {
        position: [x, terrainHeightAt(def, lookup, x, z)!, z],
        normal: [nx, ny, nz],
        snowNormalY: slope?.normalY ?? ny, hollow: slope?.hollow ?? 0,
      };
    },
  };
}

const SNOW_SAMPLE = surfaceSampleFromProfile(resolveTerrainPhysicalMaterial("snow"));

/** Compacted snow still slides sideways and supports the tyre at its drawn height.
 * Only the loose fraction piles up ahead of it at speed. */
function trafficSnowProfile(packing: number): SurfaceSample {
  if (packing <= 0) return SNOW_SAMPLE;
  const loose = 1 - packing;
  const soil = SNOW_SAMPLE.softGround!;
  return {
    ...SNOW_SAMPLE,
    tractionCoefficient: SNOW_SAMPLE.tractionCoefficient! * loose + .55 * packing,
    rollingResistance: SNOW_SAMPLE.rollingResistance * loose + .018 * packing,
    softGround: { ...soil, ploughResistance: soil.ploughResistance * loose,
      highSpeedResistance: (soil.highSpeedResistance ?? 0) * loose ** 2 },
  };
}

interface SurfaceContribution {
  readonly materialId: string | null;
  readonly profile: SurfaceSample;
  readonly weight: number;
}

/**
 * Blends layer samples by weight; the same result as `resolveSurfaceSample`
 * over the weighted ids, with each layer's profile resolved once per source.
 */
export class TerrainSurfaceSampler {
  private readonly wear = snowWear({}, {});
  private readonly layerSamples: readonly SurfaceSample[];
  private readonly layerProfiles: readonly (DeformationProfile | null)[];
  private readonly layerWeather: readonly LayerWeather[];
  private readonly wetSamples: readonly (SurfaceSample | null)[];
  private readonly wetProfiles: readonly (DeformationProfile | null)[];
  private readonly weights: number[] = [];
  private readonly readWeather: () => TerrainContactWeather | null;

  // Constructor parameter properties in Forge, spelled out here (this repo
  // allows only erasable TypeScript syntax: Node type stripping).
  readonly source: TerrainSurfaceSource;
  constructor(source: TerrainSurfaceSource, readWeather: () => TerrainContactWeather | null = () => null) {
    this.source = source;
    this.readWeather = readWeather;
    const profiles = source.physicalMaterials.map((id, index) => resolveTerrainPhysicalMaterial(id, source.physicalMaterialOverrides?.[index]));
    this.layerSamples = profiles.map(surfaceSampleFromProfile);
    this.layerWeather = source.layerWeather ?? source.physicalMaterials.map((physicalMaterial) => resolveLayerWeather({ physicalMaterial }));
    const wetProfiles = this.layerWeather.map(({ wetPhysicalMaterial }, index) =>
      resolveTerrainWetPhysicalMaterial(source.physicalMaterials[index], wetPhysicalMaterial));
    this.wetSamples = wetProfiles.map((material) => material ? surfaceSampleFromProfile(material) : null);
    this.layerProfiles = profiles.map(deformationProfile);
    this.wetProfiles = wetProfiles.map(deformationProfile);
  }

  /** Whether any layer can be deformed at all; a terrain of only grippy layers never stamps tracks. */
  get deformable(): boolean {
    return this.layerProfiles.some(Boolean) || this.wetProfiles.some(Boolean);
  }

  /** Open ground above water, which rain and snow reach. */
  private weatherGround(point: VehicleVec3, weather: TerrainContactWeather, snow: boolean): TerrainWeatherPoint | null {
    const ground = this.source.weatherPointAt?.(point, snow);
    return !ground || weather.sheltered?.(ground.position, ground.normal) ? null : ground;
  }

  private weatherAt(point: VehicleVec3) {
    const weather = this.readWeather();
    return weather && this.source.localWeatherAt ? this.source.localWeatherAt(point, weather) : weather;
  }

  private wetnessAt(ground: TerrainWeatherPoint, weather: TerrainContactWeather): number {
    return weather.surface.wetness * wetShare(ground.normal, weather.wind ?? null, weather.settings);
  }

  private layerWetShare(index: number, wetness: number): number {
    return this.wetSamples[index] ? wetness * (this.layerWeather[index] ?? LAYER_WEATHER_DEFAULTS).wetting : 0;
  }

  /** `null` off the terrain or where no deformable layer carries weight. */
  deformationAt(point: VehicleVec3): SurfaceDeformationSample | null {
    if (!this.deformable || !this.source.weightsAt(point, this.weights)) return null;
    const weather = this.wetSamples.some(Boolean) ? this.weatherAt(point) : null;
    const submerged = weather?.submerged?.(point) ?? false;
    const ground = weather && !submerged && weather.surface.wetness > 0 ? this.weatherGround(point, weather, false) : null;
    const wet = submerged ? 1 : ground && weather ? this.wetnessAt(ground, weather) : 0;
    let total = 0;
    let soft = 0;
    let maxDepth = 0;
    let compaction = 0;
    let digRate = 0;
    let recoveryRate = 0;
    let sinkResistance = 0;
    let wetness = 0;
    const accumulate = (profile: DeformationProfile | null | undefined, weight: number) => {
      if (!profile || weight <= 0) return;
      soft += weight;
      maxDepth += profile.maxDepth * weight;
      compaction += profile.compaction * weight;
      digRate += profile.digRate * weight;
      recoveryRate += profile.recoveryRate * weight;
      sinkResistance += profile.sinkResistance * weight;
      wetness += profile.wetness * weight;
    };
    this.weights.forEach((weight, index) => {
      if (!Number.isFinite(weight) || weight <= 0) return;
      total += weight;
      const wetWeight = weight * this.layerWetShare(index, wet);
      accumulate(this.layerProfiles[index], weight - wetWeight);
      accumulate(this.wetProfiles[index], wetWeight);
    });
    if (soft === 0) return null;
    return {
      deformability: soft / total,
      maxDepth: maxDepth / soft,
      compaction: compaction / soft,
      digRate: digRate / soft,
      recoveryRate: recoveryRate / soft,
      sinkResistance: sinkResistance / soft,
      wetness: wetness / total,
    };
  }

  /** `null` off the terrain; neutral where no layer carries weight. */
  sampleAt(point: VehicleVec3): SurfaceSample | null {
    return this.contactAt(point)?.profile ?? null;
  }

  /** Material for wheel effects and sound, from the same blend as grip. */
  dominantMaterialAt(point: VehicleVec3): string | null {
    return this.contactAt(point)?.materialId ?? null;
  }

  contactAt(point: VehicleVec3): VehicleSurfaceContact | null {
    if (!this.source.weightsAt(point, this.weights)) return null;
    const painted: (SurfaceContribution & { index: number })[] = [];
    let total = 0, bestWeight = 0, baseMaterial: string | null = null;
    this.weights.forEach((weight, index) => {
      if (!Number.isFinite(weight) || weight <= 0) return;
      const materialId = this.source.physicalMaterials[index] ?? null;
      total += weight;
      if (weight > bestWeight) {
        bestWeight = weight;
        baseMaterial = materialId;
      }
      painted.push({ index, materialId, profile: this.layerSamples[index] ?? NEUTRAL_SURFACE_SAMPLE, weight });
    });
    const baseProfile = blendSurface(painted, total);
    const baseContact: VehicleSurfaceContact = { profile: baseProfile, materialId: baseMaterial,
      terrain: { baseProfile, snowDepth: 0, snowShare: 0 } };
    const weather = this.weatherAt(point);
    if (!weather) return baseContact;
    const { surface, settings } = weather;
    const soaks = this.wetSamples.some((sample) => sample !== null);
    let snow = snowCoverDepth(surface, settings.snowSpread) > 0;
    if (!snow && !soaks) return baseContact;
    const submerged = weather.submerged?.(point) ?? false;
    if (submerged) snow = false;
    const wet = soaks && (submerged || surface.wetness > 0);
    if (!snow && !wet) return baseContact;
    const ground = submerged ? null : this.weatherGround(point, weather, snow);
    if (!submerged && !ground) return baseContact;

    let accepted = 0, renderWeight = 0;
    const renderLayers = Math.min(this.layerWeather.length, TERRAIN_RENDER_LAYERS);
    for (let i = 0; i < renderLayers; i += 1) {
      const weight = this.weights[i] ?? 0;
      if (!Number.isFinite(weight) || weight <= 0) continue;
      renderWeight += weight;
      accepted += weight * this.layerWeather[i]!.snowAccept;
    }
    const snowAccept = renderWeight > 0.0001 ? accepted / renderWeight : this.layerWeather[0]?.snowAccept ?? 1;
    const sample = snow && ground ? sampleSnowSurface(surface, settings, {
      position: ground.position, normalY: ground.snowNormalY, hollow: ground.hollow, snowAccept,
      ...(ground.road === undefined ? {} : { road: ground.road }),
    }) : null;
    const worn = sample && ground?.wornSnow && settings.snowTraffic
      ? ground.wornSnow(sample.depth, snowWear(surface, settings, this.wear)) : null;
    const snowDepth = worn?.depth ?? sample?.depth ?? 0;
    const snowProfile = trafficSnowProfile(worn?.packing ?? 0);
    const depthBlend = snowGripShare(snowDepth);
    const wetness = !wet ? 0 : ground ? this.wetnessAt(ground, weather) : 1;
    const live: SurfaceContribution[] = [];
    const substrate: SurfaceContribution[] = [];
    let snowWeight = 0, wetWeight = 0;
    for (const { index, materialId, profile, weight } of painted) {
      const response = this.layerWeather[index] ?? LAYER_WEATHER_DEFAULTS;
      const white = depthBlend * response.snowAccept;
      const wetSample = this.wetSamples[index];
      const wetShareOfBase = this.layerWetShare(index, wetness);
      if (white > 0) live.push({ materialId: "snow", profile: snowProfile, weight: weight * white });
      if (wetSample && wetShareOfBase > 0) {
        const soaked = { materialId: response.wetPhysicalMaterial, profile: wetSample, weight: weight * wetShareOfBase };
        substrate.push(soaked);
        live.push({ ...soaked, weight: soaked.weight * (1 - white) });
      }
      const dry = { materialId, profile, weight: weight * (1 - wetShareOfBase) };
      substrate.push(dry);
      live.push({ ...dry, weight: dry.weight * (1 - white) });
      snowWeight += weight * white;
      wetWeight += weight * wetShareOfBase;
    }
    // A zero-weight texel takes W7's first-layer snow acceptance over neutral ground.
    if (total === 0 && sample && depthBlend > 0) {
      total = 1;
      snowWeight = depthBlend * snowAccept;
      live.push({ materialId: "snow", profile: snowProfile, weight: snowWeight });
      live.push({ materialId: null, profile: baseProfile, weight: 1 - snowWeight });
    }
    if (snowWeight === 0 && wetWeight === 0) return baseContact;
    const byMaterial = new Map<string | null, number>([[baseMaterial, 0]]);
    for (const { materialId, weight } of live) byMaterial.set(materialId, (byMaterial.get(materialId) ?? 0) + weight);
    let materialId: string | null = baseMaterial;
    for (const [id, weight] of byMaterial) {
      if (weight > byMaterial.get(materialId)!) materialId = id;
    }
    const profile = blendSurface(live, total);
    return { profile, materialId,
      terrain: { baseProfile: wetWeight === 0 ? baseProfile : snowWeight === 0 ? profile : blendSurface(substrate, total),
        snowDepth, snowShare: snowWeight / total,
        ...(ground?.snowRoad ? { snowRoad: true } : {}),
        ...(ground?.snowDeck ? { snowDeck: ground.snowDeck, snowJoin: !!ground.snowJoin } : {}) } };
  }
}

function blendSurface(layers: readonly SurfaceContribution[], total: number): SurfaceSample {
  if (total === 0) return NEUTRAL_SURFACE_SAMPLE;
  let frictionSlipScale = 0;
  let sideFrictionScale = 0;
  let rollingResistance = 0;
  let deformability = 0;
  let tractionCoefficient = 0;
  let hasTractionCoefficient = false;
  let softWeight = 0;
  const softGround = { maxDepth: 0, compaction: 0, digRate: 0, sinkResistance: 0, ploughResistance: 0, ploughExponent: 0, rollingResistanceAtRest: 0, highSpeedResistance: 0, resistanceSpeedMps: 0 };
  for (const { weight, profile: sample } of layers) {
    if (weight <= 0) continue;
    const share = weight / total;
    frictionSlipScale += sample.frictionSlipScale * share;
    sideFrictionScale += sample.sideFrictionScale * share;
    rollingResistance += sample.rollingResistance * share;
    deformability += sample.deformability * share;
    tractionCoefficient += (sample.tractionCoefficient ?? 1) * share;
    hasTractionCoefficient ||= sample.tractionCoefficient !== undefined;
    if (sample.softGround && sample.deformability > 0) {
      softWeight += share;
      for (const key of Object.keys(softGround) as (keyof typeof softGround)[]) softGround[key] += softGroundParameter(sample.softGround, key) * share;
    }
  }
  if (softWeight > 0) for (const key of Object.keys(softGround) as (keyof typeof softGround)[]) softGround[key] /= softWeight;
  return { frictionSlipScale, sideFrictionScale, rollingResistance, deformability,
    ...(softWeight > 0 ? { softGround } : {}),
    ...(hasTractionCoefficient ? { tractionCoefficient } : {}) };
}

/**
 * Wheel provider that answers from a terrain's paint layers when the wheel
 * stands on a terrain collider with a surface source, and from `fallback`
 * (the collider's own physical material) everywhere else.
 */
export function createTerrainSurfaceProvider(
  samplerFor: (groundEntityId: string) => TerrainSurfaceSampler | null | undefined,
  fallback: VehicleSurfaceProvider,
): VehicleSurfaceProvider {
  return (vehicleEntityId, wheelIndex, groundEntityId, contactPoint, reportContact) => {
    const sampler = groundEntityId === null ? null : samplerFor(groundEntityId);
    if (!sampler) return fallback(vehicleEntityId, wheelIndex, groundEntityId, contactPoint, reportContact);
    const contact = sampler.contactAt(contactPoint);
    if (contact) reportContact?.(contact);
    return contact?.profile ?? NEUTRAL_SURFACE_SAMPLE;
  };
}

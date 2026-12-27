import { isJsonObject, type ActorDoc, type ActorId, type JsonObject, type Vec3 } from "../../core/index.ts";
import { terrainSplineToWorld } from "../terrain/terrainSplineData.ts";
import type { WorldTerrainDef } from "../terrain/terrainTypes.ts";
import { LAKE_SURFACE_WAVE_DEFAULTS, LAKE_WHEEL_RIPPLE_DEFAULTS } from "../water/lakePlacement.ts";
import { waterActor } from "../water/waterActor.ts";
import { eulerXyzQuaternion } from "./placements.ts";

export interface ImportWaterTerrain {
  readonly id: ActorId;
  readonly position: Vec3;
  readonly def: WorldTerrainDef;
}

const APPEARANCE: Readonly<Record<string, string>> = {
  shallowColor: "shallowColor", deepColor: "deepColor", absorptionDistance: "absorptionDistance",
  roughness: "roughness", surfaceRoughness: "roughness", foamStrength: "foamStrength", foamOpacity: "foamStrength",
  reflectionMode: "reflectionMode", reflectionQuality: "reflectionQuality", reflectionStrength: "reflectionStrength",
  causticsEnabled: "caustics",
};
// Forge resolves older lake records differently from the editor's new-lake profile.
const LAKE_APPEARANCE_DEFAULTS: JsonObject = {
  deepColor: "#234f4b", shallowColor: "#779a82", opacity: 0.35, bedVisibility: 0.9, absorptionDistance: 4,
  normalScale: 1, rippleSpeed: 0.15, surfaceStrength: 1, surfaceRoughness: 0.22, refractionStrength: 0.65,
  reflectionMode: "off", reflectionQuality: "medium", reflectionStrength: 0.34,
  shoreWetnessEnabled: false, shoreWetnessWidth: 1, shoreWetnessStrength: 0.65,
  shoreBlendDepth: 0.25, causticsEnabled: false,
  foamEnabled: false, foamOpacity: 0.7, foamWidth: 1, foamScale: 0.8, foamSpeed: 0.3,
  ...LAKE_SURFACE_WAVE_DEFAULTS,
};
const LAKE_FIELDS: Readonly<Record<string, string>> = {
  opacity: "opacity", bedVisibility: "bedVisibility", normalScale: "normalScale", rippleSpeed: "rippleSpeed",
  surfaceStrength: "surfaceStrength", refractionStrength: "refractionStrength", shoreBlendDepth: "shoreBlendDepth",
  shoreWetnessEnabled: "shoreWetness", shoreWetnessWidth: "shoreWetnessWidth", shoreWetnessStrength: "shoreWetnessStrength",
  foamWidth: "foamWidth", foamScale: "foamScale", foamSpeed: "foamSpeed",
  surfaceWaveHeight: "waveHeight", surfaceWaveLength: "waveLength", surfaceWavePeriod: "wavePeriod",
  surfaceWaveDirection: "waveDirection", surfaceWaveShoreDepth: "waveShoreDepth",
};
const LAKE_RIPPLE_FIELDS = {
  wheelRipplesEnabled: "enabled", wheelRippleStrength: "strength", wheelRippleSpeed: "speed", wheelRippleWidth: "width",
  wheelRippleWavelength: "wavelength", wheelRippleLifetime: "lifetime", wheelRippleInterval: "interval",
} as const;
/** What a river's Water Preset decides (features/water/schema.ts; the engine does not import features). */
const RIVER_LOOK = ["shallowColor", "deepColor", "absorptionDistance", "reflectionStrength"];
const CORE_FIELDS = ["schema", "kind", "mode", "coordinateSpace", "id", "name", "hidden", "locked", "terrainRef", "landscapeRef",
  "bounds", "seed", "surfaceLevel", "offshoreDepth", "offshorePolicy", "inlets", "openEdges", "waves", "appearance", "splineRef", "widthScale", "flowSpeed", "waveAmplitude"];

const number = (object: JsonObject, key: string): number | undefined => typeof object[key] === "number" && Number.isFinite(object[key]) ? object[key] as number : undefined;
const pair = (value: unknown): value is [number, number] => Array.isArray(value) && value.length === 2 && value.every(Number.isFinite);
const triple = (value: unknown): value is Vec3 => Array.isArray(value) && value.length === 3 && value.every(Number.isFinite);

export function importWaterActors(layout: JsonObject, terrain: ReadonlyMap<string, ImportWaterTerrain>, actorId: (key: string) => ActorId,
  note: (field: string, count: number, phase: string) => void): ActorDoc[] {
  const actors: ActorDoc[] = [];
  const forms = [["oceanWaters", "ocean"], ["waterBodies", "lake"], ["riverWaters", "river"]] as const;
  for (const [field, kind] of forms) {
    const values = layout[field];
    if (values === undefined) continue;
    if (!Array.isArray(values)) { note(field, 1, "7 (invalid water list)"); continue; }
    for (const raw of values) {
      if (!isJsonObject(raw) || typeof raw.id !== "string") { note(`${field}[]`, 1, "7 (invalid water actor)"); continue; }
      const owner = terrain.get(String(kind === "river" ? raw.landscapeRef : raw.terrainRef));
      if (!owner) { note(`${field}[${raw.id}]`, 1, "7 (terrain reference not resolved)"); continue; }
      const from = isJsonObject(raw.appearance) ? raw.appearance : raw;
      const appearance = kind === "lake" ? { ...LAKE_APPEARANCE_DEFAULTS, ...from } : from;
      const data: Record<string, unknown> = { enabled: raw.hidden !== true };
      if (kind === "lake") {
        for (const [legacy, target] of Object.entries(LAKE_FIELDS)) data[target] = appearance[legacy];
        if (appearance.surfaceWavesEnabled === false) data.waveHeight = 0;
        const ripples: JsonObject = {};
        for (const legacy of Object.keys(LAKE_RIPPLE_FIELDS) as (keyof typeof LAKE_RIPPLE_FIELDS)[]) {
          const value = legacy === "wheelRipplesEnabled" && typeof from[legacy] === "boolean" ? from[legacy] : number(from, legacy);
          ripples[LAKE_RIPPLE_FIELDS[legacy]] = value ?? LAKE_WHEEL_RIPPLE_DEFAULTS[legacy];
        }
        data.wheelRipples = ripples;
      }
      for (const [legacy, target] of Object.entries(APPEARANCE)) {
        const value = appearance[legacy];
        if (value !== undefined) data[target] = legacy === "reflectionMode" && value === "sharedPlanar" ? (kind === "river" ? "ssr" : "planar") : value;
      }
      // A river with a look of its own keeps it; one without takes the engine's preset.
      if (kind === "river" && RIVER_LOOK.some((key) => data[key] !== undefined)) data.waterPreset = "custom";
      let [x, y, z] = owner.position;
      if (kind === "ocean") {
        if (raw.kind !== "ocean" || number(raw, "surfaceLevel") === undefined || !Array.isArray(raw.openEdges)) {
          note(`${field}[${raw.id}]`, 1, "7 (invalid Ocean fields)"); continue;
        }
        y = number(raw, "surfaceLevel")!;
        for (const key of ["offshoreDepth", "inlets", "openEdges", "waves"]) if (raw[key] !== undefined) data[key] = structuredClone(raw[key]);
        data.offshorePolicy = raw.offshorePolicy ?? "all";
      } else if (kind === "lake") {
        if (raw.kind !== "lake" || !pair(raw.seed) || number(raw, "surfaceLevel") === undefined) {
          note(`${field}[${raw.id}]`, 1, "7 (invalid Lake fields)"); continue;
        }
        [x, z] = raw.seed;
        y = number(raw, "surfaceLevel")!;
        if (isJsonObject(raw.bounds) && pair(raw.bounds.min) && pair(raw.bounds.max)) {
          const radius = Math.max(x - raw.bounds.min[0], raw.bounds.max[0] - x, z - raw.bounds.min[1], raw.bounds.max[1] - z);
          data.size = Math.min(256, Math.max(1, 2 * radius));
        }
        data.roughness = from.surfaceRoughness ?? from.roughness ?? appearance.surfaceRoughness;
        data.foamStrength = appearance.foamEnabled === true ? from.foamOpacity ?? from.foamStrength ?? appearance.foamOpacity : 0;
      } else {
        const original = owner.def.splines?.find((spline) => spline.id === raw.splineRef);
        const spline = original && (original.coordinateSpace === "world" ? original : terrainSplineToWorld(owner.def, original));
        const start = spline?.points[0]?.position;
        if (!start) { note(`${field}[${raw.id}]`, 1, "7 (spline reference not resolved)"); continue; }
        [x, y, z] = start;
        const authoredY = number(raw, "surfaceLevel");
        if (authoredY !== undefined) {
          const surfaceY = authoredY + (raw.coordinateSpace === "world" ? 0 : owner.position[1]);
          data.surfaceOffset = surfaceY - y;
          y = surfaceY;
        }
        data.spline = raw.splineRef;
        const shore = isJsonObject(raw.shoreWetness) ? raw.shoreWetness : {};
        data.shoreWetness = shore.enabled === true;
        data.shoreWetnessWidth = number(shore, "width") ?? 1;
        data.shoreWetnessStrength = number(shore, "strength") ?? 0.65;
        for (const key of ["widthScale", "flowSpeed"]) if (number(raw, key) !== undefined) data[key] = raw[key];
        if (number(raw, "waveAmplitude") !== undefined) data.waveHeight = raw.waveAmplitude;
      }

      const isLakeField = (key: string) => kind === "lake" && (key in LAKE_FIELDS || key in LAKE_RIPPLE_FIELDS || key === "surfaceWavesEnabled" || key === "foamEnabled");
      for (const key of Object.keys(raw)) if (!CORE_FIELDS.includes(key) && !(key in APPEARANCE) && !isLakeField(key) && !(kind === "river" && key === "shoreWetness")) note(`${field}[].${key}`, 1, "7 (water field pending)");
      if (from !== raw) for (const key of Object.keys(from)) {
        if (!(key in APPEARANCE) && !isLakeField(key)) note(`${field}[].appearance.${key}`, 1, "7 (water appearance pending)");
      }
      actors.push(waterActor(kind, actorId(`${kind}/${raw.id}`), typeof raw.name === "string" ? raw.name : raw.id, [x, y, z], owner, data, raw.locked === true));
    }
  }
  return actors;
}

export function importPlanarActors(layout: JsonObject, actorId: (key: string) => ActorId,
  materialAsset: ((id: string) => string | null) | undefined, note: (field: string, count: number, phase: string) => void): ActorDoc[] {
  const actors: ActorDoc[] = [];
  for (const [field, type] of [["reflectionPlanes", "forge.mirrorPlane@1"], ["reflectiveSurfaces", "forge.reflectiveSurface@1"]] as const) {
    const source = layout[field];
    if (source === undefined) continue;
    if (!Array.isArray(source)) { note(field, 1, "7 (invalid planar list)"); continue; }
    for (const raw of source) {
      if (!isJsonObject(raw) || typeof raw.id !== "string" || !triple(raw.position)) {
        note(`${field}[]`, 1, "7 (invalid planar actor)"); continue;
      }
      const rotation = triple(raw.rotation) ? raw.rotation : [0, 0, 0] as Vec3;
      const scale = number(raw, "scale") ?? 1;
      const component: Record<string, unknown> = {
        type, enabled: raw.hidden !== true, tint: raw.tint ?? raw.color ?? "#ffffff",
        quality: (number(raw, "resolution") ?? 256) >= 512 ? "high" : "medium",
      };
      if (type === "forge.reflectiveSurface@1") {
        if (typeof raw.material === "string") {
          component.material = materialAsset?.(raw.material) ?? null;
          if (!component.material) note(`${field}[].material=${raw.material}`, 1, "7 (material not resolved)");
        }
        const strength = number(raw, "reflectionStrength");
        if (strength !== undefined) component.strength = strength;
        for (const key of ["fresnelPower", "fresnelBias", "distortion"]) if (raw[key] !== undefined) component[key] = raw[key];
      }
      actors.push({ id: actorId(`planar/${raw.id}`), name: typeof raw.name === "string" ? raw.name : raw.id,
        class: null, parent: null, spatiallyLoaded: false, ...(raw.locked === true ? { locked: true } : {}),
        transform: { p: raw.position, r: eulerXyzQuaternion(...rotation), s: triple(raw.scale) ? raw.scale : [scale, scale, scale] },
        components: { reflection: component as unknown as import("../../core/index.ts").ComponentRecord },
      });
    }
  }
  return actors;
}

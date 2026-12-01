import { actorRef, array, assetRef, bool, color, createServiceKey, defineComponent, enumOf, num, object, text, type ActorId, type ComponentData } from "../../core/index.ts";

const appearance = {
  enabled: bool({ default: true }),
  shallowColor: color({ default: "#32a69a" }),
  deepColor: color({ default: "#073448" }),
  absorptionDistance: num({ min: 0.01, max: 100, default: 9 }),
  roughness: num({ min: 0.04, max: 1, default: 0.16 }),
  foamStrength: num({ min: 0, max: 2, default: 0.75 }),
  reflectionMode: enumOf(["off", "environment", "planar"], { default: "environment" }),
  reflectionQuality: enumOf(["low", "medium", "high"], { default: "medium" }),
  reflectionStrength: num({ min: 0, max: 2, default: 1 }),
  caustics: bool({ default: true }),
};

const shoreWetness = {
  shoreWetness: bool({ default: true }),
  shoreWetnessWidth: num({ min: 0.2, max: 4, default: 1, label: "Shore Wetness Width (m)" }),
  shoreWetnessStrength: num({ min: 0, max: 1, default: 0.65, label: "Shore Wetness Strength" }),
};

export const Ocean = defineComponent("forge.ocean", 1, {
  terrain: actorRef({ label: "Terrain" }),
  openEdges: array(enumOf(["west", "east", "north", "south"], { default: "west" }), { default: ["west", "east", "north", "south"] }),
  offshorePolicy: enumOf(["all", "connectedBoundary"], { default: "connectedBoundary" }),
  offshoreDepth: num({ min: 1, max: 10_000, default: 36 }),
  inlets: array(text(), { label: "River Mouth Splines" }),
  waves: object({
    windSpeed: num({ min: 1, max: 30, default: 9, label: "Wind Speed (m/s)" }),
    windDirection: num({ min: 0, max: 360, default: 20 }),
    fetchKm: num({ min: 1, max: 2000, default: 120 }),
    swellStrength: num({ min: 0, max: 2, default: 0.7 }),
    swellDirection: num({ min: 0, max: 360, default: 345 }),
    choppiness: num({ min: 0, max: 1.5, default: 0.85 }),
    seed: num({ min: 0, max: 4_294_967_295, default: 1337, step: 1 }),
  }),
  ...appearance,
}, { label: "Ocean", hint: "Y konumu deniz kotudur. Açık kenarlar denizle bağlantıyı belirler.", spatial: true });

export const Lake = defineComponent("forge.lake", 1, {
  terrain: actorRef({ label: "Terrain" }),
  size: num({ min: 1, max: 1024, default: 64, label: "Working Area (m)" }),
  waveHeight: num({ min: 0, max: 0.3, default: 0.02, label: "Wave Height (m)" }),
  waveLength: num({ min: 6, max: 40, default: 12, label: "Wave Length (m)" }),
  wavePeriod: num({ min: 2, max: 12, default: 5, label: "Wave Period (s)" }),
  waveDirection: num({ min: 0, max: 360, default: 30, label: "Wave Direction (°)" }),
  waveShoreDepth: num({ min: 0.1, max: 2, default: 0.5, label: "Wave Shore Depth (m)" }),
  bed: object({
    outlineSpline: text({ label: "Closed Terrain Spline" }),
    depth: num({ min: 0.1, max: 40, default: 3, label: "Bed Depth (m)" }),
    shoreSlope: num({ min: 1, max: 80, default: 30, label: "Shore Slope (°)" }),
    transition: num({ min: 0.1, max: 64, default: 4, label: "Transition (m)" }),
    shoreLayer: text({ label: "Shore Paint Layer" }),
    shorePaint: num({ min: 0, max: 1, default: 0.7, label: "Shore Paint Strength" }),
  }, { label: "Lake Bed" }),
  ...appearance,
  shallowColor: color({ default: "#779a82" }),
  deepColor: color({ default: "#234f4b" }),
  absorptionDistance: num({ min: 0.01, max: 100, default: 2 }),
  roughness: num({ min: 0.04, max: 1, default: 0.2 }),
  reflectionMode: enumOf(["off", "environment", "planar"], { default: "planar" }),
  reflectionStrength: num({ min: 0, max: 2, default: 0.34 }),
  opacity: num({ min: 0, max: 1, default: 0.35 }),
  bedVisibility: num({ min: 0, max: 1, default: 0.9 }),
  normalScale: num({ min: 0.05, max: 20, default: 1 }),
  surfaceStrength: num({ min: 0, max: 2, default: 2 }),
  rippleSpeed: num({ min: 0, max: 10, default: 2 }),
  refractionStrength: num({ min: 0, max: 2, default: 0.65 }),
  shoreBlendDepth: num({ min: 0, max: 2, default: 0.25 }),
  ...shoreWetness,
  foamStrength: num({ min: 0, max: 2, default: 0.7 }),
  foamWidth: num({ min: 0.2, max: 4, default: 1 }),
  foamScale: num({ min: 0.1, max: 10, default: 2 }),
  foamSpeed: num({ min: 0, max: 3, default: 2 }),
}, { label: "Lake", hint: "XZ konumu havza tohumu, Y konumu su kotudur.", spatial: true });

export const River = defineComponent("forge.river", 1, {
  terrain: actorRef({ label: "Terrain" }),
  spline: text({ label: "Terrain Spline" }),
  surfaceOffset: num({ min: -10_000, max: 10_000, default: 0, label: "Surface Offset (m)" }),
  widthScale: num({ min: 0.1, max: 4, default: 1 }),
  flowSpeed: num({ min: 0, max: 16, default: 1.2, label: "Flow Speed (m/s)" }),
  waveHeight: num({ min: 0, max: 0.3, default: 0.015, label: "Wave Height (m)" }),
  ...appearance,
  ...shoreWetness,
}, { label: "River", hint: "Terrain üzerindeki su spline'ını kullanır." });

export type OceanData = ComponentData<typeof Ocean>;
export type LakeData = ComponentData<typeof Lake>;
export type RiverData = ComponentData<typeof River>;

const mirrorFields = {
  enabled: bool({ default: true }),
  tint: color({ default: "#ffffff" }),
  quality: enumOf(["low", "medium", "high"], { default: "medium" }),
};
export const MirrorPlane = defineComponent("forge.mirrorPlane", 1, mirrorFields, { label: "Mirror Plane", spatial: true });
export const ReflectiveSurface = defineComponent("forge.reflectiveSurface", 1, {
  ...mirrorFields,
  material: assetRef({ assetType: "forge.material" }),
  strength: num({ min: 0, max: 1, default: 0.8 }),
  fresnelPower: num({ min: 0.1, max: 16, default: 5 }),
  fresnelBias: num({ min: 0, max: 1, default: 0.2 }),
  distortion: num({ min: 0, max: 1, default: 0.05 }),
}, { label: "Reflective Surface", spatial: true });

export const WaterStatusKey = createServiceKey<{
  get(actor: ActorId, component: string): string | undefined;
  preview?(enabled: boolean): void;
}>("forge.water.status");

export const LakeBedAuthoringKey = createServiceKey<{
  bake(actor: ActorId, component: string): Promise<string>;
}>("forge.water.bakeLakeBed");

import { actorRef, array, assetRef, bool, color, createServiceKey, defineComponent, defineJsonAssetType, enumOf, isJsonObject, num, object, text, vec3, vec4, type ActorId, type ComponentData, type FieldValues, type JsonAssetDoc, type JsonObject } from "../../core/index.ts";

const appearance = {
  enabled: bool({ default: true }),
  shallowColor: color({ default: "#32a69a" }),
  deepColor: color({ default: "#073448" }),
  absorptionDistance: num({ min: 0.01, max: 100, default: 9 }),
  roughness: num({ min: 0.04, max: 1, default: 0.16 }),
  foamStrength: num({ min: 0, max: 2, default: 0.75 }),
  reflectionStrength: num({ min: 0, max: 2, default: 1 }),
  caustics: bool({ default: true }),
};

/** The water plane's own capture of the scene: the ocean's and the lake's. A river falls along its course, so no plane fits it. */
const planarReflection = {
  reflectionMode: enumOf(["off", "environment", "planar"], { default: "planar" }),
  reflectionQuality: enumOf(["low", "medium", "high"], { default: "medium", hint: "Planar yansımanın çözünürlüğü; SSR'da ışının adım sayısı." }),
  reflectionRealtime: bool({ default: false, label: "Realtime Reflection", hint: "Planar yansıma her karede yeniden çizilir. Kapalıyken yalnız Reflection Interval aralığında çizilir, aradaki karelerde son görüntü dünyaya sabit kalır; çok daha ucuzdur." }),
  reflectionInterval: num({ min: 16, max: 1000, default: 50, step: 1, slider: [16, 500], label: "Reflection Interval (ms)", hint: "Realtime Reflection kapalıyken planar yansımanın iki çizimi arasındaki en kısa süre. Büyüdükçe ucuzlar; yansımadaki hareketli nesneler geriden gelir." }),
};

/** The water of a lake and a river (render/water/inlandWater.ts). */
const inlandLook = {
  ...appearance,
  shallowColor: color({ default: "#779a82" }),
  deepColor: color({ default: "#234f4b" }),
  absorptionDistance: num({ min: 0.01, max: 100, default: 2 }),
  roughness: num({ min: 0.04, max: 1, default: 0.2 }),
  opacity: num({ min: 0, max: 1, default: 0.35 }),
  bedVisibility: num({ min: 0, max: 1, default: 0.9 }),
  normalScale: num({ min: 0.05, max: 20, default: 1 }),
  surfaceStrength: num({ min: 0, max: 2, default: 2 }),
  refractionStrength: num({ min: 0, max: 2, default: 0.65 }),
  shoreBlendDepth: num({ min: 0, max: 2, default: 0.25 }),
};

const shoreWetness = {
  shoreWetness: bool({ default: true }),
  shoreWetnessWidth: num({ min: 0.2, max: 4, default: 1, label: "Shore Wetness Width (m)" }),
  shoreWetnessStrength: num({ min: 0, max: 1, default: 0.65, label: "Shore Wetness Strength" }),
};

// PLE-11: the shore wave (swash) and the caustics' sway, shared by the lake and the ocean (engine/water/shoreSwash.ts).
const shoreMotion = {
  causticSway: num({ min: 0, max: 1, default: 0.15, label: "Caustic Sway (m)", hint: "Dipteki kostik deseninin yüzey dalgasıyla git gel genliği. 0 deseni sabit tutar." }),
  shoreWaves: object({
    enabled: bool({ default: true, label: "Shore Waves", hint: "Su periyodik olarak çekilir, kıyı ıslaklık bandına doğru yükselir ve çekilirken köpük bırakır." }),
    runup: num({ min: 0, max: 1, default: 1, label: "Run-up", hint: "Dalganın kıyı ıslaklık bandının ne kadarına tırmandığı; 1 bandın üst sınırı." }),
    retreat: num({ min: 0.005, max: 0.5, default: 0.06, slider: [0.005, 0.3], label: "Retreat Depth (m)", hint: "Dalga çekilirken su çizgisinin açığa çıkardığı su derinliği." }),
    foam: num({ min: 0, max: 2, default: 1, label: "Left Foam", hint: "Çekilen suyun kıyıda bıraktığı köpüğün gücü." }),
    foamFade: num({ min: 0.2, max: 1, default: 0.5, label: "Foam Fade (s)", hint: "Bırakılan köpüğün sönme süresi." }),
  }, { label: "Shore Waves" }),
};

// The accepted Forge editor's new-lake preset, shared with Ocean.
const wheelRipples = object({
  enabled: bool({ default: true, hint: "Suya değen hareketli tekerleklerin yaydığı dalgalar." }),
  strength: num({ min: 0, max: 6, default: 3 }),
  speed: num({ min: 0.2, max: 5, default: 1.8, label: "Speed (m/s)" }),
  width: num({ min: 0.1, max: 2, default: 1, label: "Band Width (m)" }),
  wavelength: num({ min: 0.1, max: 2, default: 0.6, label: "Wavelength (m)" }),
  lifetime: num({ min: 0.2, max: 4, default: 4, label: "Lifetime (s)" }),
  interval: num({ min: 0.04, max: 1, default: 0.12, label: "Emission Interval (s)" }),
}, { label: "Wheel Ripples" });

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
  wheelRipples,
  ...appearance,
  ...planarReflection,
  ...shoreMotion,
}, { label: "Ocean", hint: "Y konumu deniz kotudur. Açık kenarlar denizle bağlantıyı belirler.", spatial: true });

export const Lake = defineComponent("forge.lake", 1, {
  terrain: actorRef({ label: "Terrain" }),
  size: num({ min: 1, max: 1024, default: 64, label: "Working Area (m)" }),
  waveHeight: num({ min: 0, max: 0.3, default: 0.02, label: "Wave Height (m)" }),
  waveLength: num({ min: 6, max: 40, default: 12, label: "Wave Length (m)" }),
  wavePeriod: num({ min: 2, max: 12, default: 5, label: "Wave Period (s)" }),
  waveDirection: num({ min: 0, max: 360, default: 30, label: "Wave Direction (°)" }),
  waveShoreDepth: num({ min: 0.1, max: 2, default: 0.5, label: "Wave Shore Depth (m)" }),
  ice: object({
    mode: enumOf(["withSnow", "always", "never"], { default: "withSnow", labels: { withSnow: "With Snow", always: "Always", never: "Never" }, hint: "Göl yerdeki karla, sürekli veya hiç donmaz." }),
    fullSnowDepth: num({ min: 0.01, max: 2, default: 0.15, label: "Full Freeze Snow Depth (m)", hint: "Gölün tümünü donduran kar kalınlığı." }),
    color: color({ default: "#8fb3b8", hint: "Sığdaki buzun rengi." }),
    deepColor: color({ default: "#0b2a33", label: "Deep Color", hint: "Derindeki buzun rengi." }),
    clarity: num({ min: 0.2, max: 30, default: 4, label: "Clarity (m)", hint: "Işığın buzlu suda ilerleme mesafesi." }),
    cracks: num({ min: 0, max: 1, default: 0.65, hint: "Buz çatlaklarının belirginliği." }),
    bubbles: num({ min: 0, max: 1, default: 0.5, hint: "Buz içindeki hava kabarcıklarının yoğunluğu." }),
    frost: num({ min: 0, max: 1, default: 0.22, hint: "Buz üstündeki kırağı miktarı." }),
    snowDust: num({ min: 0, max: 1, default: 0.15, label: "Snow Dust", hint: "Rüzgârın buzda bıraktığı ince kar izleri." }),
    roughness: num({ min: 0.02, max: 1, default: 0.1, hint: "Buz yansımasının bulanıklığı." }),
    reflection: num({ min: 0, max: 2, default: 0.8, hint: "Buz yüzeyindeki yansımanın gücü." }),
    detailScale: num({ min: 0.2, max: 5, default: 1, label: "Detail Scale", hint: "Buz deseninin ölçeği." }),
  }, { label: "Ice" }),
  wheelRipples,
  bed: object({
    outlineSpline: text({ label: "Closed Terrain Spline" }),
    depth: num({ min: 0.1, max: 40, default: 3, label: "Bed Depth (m)" }),
    shoreSlope: num({ min: 1, max: 80, default: 30, label: "Shore Slope (°)" }),
    transition: num({ min: 0.1, max: 64, default: 4, label: "Transition (m)" }),
    shelfWidth: num({ min: 0, max: 200, default: 0, slider: [0, 40], label: "Shelf Width (m)", hint: "Kıyıdan içeri sığ kıyı rafının genişliği; 0 kapalı (yatak kıyıdan eğimiyle iner). Sazlık ve nilüfer bu rafta büyür." }),
    shelfDepth: num({ min: 0.1, max: 10, default: 1, slider: [0.2, 3], label: "Shelf Depth (m)", hint: "Rafın dış kenarındaki derinlik; ardından yatak eğimiyle dibe iner." }),
    shoreLayer: text({ label: "Shore Paint Layer" }),
    shorePaint: num({ min: 0, max: 1, default: 0.7, label: "Shore Paint Strength" }),
  }, { label: "Lake Bed" }),
  ...inlandLook,
  reflectionStrength: num({ min: 0, max: 2, default: 1, hint: "1 gerçek suyun yansımasıdır." }),
  ...planarReflection,
  // The screen's reflection too (render/water/waterSsr.ts).
  reflectionMode: enumOf(["off", "environment", "planar", "ssr"], {
    default: "planar", labels: { off: "Off", environment: "Environment", planar: "Planar", ssr: "SSR" },
    hint: "Environment yalnız gökyüzünü yansıtır. Planar sahneyi su düzleminden yeniden çizer. SSR ekranda görünenleri yansıtır, ekran dışında gökyüzüne döner; kalite profilinin su kalitesi Low iken kapanır.",
  }),
  rippleSpeed: num({ min: 0, max: 10, default: 2 }),
  ...shoreWetness,
  foamStrength: num({ min: 0, max: 2, default: 0.7 }),
  foamWidth: num({ min: 0.2, max: 4, default: 1 }),
  foamScale: num({ min: 0.1, max: 10, default: 2 }),
  foamSpeed: num({ min: 0, max: 3, default: 2, hint: "Köpüğün açık sudan kıyıya doğru akış hızı." }),
  ...shoreMotion,
}, { label: "Lake", hint: "XZ konumu havza tohumu, Y konumu su kotudur.", spatial: true });

/** The river's look before it shared the lake's water: a value nobody changed takes the new default. */
const FIRST_RIVER_LOOK: Readonly<Record<string, unknown>> = { shallowColor: "#32a69a", deepColor: "#073448", absorptionDistance: 9, roughness: 0.16, reflectionStrength: 1, reflectionMode: "planar" };
const PLANAR_ONLY = ["reflectionRealtime", "reflectionInterval"];

/** The colour and clarity of a river's water (PRE-09c): what a preset decides. */
export interface RiverWaterLook {
  readonly shallowColor: string;
  readonly deepColor: string;
  readonly absorptionDistance: number;
  readonly bedVisibility: number;
  readonly opacity: number;
  readonly reflectionStrength: number;
}
export const RIVER_WATER_PRESETS = ["clearMountain", "naturalRiver", "forestWater", "sedimentRiver"] as const;
export type RiverWaterPreset = (typeof RIVER_WATER_PRESETS)[number];
export const RIVER_WATER_LOOKS: Readonly<Record<RiverWaterPreset, RiverWaterLook>> = {
  clearMountain: { shallowColor: "#829e83", deepColor: "#2c534b", absorptionDistance: 1.9, bedVisibility: 0.87, opacity: 0.36, reflectionStrength: 0.38 },
  naturalRiver: { shallowColor: "#8a9872", deepColor: "#354e40", absorptionDistance: 1.35, bedVisibility: 0.75, opacity: 0.42, reflectionStrength: 0.4 },
  forestWater: { shallowColor: "#827e4f", deepColor: "#323f28", absorptionDistance: 1.23, bedVisibility: 0.72, opacity: 0.44, reflectionStrength: 0.4 },
  sedimentRiver: { shallowColor: "#a39a73", deepColor: "#565b40", absorptionDistance: 0.9, bedVisibility: 0.62, opacity: 0.48, reflectionStrength: 0.4 },
};
export const riverWaterLabels: Readonly<Record<RiverWaterPreset, string>> = {
  clearMountain: "Clear Mountain", naturalRiver: "Natural River", forestWater: "Forest Water", sedimentRiver: "Sediment River",
};
/** The fields a preset decides; a Custom river draws with its own. */
export const RIVER_WATER_LOOK_KEYS = ["shallowColor", "deepColor", "absorptionDistance", "bedVisibility", "opacity", "reflectionStrength"] as const satisfies readonly (keyof RiverWaterLook)[];
const NATURAL = RIVER_WATER_LOOKS.naturalRiver;

export const River = defineComponent("forge.river", 3, {
  terrain: actorRef({ label: "Terrain" }),
  spline: text({ label: "Terrain Spline" }),
  surfaceOffset: num({ min: -10_000, max: 10_000, default: 0, label: "Surface Offset (m)" }),
  widthScale: num({ min: 0.1, max: 4, default: 1 }),
  flowSpeed: num({ min: 0, max: 16, default: 1.2, label: "Flow Speed (m/s)" }),
  localFlow: bool({ default: false, label: "Local Flow", hint: "Su dar ve sığ kesitte hızlanır, geniş ve derin kesitte yavaşlar. Flow Speed ortalama kesitteki hızdır." }),
  waveHeight: num({ min: 0, max: 0.3, default: 0.015, label: "Wave Height (m)" }),
  bankFoam: num({ min: 0, max: 2, default: 1, slider: [0, 2], label: "Bank Foam", hint: "Kıyıda ve adacıkların suya bakan ucunda biriken ince köpük." }),
  obstacleFoam: num({ min: 0, max: 2, default: 1, slider: [0, 2], label: "Obstacle Foam", hint: "Taş, kütük ve köprü ayaklarında oluşan köpük ve arkalarında açılan iz." }),
  driftFoam: num({ min: 0, max: 2, default: 1, slider: [0, 2], label: "Drift Foam", hint: "Sığ geçişlerde oluşup akıntıyla taşınan köpük şeritleri ve öbekleri." }),
  currentMotion: num({ min: 0, max: 2, default: 1, slider: [0, 2], label: "Current Motion", hint: "Akıntının dalgacıkları, duran dalgalar ve derin yerdeki yüzey kabarmaları." }),
  calmPockets: num({ min: 0, max: 1, default: 1, slider: [0, 1], label: "Calm Pockets", hint: "Kıvrımın iç yakasında ve burunların arkasında su yavaşlar, köpük ve dalga azalır. 0 kapalı." }),
  // Falls are not stored: they are the spline's own steep stretches (engine/water/riverFalls.ts).
  waterfalls: object({
    enabled: bool({ default: true, hint: "Spline'ın 45 dereceden dik kesimleri şelale olarak çizilir." }),
    width: num({ min: 0.3, max: 2, default: 1, label: "Sheet Width", hint: "Su perdesinin genişliği; 1 dudaktaki su genişliği." }),
    foam: num({ min: 0, max: 1, default: 0.75, label: "Whitewater", hint: "Düşerken suyun ne kadar beyazladığı." }),
    breakup: num({ min: 0, max: 1, default: 0.45, hint: "Perdenin aşağı indikçe tellere ayrılması." }),
    strands: num({ min: 0.2, max: 4, default: 1, label: "Strand Density", hint: "Su tellerinin sıklığı; büyüdükçe teller incelir." }),
    plunge: num({ min: 0, max: 2, default: 1, label: "Plunge Foam", hint: "Suyun dibe çarptığı yerdeki köpük." }),
    spray: num({ min: 0, max: 2, default: 1, label: "Loose Strands", hint: "Perdeden kopup önünde düşen su telleri; 0 kapalı. Low kalitede çizilmez." }),
    mist: num({ min: 0, max: 2, default: 1, hint: "Dipten yükselen su sisinin yoğunluğu; 0 kapalı. Low kalitede çizilmez." }),
    mistSize: num({ min: 0.3, max: 3, default: 1, label: "Mist Size", hint: "Su sisi bulutlarının boyu." }),
    sprayBrightness: num({ min: 0, max: 4, default: 1, slider: [0, 2], label: "Spray Brightness", hint: "Tellerin ve su sisinin parlaklığı; rengi havanın ve sisin renginden gelir." }),
  }, { label: "Waterfalls" }),
  waterPreset: enumOf(["auto", ...RIVER_WATER_PRESETS, "custom"], {
    default: "auto", labels: { auto: "Auto", ...riverWaterLabels, custom: "Custom" }, label: "Water Preset",
    hint: "Suyun rengi ve berraklığı. Auto, River Ecosystem profilinin suyunu kullanır; profil yoksa Natural River. Nehir boyunca tek görünüm geçerlidir. Custom renk ve berraklık alanlarını açar.",
  }),
  ...inlandLook,
  shallowColor: color({ default: NATURAL.shallowColor }),
  deepColor: color({ default: NATURAL.deepColor }),
  absorptionDistance: num({ min: 0.01, max: 100, default: NATURAL.absorptionDistance }),
  bedVisibility: num({ min: 0, max: 1, default: NATURAL.bedVisibility }),
  opacity: num({ min: 0, max: 1, default: NATURAL.opacity }),
  reflectionStrength: num({ min: 0, max: 2, default: NATURAL.reflectionStrength }),
  reflectionMode: enumOf(["off", "environment", "ssr"], {
    default: "ssr", labels: { off: "Off", environment: "Environment", ssr: "SSR" },
    hint: "Environment yalnız gökyüzünü yansıtır. SSR ekranda görünen kıyıyı ve ağaçları da yansıtır, ekran dışında gökyüzüne döner; kalite profilinin su kalitesi Low iken kapanır.",
  }),
  reflectionQuality: enumOf(["low", "medium", "high"], { default: "medium", hint: "SSR ışınının adım sayısı." }),
  ...shoreWetness,
}, {
  label: "River", hint: "Terrain üzerindeki su spline'ını kullanır.",
  migrations: {
    1: (data) => Object.fromEntries(Object.entries(data).filter(([key, value]) => FIRST_RIVER_LOOK[key] !== value && !PLANAR_ONLY.includes(key))),
    // A river saved before the presets has its look in the file and keeps it.
    2: (data) => RIVER_WATER_LOOK_KEYS.some((key) => data[key] !== undefined) ? { ...data, waterPreset: "custom" } : data,
  },
});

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
  /** The preset a river's drawn water took; undefined for Custom and until it is built. */
  riverWater?(actor: ActorId, component: string): RiverWaterPreset | undefined;
  preview?(enabled: boolean): void;
}>("forge.water.status");

export const RiverReachProblemsKey = createServiceKey<Map<ActorId, readonly { id: string; reason: string }[]>>("forge.water.riverReachProblems");
export const RiverLockProblemsKey = createServiceKey<Map<ActorId, readonly { id: string; reason: string }[]>>("forge.water.riverLockProblems");
export const RiverInactiveProfilesKey = createServiceKey<Map<ActorId, string>>("forge.water.riverInactiveProfiles");
export const NO_RIVER_ISLAND = "Profil devre dışı. İki ıslak kolun çevrelediği kuru bir ada bulunamadı.";

export const LakeBedAuthoringKey = createServiceKey<{
  bake(actor: ActorId, component: string): Promise<string>;
}>("forge.water.bakeLakeBed");

// Procedural lake ecosystem (docs/planned/PLE_PROCEDURAL_LAKE_ECOSYSTEM_PLAN.md, PLE-01; K-PLE-1 / 2, user
// 2026-12-01). A profile (`*.lakeecosystem.json`) lists the layers: what grows, in which ecological zone and how
// dense. `forge.lakeEcosystem` on the lake's actor picks a profile, a seed, the shore band and a density per
// category. Nothing generated is saved: the layers compile to foliage rules with a water band
// (engine/water/ecosystem/lakeEcosystemRules.ts) and grow round the camera like the terrain's rules.

/** The density categories of the lake's Details (the plan's §5 PLE-08 controls). */
export const LAKE_ECOSYSTEM_CATEGORIES = ["shorePlants", "reeds", "waterLilies", "submerged", "duckweed", "rocks", "deadwood", "shoreTrees"] as const;
const categoryLabels = {
  shorePlants: "Shore Plants", reeds: "Reeds", waterLilies: "Water Lilies", submerged: "Submerged Plants",
  duckweed: "Duckweed", rocks: "Rocks and Stones", deadwood: "Deadwood", shoreTrees: "Shore Trees",
} satisfies Record<(typeof LAKE_ECOSYSTEM_CATEGORIES)[number], string>;
/** Ecological zones (plan §1): Z1 wet shore .. Z5 open water. */
export const LAKE_ECOSYSTEM_ZONES = ["shore", "shallow", "surface", "submerged", "open"] as const;

const band = (unit: string, slider: [number, number], defaults: { min: number; max: number; falloff: number }, hint: string) => object({
  enabled: bool({ default: false, hint: "Açıkken bölgenin bandı yerine bu band kullanılır." }),
  min: num({ min: -10_000, max: 10_000, default: defaults.min, slider, hint: `Alt sınır, ${unit}.` }),
  max: num({ min: -10_000, max: 10_000, default: defaults.max, slider, hint: `Üst sınır, ${unit}.` }),
  falloff: num({ min: 0, max: 100, default: defaults.falloff, slider: [0, Math.max(1, (slider[1] - slider[0]) / 4)], hint: `Band dışında sıfıra inen geçiş, ${unit}.` }),
}, { hint });

const LakeEcosystemLayer = object({
  id: text({ hint: "Katmanın kararlı kimliği: tohum ve yeniden üretim bununla izlenir." }),
  category: enumOf(LAKE_ECOSYSTEM_CATEGORIES, { default: "shorePlants", labels: categoryLabels, hint: "Gölün Details panelindeki hangi yoğunluk kaydırıcısına bağlı." }),
  zone: enumOf(LAKE_ECOSYSTEM_ZONES, { default: "shore", hint: "Ekolojik bölge: derinlik ve kıyı mesafesi bandı buradan gelir." }),
  foliageType: assetRef({ assetType: "forge.foliageType", hint: "Bu katmanın yerleştirdiği foliage türü." }),
  density: num({ min: 0, max: 10, default: 0.5, slider: [0, 2], hint: "Bölgenin tam uygun yerinde metrekare başına örnek." }),
  anchor: enumOf(["ground", "surface"], { default: "ground", hint: "Ground: dipte / zeminde köklü. Surface: su yüzeyinde yüzer (nilüfer yaprağı, su mercimeği)." }),
  orientation: enumOf(["default", "towardWater", "alongShore"], { default: "default", labels: { default: "Default", towardWater: "Toward Water", alongShore: "Along Shore" }, hint: "Modelin +X ucu suya doğru ya da kıyıya paralel döner. Default: foliage türünün dönüş ayarı kullanılır." }),
  groundInset: num({ min: 0, max: 5, default: 0, slider: [0, 1], label: "Ground Inset (m)", hint: "Ground çapalı modelin zemin temasını iyileştirmek için aşağı indirileceği mesafe, metre." }),
  depth: band("metre", [-5, 10], { min: 0, max: 1, falloff: 0.3 }, "Su yüzeyinin altındaki derinlik bandı (eksi: suyun üstü)."),
  distance: band("metre", [-30, 60], { min: -8, max: 0, falloff: 1.5 }, "Kıyıya imzalı uzaklık bandı (artı: suyun içi)."),
  shelter: band("0..1", [0, 1], { min: 0, max: 1, falloff: 0.1 }, "Korunaklılık bandı (0 açık su, 1 korunaklı koy)."),
  slope: object({
    min: num({ min: 0, max: 90, default: 0, hint: "En küçük eğim, derece." }),
    max: num({ min: 0, max: 90, default: 90, hint: "En büyük eğim, derece." }),
    falloff: num({ min: 0, max: 45, default: 0, hint: "Band dışında sıfıra inen geçiş, derece." }),
  }, { hint: "Zemin eğimi bandı." }),
  cluster: object({
    enabled: bool({ default: true, hint: "Bitkiler kümeler halinde büyür, aralarında boşluk kalır; ortalama yoğunluk aynı." }),
    spacing: num({ min: 0.5, max: 500, default: 10, slider: [1, 60], hint: "Küme merkezleri arası uzaklık, metre." }),
    radius: num({ min: 0.1, max: 250, default: 3, slider: [0.2, 30], hint: "Ortalama küme yarıçapı, metre." }),
    centre: bool({ default: false, label: "One per Cluster", hint: "Her kümenin merkezine tek örnek (büyük kaya): büyük küme büyük örnek alır, yoğunluk kullanılmaz; mesafe ve kaliteyle seyrelmez. Başka katmanlar Around ile çevresinde büyür." }),
    packing: num({ min: 0, max: 50, default: 0, slider: [0, 8], label: "Packing (m)", hint: "One per Cluster ile: kümede tek örnek yerine bu aralıkta sık bir alt ızgarada çok sayıda örnek (kaya topluluğu); ortada en büyükler, kenara doğru küçülür ve seyrelir. Stand üyeleri yuvaları paylaşır. 0: kümede bir." }),
  }, { hint: "Doğal kümelenme." }),
  around: object({
    layer: text({ default: "", label: "Around Layer", hint: "One per Cluster açık bir katmanın kimliği: bu katman onun örneklerinin çevresinde büyür, içine girmez. Boş: kapalı." }),
    inner: num({ min: 0, max: 50, default: 0.1, slider: [0, 3], label: "Keep Out (m)", hint: "Çapa örneğinin taban ana hattının dışında boş kalan pay, ölçeği 1 iken metre; örneğin ölçeğiyle büyür. Türün ana hattı yoksa merkezden ölçülür." }),
    outer: num({ min: 0, max: 100, default: 0, slider: [0, 12], label: "Reach (m)", hint: "Yoğunluk Keep Out'ta en yüksek, ana hattın bu kadar dışında sıfır; ölçeği 1 iken metre. 0: her yerde büyür, yalnız çapanın içine girmez." }),
  }, { hint: "Kompozisyon: büyük örneğin çevresi (taş, çakıl, yosun, nemli ot)." }),
  noise: object({
    amount: num({ min: 0, max: 1, default: 0, hint: "Yoğunluğu yamalara bölen gürültü (0 kapalı)." }),
    scale: num({ min: 1, max: 500, default: 20, hint: "Gürültü yamalarının boyu, metre." }),
  }, { hint: "Yoğunluk gürültüsü." }),
  edgeScale: num({ min: 0, max: 1, default: 1, hint: "Bandın kenarında ölçek çarpanı (1 değişmez)." }),
  stand: text({ default: "", label: "Stand", hint: "Aynı stand adını taşıyan katmanlar tek yerleşim ızgarasını ve ilk katmanın kümelerini paylaşır; kümeli standda her küme tek türü taşır (tek türlü öbekler). Boş: bağımsız katman." }),
  attachToStand: text({ default: "", label: "Attach to Stand", hint: "One per Cluster açık bir stand adı. Bu katman kendi ızgarası yerine standın zemin çapalarına bağlanır (ör. ağacın kökü)." }),
  avoidPaint: array(text(), { label: "Avoid Paint Layers", hint: "Bu zemin katmanlarından biri %15 veya üstüyse örnek yerleştirilmez." }),
  onPaint: text({ default: "", label: "On Paint Layer", hint: "Yalnız bu zemin katmanının boyandığı yerde büyür (ör. rivergravel). Arazide katman yoksa hiç yerleşmez. Boş: her zeminde." }),
  onPaintWeight: num({ min: 0, max: 1, default: 0.5, step: 0.01, slider: [0, 1], label: "On Paint Weight", hint: "On Paint Layer'ın aranan en az boya payı. 0: katman arazinin paletindeyse zeminin her yerinde (Avoid Paint Layers ile o boyanın yanında)." }),
}, { label: "Layer" });

export const LakeEcosystemProfileFields = {
  layers: array(LakeEcosystemLayer, { hint: "Profilin katmanları; büyük nesneler önce yazılmalı." }),
  openWater: num({ min: 0, max: 1, default: 0.7, slider: [0, 1], label: "Open Water", hint: "Göl yüzeyinin yüzen bitkilerden (nilüfer, su mercimeği) boş kalan en az payı. Yüzen katmanların beklenen örtüsü bunu aşarsa yoğunlukları birlikte düşürülür." }),
  submergedVisibility: num({ min: 0.005, max: 0.5, default: 0.05, slider: [0.01, 0.3], label: "Submerged Visibility", hint: "Submerged bölgesinin bittiği görünürlük: dibin yukarıdan bu paydan az göründüğü derinlikte (gölün Absorption Distance ve Bed Visibility değerinden) su altı katmanları biter, daha derine örnek üretilmez. Büyüdükçe bitkiler daha sığda kalır." }),
};

/** Version 1's bed mixed up to four materials by bands; version 2 keeps the first material and the edge. */
const singleBedMaterial = (data: JsonObject): JsonObject => {
  const bed = data.bed;
  if (!isJsonObject(bed)) return data;
  const { materials, sharpness: _sharpness, ...rest } = bed;
  const first = Array.isArray(materials) ? materials[0] : undefined;
  const material = isJsonObject(first) ? first.material : undefined;
  return { ...data, bed: { ...rest, ...(typeof material === "string" ? { material } : {}) } };
};

/** Version 2's bed surface (PLE-06a) went with its mesh (user decision 2026-12-09): the terrain's bed is drawn alone. */
const withoutBedSurface = (data: JsonObject): JsonObject => {
  const { bed: _bed, ...rest } = data;
  return rest;
};

export const LakeEcosystemProfileAssetType = defineJsonAssetType(
  "forge.lakeEcosystemProfile",
  3,
  { suffix: ".lakeecosystem.json", fields: LakeEcosystemProfileFields },
  { label: "Lake Ecosystem Profile", hint: "Göl ekosistemi profili: bölgelere göre bitki, kaya ve odun katmanları.", migrations: { 1: singleBedMaterial, 2: withoutBedSurface } },
);

export type LakeEcosystemProfileData = FieldValues<typeof LakeEcosystemProfileFields>;
export type LakeEcosystemProfileDoc = JsonAssetDoc<typeof LakeEcosystemProfileFields>;
export type LakeEcosystemLayerData = LakeEcosystemProfileData["layers"][number];

function categoryDensity<C extends string>(categories: readonly C[], labels: Record<C, string>) {
  const fields = Object.fromEntries(categories.map((category) => [category,
    num({ min: 0, max: 2, default: 1, step: 0.01, slider: [0, 2], label: labels[category], hint: "Yoğunluk çarpanı. 0 kapatır, 1 profilin yoğunluğunu kullanır, 2 iki katına çıkarır." })])) as Record<C, ReturnType<typeof num>>;
  return object(fields, { label: "Category Density", hint: "Kategori başına yoğunluk çarpanı." });
}

const layerDensity = (hint: string) => array(object({
  layer: text({ label: "Layer ID", hint: "Profildeki katmanın kimliği. Profil değişirse eşleşen kimlikler uygulanır." }),
  multiplier: num({ min: 0, max: 2, default: 1, step: 0.01, slider: [0, 2], label: "Density Multiplier", hint: "Kategori yoğunluğuyla birlikte uygulanır. 0 katmanı kapatır, 1 profilin değerini kullanır." }),
}, { label: "Layer" }), { label: "Layer Density", hint: `${hint} Bir standa bağlı katman (ör. ağaç kökleri) ağaçlarını izler. Bu katmanda yalnızca 0 etkilidir ve katmanı kapatır.` });

/**
 * Version 1 carried four bed materials (`bedMaterials`) and the old edge defaults; version 2 one `bedMaterial`.
 * An edge left off the override goes back to the new defaults.
 */
const singleLakeBedMaterial = (data: JsonObject): JsonObject => {
  const { bedMaterials, bedEdge, ...rest } = data;
  const first = isJsonObject(bedMaterials) ? bedMaterials.material1 : undefined;
  return {
    ...rest,
    ...(isJsonObject(bedEdge) && bedEdge.override === true ? { bedEdge } : {}),
    ...(typeof first === "string" && first ? { bedMaterial: first } : {}),
  };
};

/** Version 2's per-lake bed switch and overrides went with the bed mesh (user decision 2026-12-09). */
const withoutLakeBed = (data: JsonObject): JsonObject => {
  const { bed: _bed, bedMaterial: _material, bedEdge: _edge, ...rest } = data;
  return rest;
};

const brushMask = array(object({
  layer: text({ label: "Layer ID", hint: "Boş değer bütün katmanların yasak alanıdır." }),
  paint: text({ multiline: true, label: "Painted Cells" }),
  erase: text({ multiline: true, label: "Erased Cells" }),
}, { label: "Mask" }), { label: "Brush Mask Data", hint: "Fırçanın arazide kaydettiği 2 m hücreler. Hücre koordinatları x,z biçiminde boşlukla ayrılır." });

export const LakeEcosystem = defineComponent("forge.lakeEcosystem", 3, {
  enabled: bool({ default: true, label: "Enable", hint: "Gölün çevresinde prosedürel ekosistem üretilir." }),
  profile: assetRef({ assetType: "forge.lakeEcosystemProfile", hint: "Ekosistem profili: katmanlar ve bölgeleri." }),
  seed: num({ min: 0, max: 4294967295, default: 1, step: 1, hint: "Kararlı tohum: örnekler kaydedilmez, bundan yeniden kurulur." }),
  shoreWidth: num({ min: 0, max: 60, default: 8, slider: [0, 30], label: "Shore Width (m)", hint: "Nemli kıyı bandının sudan uzaklığı, metre." }),
  density: categoryDensity(LAKE_ECOSYSTEM_CATEGORIES, categoryLabels),
  layerDensity: layerDensity("Bu göldeki tekil katmanların yoğunluğu. Aynı kimlik tekrar ederse son değer uygulanır."),
  brushMask,
}, { label: "Lake Ecosystem", hint: "Gölün kıyısı, sığ suyu, yüzeyi ve dibi için prosedürel bitki ve nesne.", migrations: { 1: singleLakeBedMaterial, 2: withoutLakeBed } });

export type LakeEcosystemData = ComponentData<typeof LakeEcosystem>;

// Procedural river ecosystem (docs/planned/ForgeWebGPU_Procedural_River_Ecosystem.md, PRE-11a; K2, user
// 2026-12-18). The same split as the lake's: a profile (`*.riverecosystem.json`) lists the layers, the component
// on the river's actor picks one with a seed and the bank band. Only locks are saved. A river without the
// component has no ecosystem.

/** Ecological zones of a river: damp ground beside it, its shallow edge, its bed. */
export const RIVER_ECOSYSTEM_ZONES = ["bank", "margin", "channel"] as const;
export const RIVER_ECOSYSTEM_CATEGORIES = ["bankPlants", "reeds", "bankTrees", "rocks", "gravel", "deadwood", "floating", "submerged"] as const;
export const riverCategoryLabels = {
  bankPlants: "Bank Plants", reeds: "Reeds", bankTrees: "Bank Trees", rocks: "Rocks", gravel: "Gravel", deadwood: "Deadwood", floating: "Floating Plants", submerged: "Submerged Plants",
} satisfies Record<(typeof RIVER_ECOSYSTEM_CATEGORIES)[number], string>;

const { id: riverLayerId, category: _category, zone: _zone, shelter: _shelter, around: lakeAround, ...riverLayerPlacement } = LakeEcosystemLayer.fields;

const RiverEcosystemLayer = object({
  id: riverLayerId,
  landform: enumOf(["any", "island", "mainland"] as const, { default: "any", labels: { any: "Any", island: "Island", mainland: "Mainland" },
    hint: "Kuru zeminde yalnız doğrulanmış nehir adalarını veya yalnız ana karayı seçer. Any suyu da kapsar." }),
  category: enumOf(RIVER_ECOSYSTEM_CATEGORIES, { default: "bankPlants", labels: riverCategoryLabels, hint: "Nehrin Details panelinde katmanın bağlı olduğu yoğunluk kaydırıcısı." }),
  zone: enumOf(RIVER_ECOSYSTEM_ZONES, { default: "bank", hint: "Ekolojik bölge: Bank nemli kıyı, Margin sığ kenar, Channel yatak. Derinlik ve kıyı mesafesi bandı buradan gelir." }),
  ...riverLayerPlacement,
  alignToFlow: bool({ default: false, label: "Align to Flow", hint: "Tabanda köklenen bitkinin +X eksenini yerel akıntıya çevirir." }),
  streamHeight: num({ min: 0, max: 4, default: 0, label: "Root to Waterline (m)", hint: "Akıntıya hizalı, köklü yüzey bitkisinin tarifteki su çizgisi yüksekliği. Sıfırsa yüzey takibi kapalıdır." }),
  calm: band("0..1", [0, 1], { min: 0.5, max: 1, falloff: 0.15 }, "Durgunluk bandı (0 akıntı, 1 durgun cep). Yüzen bitkiler yalnız durgun ceplerde yetişir."),
  bend: band("-1..1", [-1, 1], { min: 0.2, max: 1, falloff: 0.2 }, "Kıvrım bandı: -1 dış kıyı (aşınma), 0 düz kesim, 1 iç kıyı (birikim)."),
  shelter: band("0..1", [0, 1], { min: 0.5, max: 1, falloff: 0.2 }, "Akıştan korunma bandı: 0 akıntının önü, 1 kıvrımın iç yakası ya da bir burnun hemen arkasındaki kuytu (dal ve yaprak burada birikir)."),
  around: object({
    ...lakeAround.fields,
    side: enumOf(["all", "downstream", "upstream"], { default: "all", labels: { all: "All Around", downstream: "Downstream", upstream: "Upstream" }, hint: "Reach ile: çapanın hangi yanında birikir. Downstream: akıntının arkasında kalan kuytu. Upstream: akıntının getirdiğinin takıldığı yan." }),
  }, { hint: "Kompozisyon: büyük örneğin çevresi (taş, çakıl, dal, yaprak)." }),
  restOnEnds: bool({ default: false, label: "Rest On Both Ends", hint: "Devrik gövde, dal ya da kıyı kökü tek noktanın eğimine değil iki ucuna oturur; oturmadığı yere yerleştirilmez. Türün End Contacts değeri gerekir." }),
  keepClear: bool({ default: false, label: "Keep Clear", hint: "One per Cluster ile: bu katmandan sonra yazılan katmanlar bu örneklerin içinde büyümez (devrik gövdenin içinden ot çıkmaz)." }),
}, { label: "Layer" });

export const RiverEcosystemProfileFields = {
  requiresIsland: bool({ default: false, label: "Requires Island", hint: "Profil yalnızca iki ıslak kolun çevrelediği kuru ada varsa çalışır." }),
  openWater: num({ min: 0, max: 1, default: 0.65, slider: [0, 1], label: "Open Water", hint: "Her durgun cepte yüzen bitkilerden arınmış kalacak su yüzeyinin oranı." }),
  waterPreset: enumOf(RIVER_WATER_PRESETS, { default: "naturalRiver", labels: riverWaterLabels, label: "River Water", hint: "Water Preset değeri Auto olan nehrin su rengi ve berraklığı. Nehrin ana profilinden alınır; Reach profilleri suyu değiştirmez." }),
  layers: array(RiverEcosystemLayer, { hint: "Profilin katmanları; büyük nesneler önce yazılmalı." }),
};

export const RiverEcosystemProfileAssetType = defineJsonAssetType(
  "forge.riverEcosystemProfile",
  1,
  { suffix: ".riverecosystem.json", fields: RiverEcosystemProfileFields },
  { label: "River Ecosystem Profile", hint: "Nehir ekosistemi profili: kıyı, sığ kenar ve yatak için bitki ve nesne katmanları." },
);

export type RiverEcosystemProfileData = FieldValues<typeof RiverEcosystemProfileFields>;

const reachEnd = (label: string) => object({
  x: num({ default: 0, label: "World X (m)", hint: "Dünya koordinatında X konumu." }),
  z: num({ default: 0, label: "World Z (m)", hint: "Dünya koordinatında Z konumu." }),
}, { label, hint: "Kesimin nehri izleyen ucu. Hat değiştiğinde en yakın geçerli noktaya bağlanır." });

const riverReach = object({
  id: text({ label: "Reach ID", hint: "Kesimin kalıcı ve nehir içinde benzersiz kimliği." }),
  name: text({ label: "Name", hint: "Kesimin görünen adı." }),
  enabled: bool({ default: true, label: "Enable", hint: "Kapalıyken kesimin ayarları saklanır." }),
  from: reachEnd("From"),
  to: reachEnd("To"),
  side: enumOf(["both", "left", "right"], { default: "both", label: "Side", labels: { both: "Both", left: "Left", right: "Right" }, hint: "Akış yönüne bakarken sol, sağ veya iki kıyı." }),
  profile: assetRef({ assetType: "forge.riverEcosystemProfile", label: "Profile", hint: "Boşsa nehrin profili kullanılır." }),
  variation: num({ min: 0, max: 9999, step: 1, default: 0, label: "Variation", hint: "0 nehrin desenini korur. Başka bir tam sayı yalnız bu kesimin desenini değiştirir." }),
  density: categoryDensity(RIVER_ECOSYSTEM_CATEGORIES, riverCategoryLabels),
}, { label: "Reach", hint: "Yoğunluklar nehrin kategori ve katman çarpanları üzerine uygulanır." });

const riverLock = object({
  id: text({ label: "Lock ID", hint: "Kilidin bu nehirde benzersiz kalıcı kimliği." }),
  layer: text({ label: "Layer ID", hint: "Örneğin üretildiği katman." }),
  foliageType: assetRef({ assetType: "forge.foliageType", label: "Foliage Type", hint: "Kilitlenen bitki veya nesne türü." }),
  position: vec3({ default: [0, 0, 0], label: "Position", hint: "Kilit anındaki dünya konumu." }),
  rotation: vec4({ default: [0, 0, 0, 1], label: "Rotation", hint: "Dünya dönüşü (X, Y, Z, W)." }),
  scale: vec3({ default: [1, 1, 1], label: "Scale", hint: "Örneğin üç eksendeki ölçeği." }),
  ground: num({ default: 0, label: "Ground (m)", hint: "Kilit anındaki arazi yüksekliği. Arazi değişirse örnek de aynı miktarda taşınır." }),
}, { label: "Lock" });

export const RiverEcosystem = defineComponent("forge.riverEcosystem", 1, {
  enabled: bool({ default: true, label: "Enable", hint: "Nehir boyunca prosedürel ekosistem üretilir. Açıkken arazinin kendi bitkileri bu nehrin suyunda büyümez." }),
  profile: assetRef({ assetType: "forge.riverEcosystemProfile", hint: "Ekosistem profili: katmanlar ve bölgeleri." }),
  seed: num({ min: 0, max: 4294967295, default: 1, step: 1, hint: "Kararlı tohum: örnekler kaydedilmez, bundan yeniden kurulur." }),
  bankWidth: num({ min: 0, max: 12, default: 5, slider: [0, 12], label: "Bank Width (m)", hint: "Nemli kıyı bandının sudan uzaklığı, metre." }),
  density: categoryDensity(RIVER_ECOSYSTEM_CATEGORIES, riverCategoryLabels),
  layerDensity: layerDensity("Bu nehirdeki tekil katmanların yoğunluğu. Aynı kimlik tekrar ederse son değer uygulanır."),
  reaches: array(riverReach, { label: "Reaches", hint: "Yerel ayarlar. Çakışan kesimlerde listedeki son etkin kesim önceliklidir." }),
  locks: array(riverLock, { label: "Lock Data", hint: "Yeniden üretimde yerini koruyacak örnekler." }),
  brushMask,
  reachBlend: num({ min: 0, max: 60, default: 12, label: "Reach Blend (m)", hint: "Kesim uçlarında iki desenin karıştığı aralığın uzunluğu. 0 keskin geçiş yapar." }),
  bendInfluence: num({ min: 0, max: 1, default: 1, step: 0.01, slider: [0, 1], label: "Curvature Influence", hint: "Nehir kıvrımının yerleşime etkisi. 0 kıvrımı yok sayar, 1 profilin kıvrım bandını kullanır." }),
  shelterInfluence: num({ min: 0, max: 1, default: 1, step: 0.01, slider: [0, 1], label: "Shelter Influence", hint: "Akıştan korunmanın yerleşime etkisi. 0 korunağı yok sayar, 1 profilin korunak bandını kullanır." }),
}, { label: "River Ecosystem", hint: "Nehrin kıyısı, sığ kenarı ve yatağı için prosedürel bitki ve nesne." });

export type RiverEcosystemData = ComponentData<typeof RiverEcosystem>;

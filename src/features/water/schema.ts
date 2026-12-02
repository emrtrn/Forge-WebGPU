import { actorRef, array, assetRef, bool, color, createServiceKey, defineComponent, defineJsonAssetType, enumOf, num, object, text, type ActorId, type ComponentData, type FieldValues, type JsonAssetDoc } from "../../core/index.ts";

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
    shelfWidth: num({ min: 0, max: 200, default: 0, slider: [0, 40], label: "Shelf Width (m)", hint: "Kıyıdan içeri sığ kıyı rafının genişliği; 0 kapalı (yatak kıyıdan eğimiyle iner). Sazlık ve nilüfer bu rafta büyür." }),
    shelfDepth: num({ min: 0.1, max: 10, default: 1, slider: [0.2, 3], label: "Shelf Depth (m)", hint: "Rafın dış kenarındaki derinlik; ardından yatak eğimiyle dibe iner." }),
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

// Procedural lake ecosystem (docs/planned/PLE_PROCEDURAL_LAKE_ECOSYSTEM_PLAN.md, PLE-01; K-PLE-1 / 2, user
// 2026-12-01). A profile (`*.lakeecosystem.json`) lists the layers: what grows, in which ecological zone and how
// dense. `forge.lakeEcosystem` on the lake's actor picks a profile, a seed, the shore band and a density per
// category. Nothing generated is saved: the layers compile to foliage rules with a water band
// (engine/water/ecosystem/lakeEcosystemRules.ts) and grow round the camera like the terrain's rules.

/** The density categories of the lake's Details (the plan's §5 PLE-08 controls). */
export const LAKE_ECOSYSTEM_CATEGORIES = ["shorePlants", "reeds", "waterLilies", "submerged", "duckweed", "rocks", "deadwood", "shoreTrees"] as const;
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
  category: enumOf(LAKE_ECOSYSTEM_CATEGORIES, { default: "shorePlants", hint: "Gölün Details panelindeki hangi yoğunluk kaydırıcısına bağlı." }),
  zone: enumOf(LAKE_ECOSYSTEM_ZONES, { default: "shore", hint: "Ekolojik bölge: derinlik ve kıyı mesafesi bandı buradan gelir." }),
  foliageType: assetRef({ assetType: "forge.foliageType", hint: "Bu katmanın yerleştirdiği foliage türü." }),
  density: num({ min: 0, max: 10, default: 0.5, slider: [0, 2], hint: "Bölgenin tam uygun yerinde metrekare başına örnek." }),
  anchor: enumOf(["ground", "surface"], { default: "ground", hint: "Ground: dipte / zeminde köklü. Surface: su yüzeyinde yüzer (nilüfer yaprağı, su mercimeği)." }),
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
}, { label: "Layer" });

// The lake bed surface (PLE-06a, K-PLE-3): a mesh over the terrain the lake covers, a few centimetres above it,
// mixing up to four materials by vertex weights from the lake's field (engine/water/ecosystem/lakeBedMesh.ts).
// It ends just under the water line; past the quality profile's distance the terrain's own bed shows.
const LakeBedSlot = object({
  material: assetRef({ assetType: "forge.material", hint: "Dip materyali (terrain katmanı gibi okunur: renk, normal, pürüzlülük dokusu; sıkıştırılmamış doku)." }),
  weight: num({ min: 0, max: 4, default: 1, slider: [0, 2], hint: "Bu materyalin ağırlık çarpanı; bantlarla çarpılır, sonra dört materyal toplamı 1'e bölünür." }),
  depth: band("metre", [-1, 20], { min: 0, max: 100, falloff: 0.3 }, "Derinlik bandı (açık değilse her derinlikte)."),
  distance: band("metre", [0, 60], { min: 0, max: 1000, falloff: 1 }, "Kıyıya uzaklık bandı, suyun içinde artı (açık değilse her yerde)."),
  shelter: band("0..1", [0, 1], { min: 0, max: 1, falloff: 0.1 }, "Korunaklılık bandı (0 açık su, 1 korunaklı koy)."),
  slope: object({
    min: num({ min: 0, max: 90, default: 0, hint: "En küçük eğim, derece." }),
    max: num({ min: 0, max: 90, default: 90, hint: "En büyük eğim, derece." }),
    falloff: num({ min: 0, max: 45, default: 0, hint: "Band dışında sıfıra inen geçiş, derece." }),
  }, { hint: "Dip eğimi bandı." }),
  noise: object({
    amount: num({ min: 0, max: 1, default: 0, hint: "Ağırlığı yamalara bölen gürültü (0 kapalı)." }),
    scale: num({ min: 0.5, max: 200, default: 8, slider: [1, 40], hint: "Gürültü yamalarının boyu, metre." }),
  }, { hint: "Materyal yamaları." }),
  rotation: num({ min: 0, max: 360, default: 0, slider: [0, 180], label: "Rotation (°)", hint: "Dokunun dünya üzerindeki yönü, derece (dalgalı kumun sırtları)." }),
}, { label: "Material" });

const LakeBed = object({
  enabled: bool({ default: false, hint: "Gölün dibine ayrı yüzey: terrain'in birkaç cm üstünde, aşağıdaki materyallerin karışımı." }),
  edgeStart: num({ min: 0, max: 1, default: 0.03, slider: [0, 0.3], label: "Edge Start (m)", hint: "Yüzeyin en sığ bittiği derinlik, metre: su çizgisinin hemen altı." }),
  edgeEnd: num({ min: 0, max: 2, default: 0.2, slider: [0, 0.6], label: "Edge End (m)", hint: "Kenarın düzensiz bandının derin ucu, metre: kenar bu iki derinlik arasında gürültüyle biter." }),
  edgeNoiseScale: num({ min: 0.05, max: 20, default: 0.8, slider: [0.1, 4], label: "Edge Noise Scale (m)", hint: "Kenar düzensizliğinin boyu, metre." }),
  sharpness: num({ min: 0.25, max: 8, default: 1, slider: [0.5, 4], hint: "Materyal geçişlerinin keskinliği (1 doğrusal karışım)." }),
  materials: array(LakeBedSlot, { hint: "En çok dört dip materyali; ilki hiçbir bandın tutmadığı yerde kullanılır." }),
}, { label: "Lake Bed", hint: "Göl dibi yüzeyi (cobble, dalgalı kum, tortu, çakıl)." });

export const LakeEcosystemProfileFields = {
  layers: array(LakeEcosystemLayer, { hint: "Profilin katmanları; büyük nesneler önce yazılmalı." }),
  bed: LakeBed,
};

export const LakeEcosystemProfileAssetType = defineJsonAssetType(
  "forge.lakeEcosystemProfile",
  1,
  { suffix: ".lakeecosystem.json", fields: LakeEcosystemProfileFields },
  { label: "Lake Ecosystem Profile", hint: "Göl ekosistemi profili: bölgelere göre bitki, kaya ve odun katmanları." },
);

export type LakeEcosystemProfileData = FieldValues<typeof LakeEcosystemProfileFields>;
export type LakeEcosystemProfileDoc = JsonAssetDoc<typeof LakeEcosystemProfileFields>;
export type LakeEcosystemLayerData = LakeEcosystemProfileData["layers"][number];

const categoryDensity = Object.fromEntries(LAKE_ECOSYSTEM_CATEGORIES.map((category) => [category,
  num({ min: 0, max: 2, default: 1, slider: [0, 2], hint: "Bu kategorideki katmanların yoğunluk çarpanı (1 profilin değeri; alan örtüsü değil)." })])) as
  Record<(typeof LAKE_ECOSYSTEM_CATEGORIES)[number], ReturnType<typeof num>>;

export const LakeEcosystem = defineComponent("forge.lakeEcosystem", 1, {
  enabled: bool({ default: true, hint: "Gölün çevresinde prosedürel ekosistem üretilir." }),
  profile: assetRef({ assetType: "forge.lakeEcosystemProfile", hint: "Ekosistem profili: katmanlar ve bölgeleri." }),
  seed: num({ min: 0, max: 4294967295, default: 1, step: 1, hint: "Kararlı tohum: örnekler kaydedilmez, bundan yeniden kurulur." }),
  shoreWidth: num({ min: 0, max: 60, default: 8, slider: [0, 30], label: "Shore Width (m)", hint: "Nemli kıyı bandının sudan uzaklığı, metre." }),
  bed: bool({ default: true, label: "Lake Bed", hint: "Profilin göl dibi yüzeyi çizilir (profilde açıksa)." }),
  // Per-lake bed overrides (PLE-06a): the profile's edge and slot materials for this lake only.
  bedEdge: object({
    override: bool({ default: false, label: "Override Edge", hint: "Açıkken profilin kenar ayarları yerine aşağıdakiler kullanılır (yalnız bu göl)." }),
    start: num({ min: 0, max: 2, default: 0.03, slider: [0, 1], label: "Edge Start (m)", hint: "Dibin en sığ bittiği derinlik, metre. Büyüdükçe dip kıyıdan daha içeride biter; arada terrain'in yatak katmanı görünür." }),
    end: num({ min: 0, max: 3, default: 0.2, slider: [0, 1.5], label: "Edge End (m)", hint: "Düzensiz kenar bandının derin ucu, metre: kenar Edge Start ile bu derinlik arasında gürültüyle biter." }),
    noiseScale: num({ min: 0.05, max: 20, default: 0.8, slider: [0.1, 4], label: "Edge Noise Scale (m)", hint: "Kenar düzensizliğinin boyu, metre." }),
  }, { label: "Lake Bed Edge", hint: "Dibin kıyıya doğru nerede bittiği." }),
  bedMaterials: object({
    material1: assetRef({ assetType: "forge.material", label: "Material 1", hint: "Profilin 1. dip materyalinin yerine (Temperate Forest Lake'te dalgalı kum: sığ su). Boş: profilinki. Dokular PNG / WebP olmalı." }),
    material2: assetRef({ assetType: "forge.material", label: "Material 2", hint: "Profilin 2. dip materyalinin yerine (Temperate Forest Lake'te çakıl: eğimli dip). Boş: profilinki." }),
    material3: assetRef({ assetType: "forge.material", label: "Material 3", hint: "Profilin 3. dip materyalinin yerine (Temperate Forest Lake'te cobble: açık, sığ kıyı). Boş: profilinki." }),
    material4: assetRef({ assetType: "forge.material", label: "Material 4", hint: "Profilin 4. dip materyalinin yerine (Temperate Forest Lake'te tortu: derin dip). Boş: profilinki." }),
  }, { label: "Lake Bed Materials", hint: "Dip materyallerini bu göl için değiştirir; nerede çıktıklarını profilin bantları belirler." }),
  density: object(categoryDensity, { hint: "Kategori başına yoğunluk çarpanı." }),
}, { label: "Lake Ecosystem", hint: "Gölün kıyısı, sığ suyu, yüzeyi ve dibi için prosedürel bitki ve nesne." });

export type LakeEcosystemData = ComponentData<typeof LakeEcosystem>;

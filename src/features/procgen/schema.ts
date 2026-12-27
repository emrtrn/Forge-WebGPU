// Procedural generation recipes (vegetation and props plan PG0 / PG1; user
// decisions 2026-11-11 and 2026-11-18): one schema-defined JSON asset type per
// generator, edited with the general data editor's form (A13). A recipe is
// small: the generator's parameters, the seed list (each seed one prototype),
// LOD targets, material and collision. Its output is ordinary persisted
// assets beside it (plan §5.2; written by the generation tool, never at run
// time). `generatorVersion` rises with every generator change that alters the
// output; the tool writes it.
//
// `forge.rockRecipe`: the rock generator's parameters
// (engine/procgen/rock/rockParams.ts, same ranges and defaults; its `seed`
// is each entry of `variants`). The dallanan generator's `forge.treeRecipe`
// comes with PG2.
//
// `forge.surfaceTextureRecipe` (PG1, user decision 2026-11-18; plan §6.6 the
// "noise stack" texture generator): tileable base colour, normal and ORM
// textures baked on the CPU (engine/procgen/texture/surfaceTexture.ts, same
// ranges). A material refers to the textures; the shader's share of the
// hybrid path (large-scale variation) is the material's `variation` group.

import { array, assetRef, bool, color, defineJsonAssetType, enumOf, num, object, text, vec2, vec3, type FieldValues, type JsonAssetDoc } from "../../core/index.ts";

export const ROCK_SHAPES = ["rounded", "angular", "chunks", "cliff", "outcrop", "ledge", "shelf"] as const;
export const RECIPE_COLLISIONS = ["none", "hull", "surface"] as const;

const foliagePlacementFields = (defaults: { readonly scaleMin?: number; readonly scaleMax?: number; readonly cullStart?: number; readonly cullEnd?: number } = {}) => object({
  scaleMin: num({ min: 0.001, max: 100, default: defaults.scaleMin ?? 1, slider: [0.1, 4], hint: "Üretilen foliage türünde örnek ölçeğinin alt sınırı (One per Cluster katmanında büyük küme büyük örnek)." }),
  scaleMax: num({ min: 0.001, max: 100, default: defaults.scaleMax ?? 1, slider: [0.1, 4], hint: "Örnek ölçeğinin üst sınırı." }),
  cullStart: num({ min: 0, max: 2000, default: defaults.cullStart ?? 0, slider: [0, 300], hint: "Solmanın başladığı uzaklık, metre (0 kapalı)." }),
  cullEnd: num({ min: 0, max: 2000, default: defaults.cullEnd ?? 0, slider: [0, 300], hint: "Örneklerin kaybolduğu uzaklık, metre (0 hiç kaybolmaz; küçük taş ve çakılda kısa tutun)." }),
  sink: num({ min: 0, max: 0.9, default: 0, label: "Sink Share", hint: "Örnek başına rastgele ek gömülme: en çok yüksekliğin bu payı, örneğin ölçeğiyle büyür. Türe metre olarak yazılır. 0 kapalı." }),
}, { hint: "Üretilen foliage türünün yerleşim ayarları; varsayılanlar türe yazılmaz." });

export const RockRecipeFields = {
  generatorVersion: num({ min: 1, default: 1, step: 1, hint: "Üreticinin çıktıyı değiştiren sürümü; üretim aracı yazar." }),
  variants: array(num({ min: 0, max: 4294967295, default: 1, step: 1, hint: "Bu tohum bir prototip üretir." }), {
    default: [1],
    hint: "Tohum listesi: her tohum ayrı bir kaya prototipi.",
  }),
  size: vec3({ default: [2, 2, 2], min: 0.01, max: 1000, step: 0.01, label: "Size (m)", hint: "Cliff, Outcrop, Ledge ve Shelf için sırasıyla uzunluk, yükseklik ve derinlik. Ledge: 6 × 2,5 × 3,2 m. Shelf: 12 × 3 × 8 m. Diğer biçimler için alt düzlemeden önceki yaklaşık çaplar, metre." }),
  shape: enumOf(ROCK_SHAPES, {
    default: "rounded",
    labels: { rounded: "Rounded", angular: "Angular", chunks: "Chunks", cliff: "Cliff", outcrop: "Outcrop", ledge: "Ledge", shelf: "Shelf" },
    hint: "Yuvarlak, köşeli, bloklu kaya, birleşebilen kaya duvarı (Cliff), kaya çıkıntısı (Outcrop), kaya basamağı (Ledge) veya alçak basamaklı kaya platformu (Shelf).",
  }),
  cuts: num({ min: 0, max: 64, default: 8, step: 1, hint: "Düzlem kesiği sayısı; köşeli yüzeyler." }),
  variance: num({ min: 0, max: 0.6, default: 0, hint: "Her tohumun eksen oranlarını bu payla değiştirir (0 hepsi aynı oranda)." }),
  chunks: object({
    countMin: num({ min: 1, max: 6, default: 1, step: 1, label: "Blocks Min", hint: "En az blok sayısı." }),
    countMax: num({ min: 1, max: 6, default: 3, step: 1, label: "Blocks Max", hint: "En çok blok sayısı." }),
    boxiness: num({ min: 0, max: 1, default: 0.7, label: "Boxiness", hint: "0 yuvarlak, 1 kutuya yakın." }),
    spread: num({ min: 0, max: 1, default: 0.6, label: "Spread", hint: "Yan blokların ana bloktan ne kadar uzaklaştığı." }),
    points: num({ min: 8, max: 96, default: 28, step: 1, label: "Points per Block", hint: "LOD0'da blok başına örnek nokta sayısı." }),
    jitter: num({ min: 0, max: 0.35, default: 0.08, label: "Jitter", hint: "Noktaların yarıçap boyunca kayma payı." }),
    creaseAngle: num({ min: 0, max: 180, default: 35, label: "Crease Angle", hint: "Bu açıyı aşan kenarlar keskin kalır (derece)." }),
  }, { hint: "Chunks biçiminin ayarları; başka biçimlerde kullanılmaz." }),
  strata: object({
    seed: num({ min: 0, max: 4294967295, default: 1, step: 1, hint: "Uçurumun katman tohumu. Birleşen parçalarda aynı değeri kullanın. Outcrop, Ledge ve Shelf varyant tohumunu kullanır." }),
    bedMin: num({ min: 0.28, max: 1000, default: 0.9, label: "Bed Min (m)", hint: "En ince katman, metre." }),
    bedMax: num({ min: 0.28, max: 1000, default: 2, label: "Bed Max (m)", hint: "En kalın katman, metre." }),
    relief: num({ min: 0, max: 0.06, default: 0.06, hint: "Katman yüzeyinin girinti ve çıkıntı payı, metre." }),
    jointMin: num({ min: 1, max: 2.4, default: 1, label: "Joint Min (m)", hint: "Uzun kırık yüzlerinin en kısa boyu, metre." }),
    jointMax: num({ min: 1, max: 2.4, default: 2.4, label: "Joint Max (m)", hint: "Uzun kırık yüzlerinin en uzun boyu, metre." }),
    jointDepth: num({ min: 0, max: 0.9, default: 0.9, hint: "Kırıklı ön yüzün en büyük gerilemesi, metre." }),
    notch: num({ min: 0, max: 1, default: 0.5, hint: "Üst basamakların oyuk oluşturma olasılığı. 0 kapalı, 1 her varyantta." }),
    end: enumOf(["none", "left", "right"], { default: "none", labels: { none: "None", left: "Left", right: "Right" }, hint: "Uçurumun yamaca dönen ucu. Outcrop, Ledge ve Shelf biçimlerinin iki ucu da yamaca döner." }),
  }, { hint: "Cliff, Outcrop, Ledge ve Shelf biçimlerinin katman ayarları." }),
  noise: object(
    {
      amplitude: num({ min: 0, max: 0.35, default: 0.12, hint: "Yüzey gürültüsünün genliği (birim küre yarıçapına göre)." }),
      scale: num({ min: 0.01, max: 32, default: 2.5, slider: [0.1, 8], hint: "Gürültünün ölçeği; büyük değer daha sık pürüz." }),
      octaves: num({ min: 1, max: 8, default: 3, step: 1, hint: "Gürültü katmanı sayısı." }),
    },
    { hint: "Çok ölçekli yüzey gürültüsü." },
  ),
  flattenBottom: num({ min: 0, max: 1, default: 0.5, hint: "Alt yüzün düzlenme oranı (0 hiç, 1 tam)." }),
  embedDepth: num({ min: 0, max: 1000, default: 0.05, slider: [0, 2], hint: "Zemine gömülme derinliği, metre." }),
  embedShare: num({ min: 0, max: 0.9, default: 0, label: "Embed Share", hint: "Chunks: kaya yüksekliğinin Embed Depth'e ek olarak zemine gömülen payı (suyla aşınmış kıyı kayasında tabanı görünmez). 0 kapalı." }),
  patch: object({
    count: num({ min: 0, max: 64, default: 0, step: 1, label: "Pebbles per Patch", hint: "0: tek kaya. 1 ve üstü: bu kadar çakıl tek mesh'te (çakıl öbeği); boyutu Size değil aşağıdaki aralık belirler." }),
    radius: num({ min: 0.02, max: 10, default: 0.35, slider: [0.05, 2], hint: "Çakılların dağıldığı daire yarıçapı, metre." }),
    sizeMin: num({ min: 0.005, max: 2, default: 0.04, slider: [0.01, 0.5], hint: "En küçük çakıl çapı, metre." }),
    sizeMax: num({ min: 0.005, max: 2, default: 0.12, slider: [0.01, 0.5], hint: "En büyük çakıl çapı, metre." }),
    flatness: num({ min: 0, max: 0.85, default: 0.45, hint: "Yassılık: çakıl yüksekliği = çap × (1 − yassılık)." }),
    embed: num({ min: 0, max: 0.9, default: 0.3, hint: "Her çakılın yüksekliğinin zemine gömülen payı." }),
  }, { hint: "Çakıl öbeği (kıyı çakılı): Pebbles per Patch 0 iken kapalı." }),
  foliage: foliagePlacementFields(),
  lods: array(num({ min: 0, max: 16, default: 3, step: 1, hint: "Alt bölünme düzeyi." }), {
    default: [3, 2, 1],
    hint: "LOD başına alt bölünme düzeyi, inceden kabaya (LOD0 ilk). Chunks, Cliff, Outcrop, Ledge ve Shelf yalnızca listedeki öğe sayısını kullanır.",
  }),
  material: assetRef({ assetType: "forge.material", hint: "Kayanın yüzey materyali (boşsa motorun varsayılanı)." }),
  collision: enumOf(RECIPE_COLLISIONS, { default: "hull", labels: { none: "None", hull: "Convex Hull", surface: "Surface" }, hint: "Surface seçeneği Cliff, Outcrop, Ledge ve Shelf biçimlerinde düz basamaklar ve dik yüzlerden oluşan üçgen çarpışma ağı kullanır." }),
};

export const RockRecipeAssetType = defineJsonAssetType(
  "forge.rockRecipe",
  1,
  { suffix: ".rockrecipe.json", fields: RockRecipeFields },
  { label: "Rock Recipe", hint: "Prosedürel kaya tarifi: parametreler, tohumlar, LOD ve materyal; çıktısı yanındaki asset'ler." },
);

export type RockRecipeData = FieldValues<typeof RockRecipeFields>;
export type RockRecipeDoc = JsonAssetDoc<typeof RockRecipeFields>;

export const SURFACE_NOISE_KINDS = ["gradient", "ridged", "cellular"] as const;
export const SURFACE_BLENDS = ["add", "multiply", "max", "min"] as const;
export const SURFACE_TEXTURE_SIZES = ["256", "512", "1024", "2048"] as const;

const noiseLayer = object(
  {
    kind: enumOf(SURFACE_NOISE_KINDS, { default: "gradient", labels: { gradient: "Gradient", ridged: "Ridged", cellular: "Cellular" }, hint: "Gürültü türü: yumuşak, sırtlı ya da hücresel (çatlak, taneli)." }),
    scale: num({ min: 1, max: 64, default: 4, step: 1, hint: "Doku başına özellik sayısı (tamsayı; doku döşenebilir kalır)." }),
    stretch: num({ min: 0.0625, max: 16, default: 1, hint: "Dikey özellik sayısı, yataya oranla: 1'in altında özellikler dikeyde uzar (kabuk oluğu), üstünde yatay şeritleşir (huş)." }),
    octaves: num({ min: 1, max: 8, default: 4, step: 1, hint: "Gürültü katmanı sayısı." }),
    gain: num({ min: 0, max: 1, default: 0.5, hint: "Her katmanın genlik çarpanı." }),
    weight: num({ min: 0, max: 2, default: 1, hint: "Bu katmanın yüksekliğe katkısı." }),
    blend: enumOf(SURFACE_BLENDS, { default: "add", labels: { add: "Add", multiply: "Multiply", max: "Max", min: "Min" }, hint: "Önceki katmanlarla nasıl birleşir (ilk katmanda yok sayılır)." }),
    threshold: num({ min: 0, max: 1, default: 0.5, hint: "Eşik: değer bunun çevresinde keskinleşir." }),
    softness: num({ min: 0, max: 1, default: 1, hint: "Eşik geçişinin yumuşaklığı (1 eşik yok)." }),
    invert: bool({ default: false, hint: "Tepeyi çukur yapar: hücre kenarlarından çatlak." }),
  },
  { label: "Layer" },
);

export const SurfaceTextureRecipeFields = {
  generatorVersion: num({ min: 1, default: 1, step: 1, hint: "Üreticinin çıktıyı değiştiren sürümü; üretim aracı yazar." }),
  seed: num({ min: 0, max: 4294967295, default: 1, step: 1, hint: "Gürültünün tohumu." }),
  size: enumOf(SURFACE_TEXTURE_SIZES, { default: "512", labels: { 256: "256", 512: "512", 1024: "1024", 2048: "2048" }, hint: "Dokunun kenarı, piksel." }),
  profile: enumOf(["noise", "oakBark", "treeGenBark", "treeGenStone"], {
    default: "noise", labels: { noise: "Noise Layers", oakBark: "Furrowed Oak Bark", treeGenBark: "TreeGen Bark (v2.4.0)", treeGenStone: "TreeGen Stone (v2.4.0)" },
    hint: "Renk, normal ve ORM haritalarını üreten yüzey profili.",
  }),
  oakBark: object({
    grooveWidth: num({ min: 0.04, max: 0.28, default: 0.13, step: 0.01, hint: "Kabuk plakaları arasındaki oluk genişliği." }),
    grooveDepth: num({ min: 0, max: 1, default: 0.72, hint: "Ana olukların rölyef ve ortam kapanması üzerindeki etkisi." }),
    fiberDensity: num({ min: 20, max: 100, default: 62, step: 1, hint: "Karo boyunca ince kabuk liflerinin yoğunluğu." }),
    wear: num({ min: 0, max: 1, default: 0.48, hint: "Kabuk plakalarının solmuş, daha düzgün kenarları." }),
    scarFrequency: num({ min: 0, max: 6, default: 3, step: 1, hint: "Karodaki eski dal izi sayısı." }),
    lichenCoverage: num({ min: 0, max: 1, default: 0.28, hint: "Kesintili liken adalarının yayılımı." }),
  }, { label: "Oak Bark", hint: "Oluklu meşe kabuğu profili seçildiğinde kullanılır." }),
  treeGenBark: object({
    barkType: enumOf(["furrowed", "paper", "plate", "mottled", "ringed", "fine", "rainbow"], { default: "furrowed" }),
    bark: color({ default: "#796955", label: "Bark Tint" }),
    weathering: num({ min: 0, max: 1, default: 0.62 }),
    scars: num({ min: 0, max: 1, default: 0.38 }),
    lichen: num({ min: 0, max: 1, default: 0.35 }),
    ridges: num({ min: 0.1, max: 2, default: 1 }),
    roughness: num({ min: 0.25, max: 1, default: 0.82 }),
    barkDevelopment: num({ min: 0, max: 1, default: 1 }),
  }, { label: "TreeGen Bark", hint: "TreeGen profili seçildiğinde kullanılır. Varsayılan kabuk ayarları English Oak tarifinden gelir." }),
  treeGenStone: object({
    pattern: enumOf(["granite", "diorite", "column", "strata", "iron", "slate", "chert", "folds", "schist", "lava", "pumice", "karst", "clasts", "marble", "serpentine", "river", "glass", "quartz", "flint"], { default: "granite" }),
    variant: enumOf(["natural", "fractured", "worn", "polished"], { default: "natural" }),
    matrix: color({ default: "#918b83" }),
    mineral: color({ default: "#e9d2c1" }),
    roundness: num({ min: 0, max: 1, default: 0.52 }),
    fractures: num({ min: 0, max: 1, default: 0.67 }),
    layers: num({ min: 0, max: 1, default: 0.04 }),
    pores: num({ min: 0, max: 1, default: 0 }),
    lichen: num({ min: 0, max: 1, default: 0.31 }),
    roughness: num({ min: 0.12, max: 1, default: 0.78 }),
    grain: num({ min: 0.3, max: 3, default: 1 }),
    relief: num({ min: 0, max: 2, default: 1 }),
  }, { label: "TreeGen Stone", hint: "TreeGen kaya profili için altı yüzlü atlasın mineral ve yüzey ayarları." }),
  layers: array(noiseLayer, {
    default: [
      { kind: "gradient", scale: 4, stretch: 1, octaves: 5, gain: 0.5, weight: 1, blend: "add", threshold: 0.5, softness: 1, invert: false },
      { kind: "cellular", scale: 8, stretch: 1, octaves: 2, gain: 0.5, weight: 0.45, blend: "add", threshold: 0.5, softness: 1, invert: false },
    ],
    hint: "Yüksekliği kuran gürültü katmanları, sırayla birleşir.",
  }),
  colorRamp: array(
    object({
      at: num({ min: 0, max: 1, default: 0, hint: "Yükseklikte bu rengin yeri (0 çukur, 1 tepe)." }),
      color: color({ default: "#808080", hint: "Bu yükseklikteki renk." }),
    }, { label: "Stop" }),
    {
      default: [
        { at: 0, color: "#4a4640" },
        { at: 0.55, color: "#7b766d" },
        { at: 1, color: "#a29c90" },
      ],
      hint: "Yükseklikten renge geçiş.",
    },
  ),
  normalStrength: num({ min: 0, max: 16, default: 4, hint: "Normal haritasının kabartma gücü." }),
  roughness: vec2({ default: [0.95, 0.75], min: 0, max: 1, hint: "Çukurda ve tepede pürüzlülük." }),
  aoStrength: num({ min: 0, max: 1, default: 0.6, label: "AO Strength", hint: "Oyuklarda ortam kapanmasının gücü." }),
  metalness: num({ min: 0, max: 1, default: 0, hint: "Metaliklik (taşta 0)." }),
  format: enumOf(["ktx2", "png"], {
    default: "ktx2",
    labels: { ktx2: "KTX2", png: "PNG" },
    hint: "Çıktı biçimi. KTX2 sıkıştırılmış (model ve kaya materyalleri); PNG terrain katmanı gibi okunan materyaller için (göl dibi), çünkü katman dizisi sıkıştırılmış dokuyu okuyamaz.",
  }),
};

export const SurfaceTextureRecipeAssetType = defineJsonAssetType(
  "forge.surfaceTextureRecipe",
  1,
  { suffix: ".surfacetexturerecipe.json", fields: SurfaceTextureRecipeFields },
  { label: "Surface Texture Recipe", hint: "Prosedürel yüzey dokusu tarifi: döşenebilir renk, normal ve ORM dokuları üretir." },
);

export type SurfaceTextureRecipeData = FieldValues<typeof SurfaceTextureRecipeFields>;

export const DEADWOOD_KINDS = ["stump", "log", "branch"] as const;
export const DEADWOOD_CUT_STYLES = ["sawn", "broken"] as const;

const deadwoodLod = object({
  radialSegments: num({ min: 3, max: 28, default: 14, step: 1, hint: "Çevre dilimi sayısı." }),
  ringsPerMeter: num({ min: 0.2, max: 16, default: 3, hint: "Metre başına halka sayısı." }),
}, { label: "LOD" });

export const DeadwoodRecipeFields = {
  generatorVersion: num({ min: 1, default: 1, step: 1, hint: "Üreticinin çıktıyı değiştiren sürümü; üretim aracı yazar." }),
  linked: assetRef({ assetType: "forge.treeRecipe", hint: "Bağlı ağaç tarifi: gövde çapı, kök genişlemesi ve kabuk materyali buradan alınır (isteğe bağlı)." }),
  linkedScale: num({ min: 0.2, max: 2, default: 1, label: "Linked Scale", hint: "Bağlı ağaçtan alınan yarıçapa uygulanan çarpan." }),
  kind: enumOf(DEADWOOD_KINDS, {
    default: "stump",
    labels: { stump: "Stump", log: "Fallen Log", branch: "Broken Branch" },
    hint: "Kütük (dik kesilmiş gövde), devrilmiş gövde ya da kırık dal.",
  }),
  cutStyle: enumOf(DEADWOOD_CUT_STYLES, {
    default: "broken",
    labels: { sawn: "Sawn", broken: "Broken" },
    hint: "Uç yüzeyi: testere kesimi ya da kıymıklı kırık.",
  }),
  variants: array(num({ min: 0, max: 4294967295, default: 1, step: 1, hint: "Bu tohum bir prototip üretir." }), {
    default: [1, 2],
    hint: "Tohum listesi: her tohum ayrı bir ölü odun prototipi.",
  }),
  length: num({ min: 0.2, max: 30, default: 1.05, slider: [0.2, 16], hint: "Kütüğün boyu ya da devrik gövde / dalın uzunluğu, metre." }),
  radius: num({ min: 0.01, max: 3, default: 0.28, slider: [0.02, 1.5], hint: "Taban yarıçapı, metre (bağlı ağaç varsa onun gövde kalınlığı kullanılır)." }),
  taper: num({ min: 0, max: 0.95, default: 0.28, hint: "Uca doğru incelme oranı." }),
  flare: num({ min: 0, max: 2, default: 0.65, hint: "Kök boğazında genişleme ve oluklu kök payı." }),
  bend: num({ min: 0, max: 1, default: 0.16, hint: "Gövde veya dal boyunca doğal eğrilik." }),
  branches: num({ min: 0, max: 8, default: 0, step: 1, hint: "Devrik gövde veya kırık dal üstündeki kırık yan dal sayısı." }),
  embedDepth: num({ min: 0, max: 1, default: 0.06, hint: "Zemine gömülme derinliği, metre." }),
  lods: array(deadwoodLod, {
    default: [
      { radialSegments: 14, ringsPerMeter: 3 },
      { radialSegments: 8, ringsPerMeter: 1.5 },
      { radialSegments: 5, ringsPerMeter: 0.8 },
    ],
    hint: "İnceden kabaya LOD düzeyleri.",
  }),
  materials: object({
    wood: assetRef({ assetType: "forge.material", hint: "Dış kabuk materyali (boşsa bağlı ağacın kabuğu kullanılır)." }),
    heartwood: assetRef({ assetType: "forge.material", hint: "Kesik / kırık iç odun materyali (boşsa prosedürel halka dokusu üretilir)." }),
  }, { hint: "Ölü odunun kabuk ve kesik yüzey materyalleri." }),
  collision: enumOf(["none", "hull"], { default: "hull", labels: { none: "None", hull: "Convex Hull" }, hint: "Çarpışma: yok ya da dışbükey kabuk." }),
  foliage: foliagePlacementFields({ scaleMin: 0.85, scaleMax: 1.15, cullStart: 80, cullEnd: 140 }),
};

export const DeadwoodRecipeAssetType = defineJsonAssetType(
  "forge.deadwoodRecipe",
  1,
  { suffix: ".deadwoodrecipe.json", fields: DeadwoodRecipeFields },
  { label: "Deadwood Recipe", hint: "Prosedürel ölü odun tarifi (kütük, devrik gövde, kırık dal): isteğe bağlı ağaç tarifiyle kabuk ve kalınlık paylaşır." },
);

export type DeadwoodRecipeData = FieldValues<typeof DeadwoodRecipeFields>;

export const LITTER_KINDS = ["leaves", "cones", "twigs", "pebbles"] as const;

export const LitterRecipeFields = {
  generatorVersion: num({ min: 1, default: 1, step: 1, hint: "Üreticinin çıktıyı değiştiren sürümü; üretim aracı yazar." }),
  linked: assetRef({ hint: "Bağlı ağaç veya kaya tarifi: yaprak biçimi, kuru ton, dal rengi veya taş gürültüsü buradan alınır (isteğe bağlı)." }),
  kind: enumOf(LITTER_KINDS, {
    default: "leaves",
    labels: { leaves: "Fallen Leaves", cones: "Pinecones", twigs: "Broken Twigs", pebbles: "Pebble Cluster" },
    hint: "Zemin döküntüsü türü: düşmüş yaprak, kozalak, dal parçası ya da çakıl kümesi.",
  }),
  variants: array(num({ min: 0, max: 4294967295, default: 1, step: 1, hint: "Bu tohum bir prototip üretir." }), {
    default: [1, 2],
    hint: "Tohum listesi: her tohum ayrı bir döküntü kümesi prototipi.",
  }),
  count: num({ min: 1, max: 64, default: 12, step: 1, hint: "Kümedeki parça sayısı (yaprak, kozalak, dal ya da çakıl)." }),
  spread: num({ min: 0.05, max: 4, default: 0.42, hint: "Parçaların yayıldığı daire yarıçapı, metre." }),
  scale: num({ min: 0.2, max: 4, default: 1, hint: "Parça boyutu çarpanı." }),
  leafShape: enumOf(["ovate", "lobed", "palmate", "needle"], {
    default: "ovate",
    labels: { ovate: "Ovate", lobed: "Lobed", palmate: "Palmate", needle: "Needle" },
    hint: "Yaprak biçimi (bağlı ağaç varsa onun yaprak biçimi alınır).",
  }),
  leafLength: num({ min: 0.015, max: 0.5, default: 0.095, step: 0.005, hint: "Yaprak boyu, metre (bağlı ağaç varsa ondan alınır)." }),
  leafWidth: num({ min: 0.05, max: 1.4, default: 0.62, hint: "Yaprak eni, boyuna oranla." }),
  primaryColor: color({ default: null, label: "Primary Color", hint: "Ana kuru yaprak / dal rengi. Boşsa bağlı ağacın tonundan türetilir." }),
  secondaryColor: color({ default: null, label: "Secondary Color", hint: "İkincil ton / kozalak pulu rengi. Boşsa bağlı ağacın tonundan türetilir." }),
  pebbleSizeMin: num({ min: 0.005, max: 1, default: 0.03, slider: [0.01, 0.4], hint: "En küçük çakıl çapı, metre." }),
  pebbleSizeMax: num({ min: 0.005, max: 1.5, default: 0.09, slider: [0.01, 0.5], hint: "En büyük çakıl çapı, metre." }),
  pebbleFlatness: num({ min: 0, max: 0.85, default: 0.48, hint: "Çakıl yassılığı." }),
  pebbleEmbed: num({ min: 0, max: 0.9, default: 0.32, hint: "Çakılın zemine gömülme payı." }),
  lods: array(num({ min: 0, max: 3, default: 0, step: 1, hint: "LOD düzeyi (çakılda alt bölünme düzeyi)." }), {
    default: [0, 1],
    hint: "LOD zinciri.",
  }),
  material: assetRef({ assetType: "forge.material", hint: "İsteğe bağlı yüzey materyali (çakılda boşsa bağlı kayanın materyali; diğerlerinde köşe rengi)." }),
  foliage: foliagePlacementFields({ scaleMin: 0.8, scaleMax: 1.25, cullStart: 40, cullEnd: 70 }),
};

export const LitterRecipeAssetType = defineJsonAssetType(
  "forge.litterRecipe",
  1,
  { suffix: ".litterrecipe.json", fields: LitterRecipeFields },
  { label: "Litter Recipe", hint: "Prosedürel zemin döküntüsü tarifi (yaprak, kozalak, dal, çakıl): bağlı ağaç veya kaya tarifinden türer." },
);

export type LitterRecipeData = FieldValues<typeof LitterRecipeFields>;

// `forge.roadRecipe` (roads plan PRI.2, PRI-K5 / K6): a road's cross-section, left to right. The carriageway
// sits on the spline; strips go outward from its edges; an edge strip blends the mesh into the ground. The
// generator (engine/procgen/road/) writes one straight module a road spline repeats; the region profile picks a
// recipe per road class and the spline's paint / deform width comes from this section, never written twice.

export const ROAD_STRIP_KINDS = ["shoulder", "gutter", "kerb", "sidewalk", "verge", "ditch"] as const;
export const ROAD_CONDITIONS = ["new", "weathered", "neglected"] as const;
export const ROAD_CENTRE_LINES = ["none", "dashed", "solid"] as const;

const roadStrip = object({
  kind: enumOf(ROAD_STRIP_KINDS, {
    default: "shoulder",
    labels: { shoulder: "Shoulder", gutter: "Gutter", kerb: "Kerb", sidewalk: "Sidewalk", verge: "Verge", ditch: "Ditch" },
    hint: "Şeridin türü. Verge (yeşil şerit) ve Ditch (hendek) mesh almaz; mesh'li şeritlerden sonra gelmeli. Verge koridoru genişletir. Ditch yalnız arazinin yoldan yüksek olduğu tarafta kazılır, derinliği eksi yüksekliktir.",
  }),
  width: num({ min: 0.05, max: 20, default: 0.5, slider: [0.1, 4], label: "Width (m)", hint: "Şeridin genişliği, metre." }),
  height: num({ min: -1, max: 0.5, default: 0, slider: [-0.3, 0.3], label: "Height (m)", hint: "Şeridin üstü, taşıt yolunun kenarına göre (bordür +0,15, oluk −0,05), metre." }),
  material: assetRef({ assetType: "forge.material", hint: "Şeridin materyali; boşsa taşıt yolununki." }),
}, { label: "Strip" });

export const RoadRecipeFields = {
  generatorVersion: num({ min: 1, default: 1, step: 1, hint: "Üreticinin çıktıyı değiştiren sürümü; üretim aracı yazar." }),
  seed: num({ min: 0, max: 4294967295, default: 1, step: 1, hint: "Tohum şu anda kullanılmaz: aşınma dünya konumundan gelir." }),
  condition: enumOf(ROAD_CONDITIONS, {
    default: "new", labels: { new: "New", weathered: "Weathered", neglected: "Neglected" },
    hint: "Bakım durumu, taşıt yolunun kaplama materyalini seçer (PRI-K10). Yol parçasında ayrı seçilirse o geçerlidir.",
  }),
  carriageway: object({
    lanes: num({ min: 1, max: 4, default: 1, step: 1, hint: "Şerit sayısı." }),
    laneWidth: num({ min: 1, max: 6, default: 3, slider: [2, 6], label: "Lane Width (m)", hint: "Bir şeridin genişliği, metre; kaplama = şerit sayısı × bu. Kenar çizgisinin dışındaki banket ya da park cebi buna dahildir." }),
    centre: num({ min: 0, max: 3, default: 0, slider: [0, 1.5], label: "Centre Strip (m)", hint: "İki tekerlek izi arasında zemini açık bırakan şeridin genişliği; toplam taşıt yolu genişliğine dahildir." }),
    crown: num({ min: 0, max: 0.06, default: 0.02, step: 0.005, hint: "Bombe: ortadan kenara enine eğim (0,02 = %2). İki tekerlek izli kesitte uygulanmaz." }),
    material: assetRef({ assetType: "forge.material", hint: "Taşıt yolunun kaplaması (boşsa motorun varsayılanı)." }),
    weathered: assetRef({ assetType: "forge.material", hint: "Eskimiş yolun kaplaması; boşsa taşıt yolunun ana materyali kullanılır." }),
    neglected: assetRef({ assetType: "forge.material", hint: "Bakımsız yolun kaplaması; boşsa sırayla eskimiş kaplama ve ana materyal kullanılır." }),
    physicalMaterial: text({ default: "default", hint: "Yol collider'ının fiziksel materyali (tekerlek tutuşu, T27): default, stone, gravel, sand, mud, snow…" }),
    wetMaterial: text({ default: "", label: "Wet Material", hint: "Yol ıslandıkça dönüştüğü fiziksel materyal (toprak yol için mud); kuruyunca eskisine döner. Boşsa yağmur tutuşu değiştirmez." }),
    softDepth: num({ min: 0, max: 0.3, default: 0, label: "Soft Depth (m)", hint: "Sıkışmış tabanın üstündeki yumuşak tabakanın kalınlığı: tekerlek en çok bu kadar batar, metre. 0: materyalin kendi derinliği. Sert materyalde etkisizdir." }),
    relief: object({
      ruts: num({ min: 0.3, max: 2.5, default: 0.95, label: "Rut Offset (m)", hint: "Orta çizgiden her tekerlek izinin ortasına uzaklık, metre." }),
      width: num({ min: 0.2, max: 2, default: 0.7, label: "Rut Width (m)", hint: "Tekerlek izi tabanının genişliği, metre." }),
      depth: num({ min: 0, max: 0.3, default: 0, label: "Rut Depth (m)", hint: "İzin yanındaki yüzeyin iz tabanından yüksekliği, metre." }),
      centre: num({ min: 0, max: 1, default: 0.6, label: "Centre Rise", hint: "İzler arasındaki şeridin yüksekliğinin iz derinliğine oranı." }),
      bumps: num({ min: 0, max: 0.15, default: 0, label: "Bumps (m)", hint: "İz tabanları dahil yüzey engebesinin genliği, metre." }),
    }, { label: "Relief", hint: "Zemine oturan taşıt yolunda tekerlek izleri ve engebe." }),
  }, { hint: "Ortadaki taşıt yolu." }),
  markings: object({
    centre: enumOf(ROAD_CENTRE_LINES, {
      default: "none", labels: { none: "None", dashed: "Dashed", solid: "Solid" }, label: "Centre Line",
      hint: "Orta çizgi. Kesik çizgi dar virajda ve kavşak önünde düz olur; kavşağın içinde çizgi yoktur.",
    }),
    edges: bool({ default: false, label: "Edge Lines", hint: "Taşıt yolunun iki kenarında düz çizgi." }),
    color: color({ default: "#d9d6cc", hint: "Boyanın rengi." }),
    width: num({ min: 0.05, max: 0.5, default: 0.12, slider: [0.08, 0.3], label: "Line Width (m)", hint: "Çizginin genişliği, metre." }),
    inset: num({ min: 0.05, max: 3, default: 0.25, slider: [0.1, 2.5], label: "Edge Inset (m)", hint: "Kenar çizgisinin ortasının taşıt yolu kenarından uzaklığı, metre. Çizginin dışında kalan asfalt banket ya da park cebidir; kaldırımlı yolda 1,6 m'den genişse cep kavşaktan önce biter." }),
    dash: num({ min: 0.5, max: 20, default: 4, slider: [1, 10], label: "Dash (m)", hint: "Kesik çizgide dolu parçanın boyu, metre." }),
    gap: num({ min: 0.5, max: 30, default: 8, slider: [1, 15], label: "Gap (m)", hint: "Kesik çizgide boşluğun boyu, metre." }),
    wear: num({ min: 0, max: 1, default: 0.5, hint: "Boyanın dökülmesi. Eskimiş ve bakımsız yolda bunun üstüne eklenir." }),
  }, { label: "Markings", hint: "Taşıt yolunun çizgileri; kaplamanın üstüne gölgelendiricide çizilir." }),
  slabs: object({
    length: num({ min: 0, max: 20, default: 0, slider: [0, 8], label: "Slab Length (m)", hint: "Beton plakanın boyu: enine derzlerin aralığı, metre. 0: derz yok." }),
    joint: num({ min: 0.005, max: 0.1, default: 0.018, label: "Joint Width (m)", hint: "Derzin genişliği, metre." }),
    centre: bool({ default: true, label: "Centre Joint", hint: "Yolun ortasında boyuna derz." }),
  }, { label: "Slabs", hint: "Beton yolun plakaları ve derzleri." }),
  left: array(roadStrip, {
    default: [{ kind: "shoulder", width: 0.5, height: 0, material: null }],
    hint: "Taşıt yolunun sol kenarından dışa doğru şeritler.",
  }),
  mirror: bool({ default: true, hint: "Sağ taraf solun aynası; kapalıyken Right listesi kullanılır." }),
  right: array(roadStrip, { default: [], hint: "Sağ kenardan dışa doğru şeritler (Mirror kapalıyken)." }),
  edge: object({
    width: num({ min: 0.05, max: 2, default: 0.4, slider: [0.1, 1], label: "Width (m)", hint: "Kenar karışım şeridinin genişliği: kaplama burada araziye geçer, metre." }),
    embed: num({ min: 0, max: 0.3, default: 0.05, label: "Embed (m)", hint: "Kenar şeridinin dış ucunun zemine gömüldüğü derinlik, metre." }),
    lift: num({ min: 0, max: 0.1, default: 0.02, label: "Lift (m)", hint: "Taşıt yolu kenarının düzlenmiş zeminden yüksekliği, metre." }),
    crumble: num({ min: 0, max: 1.5, default: 0, label: "Crumble (m)", hint: "Bakımsız yolda kaplamanın kenardan içeri en çok bu kadar ufalanması, metre; eskimiş yolda üçte biri, yeni yolda yok." }),
    crumbleColor: color({ default: "#8a7d69", label: "Crumble Color", hint: "Ufalanan kenarda görünen yol tabanının rengi." }),
  }, { hint: "Kenar karışımı (PRI-K3): opak şerit, arazi rengine geçiş, hafif gömülü kenar." }),
  module: object({
    length: num({ min: 1, max: 64, default: 8, slider: [2, 32], label: "Length (m)", hint: "Düz modülün boyu; spline boyunca tekrarlanır, metre." }),
    ringSpacing: num({ min: 0.25, max: 8, default: 1, slider: [0.25, 4], label: "Ring Spacing (m)", hint: "Kesit halkaları arası; virajda bükülme çözünürlüğü, metre." }),
  }, { hint: "Üretilen düz modül." }),
  paintMargin: num({ min: 0, max: 5, default: 0.5, slider: [0, 2], label: "Paint Margin (m)", hint: "Yol boyasının mesh kenarından taştığı pay; kenarın altında boşluk kalmaz, metre." }),
  paintFalloff: num({ min: 0.5, max: 6, default: 3, slider: [0.5, 4], label: "Paint Falloff (m)", hint: "Yol boyasının payın dışında solduğu uzaklık, metre. 2 m'lik arazi ızgarasında 1,5'ten azı boyayı parçalar." }),
  groundMargin: num({ min: 0, max: 5, default: 0, slider: [0, 3], label: "Ground Margin (m)", hint: "Düzlenen zeminin mesh kenarından taştığı pay, metre. Boya payından küçükse boya payı geçerlidir; zemin bunun dışında 3 m'de araziye iner." }),
  paintStrength: num({ min: 0, max: 1, default: 1, label: "Paint Strength", hint: "Yolun altında ve yanında arazi boyasının ağırlığı. İki tekerlek izli yolda düşük ağırlık ortadaki zemini korur." }),
};

export const RoadRecipeAssetType = defineJsonAssetType(
  "forge.roadRecipe",
  1,
  { suffix: ".roadrecipe.json", fields: RoadRecipeFields },
  { label: "Road Recipe", hint: "Prosedürel yol tarifi: kesit, kaplama ve kenar; çıktısı yanındaki düz yol modülü." },
);

export type RoadRecipeData = FieldValues<typeof RoadRecipeFields>;

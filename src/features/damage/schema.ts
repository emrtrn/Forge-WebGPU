// Damage: asset types and components (plan phase 8f, decisions F8-D, F8-K, F8-L).
//
// `forge.fracture` and `forge.deformable` are Forge WebGL's `<Model>.fracture.json`
// and `<Model>.deformable.json` sidecars as schema'd JSON assets that name their
// model by GUID. Their limits are the engine's (`FRACTURE_LIMITS`,
// `DEFORMABLE_LIMITS` in engine/physics/{fracture,deformable}): this file may
// import only core, so they are restated here and a test keeps them equal.
// Where Forge used null, a field here has an "off" value: `damageToBreak` 0
// (impacts only), an empty asset reference (no effect, no sound, the exterior
// material), a part's `detach.enabled` and `wear.enabled` false.
//
// An actor takes damage through a component that names one of these assets
// (F8-K). Its run-time `state` (A7) is the save: a save game keeps it under the
// actor's GUID and a streamed cell hands it back (F8-L). `modelHash` is the
// model the state was made on (vehicle contract R-05): another model drops it.

import {
  array, assetRef, bool, defineAssetType, defineComponent, defineJsonAssetType, enumOf, num, object, text, vec3, type ComponentData, type FieldValues,
} from "../../core/index.ts";

const anchor = object({
  min: vec3({ default: [0, 0, 0], min: -10000, max: 10000, hint: "Kutunun model uzayındaki alt köşesi, metre." }),
  max: vec3({ default: [0, 0, 0], min: -10000, max: 10000, hint: "Kutunun model uzayındaki üst köşesi, metre." }),
});

export const FractureBakeAsset = defineAssetType("forge.fractureBake", 1, { extensions: ["fracture.bin"] });

export const FractureAsset = defineJsonAssetType("forge.fracture", 1, {
  suffix: ".fracture.json",
  fields: {
    model: assetRef({ assetType: "forge.model", hint: "Kırılan model. Bileşenin aktörü başka model gösteriyorsa kırılma kapalı kalır." }),
    bake: assetRef({ assetType: "forge.fractureBake", hint: "Bake & Save ile üretilen parça geometrisi." }),
    enabled: bool({ default: true, hint: "Kapalıyken asset durur ama nesne hiç kırılmaz." }),
    seed: num({ default: 1, min: 0, max: 999999, step: 1, hint: "Parça düzeninin tohumu; aynı tohum aynı parçaları verir." }),
    cellCount: num({ default: 12, min: 2, max: 64, step: 1, hint: "Parça sayısı. 32'nin üstü kırılma anında takılabilir." }),
    pattern: enumOf(["uniform", "splinter"], { default: "uniform", hint: "uniform: eşit parçalar (taş, cam); splinter: lif boyunca uzamış kıymıklar (ahşap)." }),
    grainAxis: enumOf(["x", "y", "z"], { default: "y", hint: "Lifin uzandığı model ekseni; yalnız splinter'da." }),
    grainStretch: num({ default: 6, min: 1, max: 16, hint: "Kıymığın lif boyunca enine göre kaç kat uzun olduğu." }),
    density: num({ default: 600, min: 1, max: 20000, hint: "Yoğunluk, kg/m³; parça kütlesi hacim × yoğunluk." }),
    interiorMaterial: assetRef({ assetType: "forge.material", hint: "Kesik yüzlerin materyali; boşsa dış materyal." }),
    interiorUvScale: num({ default: 1, min: 0.01, max: 100, slider: [0.1, 10], hint: "İç yüz dokusunda bir UV biriminin metre karşılığı." }),
    breakImpulse: num({ default: 400, min: 0, max: 1000000, slider: [0, 50000], hint: "Kıran darbe, N·s." }),
    damageToBreak: num({ default: 0, min: 0, max: 1000000, slider: [0, 1000], hint: "Kıran toplam hasar (DamageService.applyDamage); 0 yalnız darbeyle kırılır." }),
    chunkLifetime: num({ default: 8, min: 0, max: 600, slider: [0, 60], hint: "Parçanın ömrü, saniye; 0 kalıcı." }),
    maxActiveChunks: num({ default: 16, min: 1, max: 256, step: 1, slider: [1, 64], hint: "Bir kırılmanın en çok parça gövdesi; en büyükler kalır." }),
    breakEffect: assetRef({ assetType: "forge.particleEffect", hint: "Kırıldığı yerde bir kez oynayan efekt." }),
    breakSound: assetRef({ assetType: "forge.audio", hint: "Kırıldığı yerde bir kez çalan konumlu ses." }),
    crumbleBelow: num({ default: 0, min: 0, max: 0.2, hint: "Hacmin bu payından küçük parçalar gövde olmaz, ufalanma efekti olur; 0 kapalı." }),
    crumbleEffect: assetRef({ assetType: "forge.particleEffect", hint: "Ufalanan parçanın yerinde oynayan efekt; boşsa yalnız kaybolur." }),
    maxSeparation: num({ default: 0, min: 0, max: 500, slider: [0, 100], hint: "Parça kırılma noktasından bu kadar uzaklaşınca kaldırılır, metre; 0 sınırsız." }),
    support: object({
      mode: enumOf(["none", "anchored"], { default: "none", hint: "none: bütün olarak kırılır; anchored: yalnız darbenin çevresi kopar, dayanağa bağlı kalan ayakta durur." }),
      anchors: array(anchor, { hint: "Dayanak kutuları (en çok 16); değen parçalar sabit kalır." }),
      worldSupport: bool({ default: true, hint: "Kırıldığı anda statik dünyaya değen parçalar da dayanaktır." }),
      damageRadius: num({ default: 0.4, min: 0, max: 20, slider: [0, 5], hint: "Darbe noktası çevresinde kopan yarıçap, metre." }),
      damageRadiusPerImpulse: num({ default: 0.0004, min: 0, max: 0.05, hint: "Her N·s darbe için yarıçapa eklenen metre." }),
      damageRadiusMax: num({ default: 3, min: 0, max: 50, slider: [0, 10], hint: "Yarıçapın üst sınırı, metre." }),
    }, { hint: "Destek grafiği: hangi parçaların ayakta kaldığı." }),
  },
}, { label: "Fracture", hint: "Modelin darbe ya da hasarla önceden bake edilmiş parçalara kırılması." });

const part = object({
  id: text({ hint: "Parçanın modelde tekil ve model sürümleri arasında kalıcı kimliği." }),
  nodes: array(text(), { hint: "Model düğüm adları; altlarındaki bütün mesh'ler bu parçadır." }),
  zone: object({
    min: vec3({ default: [0, 0, 0], min: -1000, max: 1000, hint: "Bölgenin alt köşesi, ölçekli kök uzayında metre." }),
    max: vec3({ default: [0, 0, 0], min: -1000, max: 1000, hint: "Bölgenin üst köşesi, ölçekli kök uzayında metre." }),
  }, { hint: "Darbenin bu parçaya sayıldığı kutu; yüzeye oturtulmuş noktaya bakar. Önceki bölge kazanır." }),
  detach: object({
    enabled: bool({ default: false, hint: "Yeterince sert darbede parça kopar." }),
    impulse: num({ default: 5000, min: 0, max: 1000000, slider: [0, 100000], hint: "Koparan darbe, N·s." }),
    massKg: num({ default: 20, min: 0.1, max: 100000, slider: [0.1, 500], hint: "Kopan parçanın kütlesi, kg." }),
    kick: num({ default: 1, min: 0, max: 50, slider: [0, 10], hint: "Koparken nesneden uzağa eklenen hız, m/s." }),
  }),
  alsoDents: array(text(), { hint: "Bu parçaya gelen darbenin aynı noktada göçerttiği diğer parçalar (bir adım)." }),
});

export const DeformableAsset = defineJsonAssetType("forge.deformable", 1, {
  suffix: ".deformable.json",
  fields: {
    model: assetRef({ assetType: "forge.model", hint: "Göçen model. Bileşenin aktörü başka model gösteriyorsa göçük kapalı kalır." }),
    enabled: bool({ default: true, hint: "Kapalıyken asset durur ama nesne hiç göçmez." }),
    dentImpulse: num({ default: 300, min: 0, max: 1000000, slider: [0, 20000], hint: "Bunun altındaki darbe iz bırakmaz, N·s. Motorun duvar itişinin üstünde olmalı." }),
    fullImpulse: num({ default: 3000, min: 0.001, max: 2000000, slider: [1, 100000], hint: "Darbenin tam derinliği verdiği değer, N·s; dentImpulse'tan büyük olur." }),
    radius: num({ default: 0.35, min: 0.01, max: 10, slider: [0.05, 2], hint: "Bir göçüğün yarıçapı, metre." }),
    maxDepth: num({ default: 0.12, min: 0.001, max: 2, slider: [0.01, 0.5], hint: "Bir köşenin dinlenme konumundan en çok gideceği yol, metre." }),
    plasticity: num({ default: 0.5, min: 0, max: 1, hint: "Tam darbenin bıraktığı maxDepth payı; kalanı tekrar darbeyle." }),
    maxDents: num({ default: 32, min: 1, max: 64, step: 1, hint: "Nesnenin tuttuğu en çok göçük; dolunca başka yere gelen darbe iz bırakmaz." }),
    parts: array(part, { hint: "Ayrı göçen parçalar (en çok 32); dışındaki bütün mesh'ler gövdedir. Liste sırası bölge önceliğidir." }),
    wear: object({
      enabled: bool({ default: false, hint: "Göçük boyayı kazır." }),
      depth: num({ default: 0.05, min: 0.001, max: 2, slider: [0.005, 0.3], hint: "Bu kadar itilen köşe çıplak metal gösterir, metre." }),
      color: vec3({ default: [0.17, 0.165, 0.16], min: 0, max: 1, hint: "Çıplak yüzeyin doğrusal RGB rengi." }),
      roughness: num({ default: 0.7, min: 0, max: 1, hint: "Çıplak yüzeyin pürüzlülüğü." }),
      materials: array(text(), { hint: "Kazınan model materyal adları; cam ve lambalar listede olmaz." }),
    }),
  },
}, { label: "Deformable", hint: "Modelin darbeyle kalıcı, yalnız görsel göçmesi; çarpıştırıcı değişmez." });

const dent = object({
  point: vec3({ default: [0, 0, 0], hint: "Göçüğün merkezi, ölçekli kök uzayında." }),
  direction: vec3({ default: [0, 0, -1], hint: "Yüzeyin itildiği birim yön." }),
  depth: num({ default: 0, min: 0, hint: "Merkezin itildiği yol, metre." }),
  part: text({ hint: "Göçüğün parçası; boşsa gövde." }),
});

export const Deformable = defineComponent("forge.deformable", 1, {
  asset: assetRef({ assetType: "forge.deformable", hint: "Göçük verisi; modeli aktörün modeliyle aynı olmalı." }),
  enabled: bool({ default: true, hint: "Kapalıyken bu aktör göçmez." }),
}, {
  label: "Deformable",
  hint: "Aktör darbeyle kalıcı göçük alır (yalnız görsel).",
  state: {
    dents: array(dent),
    detachedParts: array(text()),
    modelHash: text(),
  },
});

export const Fracturable = defineComponent("forge.fracturable", 1, {
  asset: assetRef({ assetType: "forge.fracture", hint: "Kırılma verisi; modeli aktörün modeliyle aynı olmalı." }),
  enabled: bool({ default: true, hint: "Kapalıyken bu aktör kırılmaz." }),
  breakImpulse: num({ default: 0, min: 0, max: 1000000, slider: [0, 50000], hint: "Bu aktörün kıran darbesi, N·s; 0 asset'in değeri." }),
}, {
  label: "Fracturable",
  hint: "Aktör darbe ya da hasarla parçalara kırılır.",
  state: {
    fracture: enumOf(["intact", "damaged"], { default: "intact" }),
    damage: num({ default: 0, min: 0 }),
    chunkCount: num({ default: 0, min: 0, step: 1 }),
    standing: text(),
    anchored: text(),
    modelHash: text(),
  },
});

export type FractureAssetData = FieldValues<typeof FractureAsset.json.fields>;
export type DeformableAssetData = FieldValues<typeof DeformableAsset.json.fields>;
export type DeformableData = ComponentData<typeof Deformable>;
export type FracturableData = ComponentData<typeof Fracturable>;

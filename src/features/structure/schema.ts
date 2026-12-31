// Structure: component schema (buildings plan PB1, decision BK11 of 2026-12-27) and the fence style asset (PB4).
//
// A wall, a flight of steps or a fence round a lot as one actor. The component keeps measures, never a mesh: the solid is made when it is
// drawn (engine/procgen/structures/placedStructure.ts), with texture coordinates in metres, so a texture has the same
// size on walls of any length (BK10). The actor's scale multiplies the measures and stretches nothing. World Builder's
// retaining walls, field walls, steps and lot fences are these; a deep wall holds earth behind it, a thin one stands
// free. A fence is the list of its points: what stands between one and the next is a panel, a gate or nothing. How it is
// built (`forge.fenceStyle`: kind, bays, masonry, coping, gate) is an asset many fences share.

import { array, assetRef, bool, defineComponent, defineJsonAssetType, enumOf, num, object, text, vec3, type ComponentData, type FieldValues } from "../../core/index.ts";

export const STRUCTURE_KINDS = ["wall", "steps", "fence", "paving"] as const;
export const STRUCTURE_SPANS = ["panel", "gate", "open"] as const;

export const Structure = defineComponent(
  "forge.structure",
  1,
  {
    kind: enumOf(STRUCTURE_KINDS, {
      default: "wall", labels: { wall: "Wall", steps: "Steps", fence: "Fence", paving: "Paving" },
      hint: "Duvar, basamaklar, çit ya da döşeme. Duvarın görünen yüzü ve basamakların çıkış yönü aktörün +Z'sidir.",
    }),
    size: vec3({
      default: [4, 1.2, 0.5], min: 0.05,
      hint: "Metre. Duvarda uzunluk, yükseklik, derinlik (0,75 m'den derini arkasında toprak tutar). Basamakta genişlik, kot farkı, yatay boy. Çitte yalnız Y (yükseklik) ve Z (kalınlık) okunur. Döşemede Y eteğin derinliği, Z bordürün genişliğidir. Aktörün ölçeği bunları çarpar; doku gerilmez.",
    }),
    points: array(object({
      at: vec3({ default: [0, 0, 0], hint: "Direğin zemindeki ya da döşeme köşesinin yüzeydeki yeri, aktöre göre metre. Y köşenin kotudur." }),
      next: enumOf(STRUCTURE_SPANS, { default: "panel", labels: { panel: "Panel", gate: "Gate", open: "Open" }, hint: "Bu noktadan sonrakine kadar ne durduğu. Son nokta ilkine bağlanır; çit kapanmıyorsa Open olmalı. Döşemede Panel bordür, Open ve Gate bordürsüz geçiştir." }),
      post: bool({ default: true, hint: "Çitte bu noktada direk durur. Komşu çitin direğine dayanan uçta kapalıdır." }),
    }, { label: "Point" }), { hint: "Çit veya döşemenin köşeleri, iç alan solda kalacak sırayla. Döşemede iki yön de kabul edilir. Çitin uzun aralıkları stilin adımına yakın eşit panellere bölünür. Seçiliyken görünümde sürüklenir." }),
    fence: assetRef({ assetType: "forge.fenceStyle", label: "Fence Style", hint: "Çitin nasıl kurulduğu. Çitte boşsa düz panel; basamaklarda doluysa iki yana korkuluk." }),
    wear: num({ default: 0, min: 0, max: 1, hint: "Çitin ne kadar yıprandığı; 0 temiz. Üst sınırı stilin materyali koyar." }),
    fillTop: num({ default: 0.4, min: 0, max: 5, step: 0.05, label: "Fill Below Top", hint: "Duvarın tuttuğu toprağın üstten ne kadar aşağıda olduğu, metre." }),
    fillDrop: num({ default: 0, min: 0, max: 5, step: 0.05, hint: "Toprağın duvarın arka kenarına kadar alçalması, metre." }),
    material: assetRef({ assetType: "forge.material", hint: "Duvarın, basamakların ya da döşeme yüzeyinin materyali. Boşsa düz taş rengi." }),
    capMaterial: assetRef({ assetType: "forge.material", hint: "Duvarın üst taşlarının ya da döşemenin bordür ve eteğinin materyali. Boşsa düz taş rengi." }),
    seed: num({ default: 1, min: 0, max: 4294967295, step: 1, hint: "Taşların boylarını ve dokunun başlangıcını değiştirir." }),
    castShadow: bool({ default: true, hint: "Gölge düşürür. Gölge almak her zaman açık." }),
    collision: bool({ default: true, hint: "Oyunda çarpışır. Basamaklarda ve döşemede yürünür, döşemeden araç geçebilir. Kapalıysa içinden geçilir." }),
    landmark: bool({ default: false, hint: "Görüş mesafesinin ötesinden de siluet olarak görünür (HLOD landmark katmanı; Landmark Distance'a kadar)." }),
  },
  { label: "Structure", hint: "Ölçülerinden üretilen duvar, basamaklar, çit ya da döşeme.", spatial: true },
);

export type StructureData = ComponentData<typeof Structure>;

const metres = (min: number, max: number, fallback: number, hint: string, slider?: [number, number]) =>
  num({ min, max, default: fallback, step: 0.005, hint: `${hint} (metre).`, ...(slider ? { slider } : {}) });
const surface = (fallback: string, hint: string) => text({ default: fallback, hint: `${hint}: stildeki bir bandın ya da düz rengin adı.` });

/** Same shape as `FenceStyleDocument` (engine/procgen/structures/placedFence.ts). */
export const FenceStyleFields = {
  kind: enumOf(["railing", "rails", "planks", "wall"], { default: "railing", labels: { railing: "Railing", rails: "Rails", planks: "Planks", wall: "Wall" }, hint: "Parmaklık (kaideli ya da kaidesiz), yatay kayıtlı ahşap, dik tahta ya da dolu duvar." }),
  height: metres(0.2, 4, 1.2, "Yeni çitin zeminden yüksekliği", [0.4, 2.4]),
  depth: metres(0.02, 1, 0.1, "Yeni çitin kalınlığı", [0.04, 0.5]),
  bay: metres(0.5, 6, 2, "Direkten direğe hedef aralık; kenar eşit bölünür", [1, 4]),
  style: assetRef({ assetType: "forge.buildingStyle", hint: "Demir, ahşap ve levha harpuştanın yüzeyleri." }),
  wallStyle: assetRef({ assetType: "forge.buildingStyle", hint: "Duvar örgüsü ve kiremit harpuştanın yüzeyleri. Boşsa Style ile aynı." }),
  wall: object({
    band: surface("", "Duvar ya da kaide"),
    base: metres(0, 2, 0, "Parmaklığın altındaki kaidenin yüksekliği; 0 kaidesiz", [0, 1]),
  }, { hint: "Kaide ve duvar örgüsü." }),
  pillar: object({
    band: surface("", "Köşe, uç ve kapı ayakları; boşsa direk doldurma parçasının malzemesinden"),
    width: metres(0.03, 1, 0.1, "Ayağın kalınlığı", [0.05, 0.5]),
    rise: metres(0, 1, 0.05, "Ayağın çitin üstüne çıktığı yükseklik", [0, 0.3]),
  }, { hint: "Direkler ve ayaklar." }),
  coping: object({
    kind: enumOf(["slab", "tiles"], { default: "slab", labels: { slab: "Slab", tiles: "Roof Tiles" }, hint: "Düz levha ya da iki yana eğimli kiremit harpuşta." }),
    band: surface("", "Levha harpuşta"),
    height: metres(0.01, 0.6, 0.07, "Harpuştanın yüksekliği", [0.03, 0.3]),
    overhang: metres(0, 0.4, 0.035, "Harpuştanın duvardan taşması", [0, 0.2]),
  }, { hint: "Duvarın ve kaidenin üstü." }),
  infill: object({
    surface: surface("", "Parmaklık, kayıt ya da tahta"),
    gap: metres(0.04, 1, 0.12, "Çubukların ya da tahtaların aralığı", [0.05, 0.3]),
    pattern: enumOf(["bars", "diamonds"], { default: "bars", labels: { bars: "Bars", diamonds: "Diamonds" }, hint: "Parmaklığın deseni." }),
  }, { hint: "Direkler arasını dolduran parçalar." }),
  gate: object({
    kind: enumOf(["none", "iron", "boards", "courtyard"], { default: "none", labels: { none: "None", iron: "Iron", boards: "Boards", courtyard: "Courtyard" }, hint: "Kapı aralığında duran kapı; Courtyard kiremit saçaklı avlu kapısı." }),
    surface: surface("", "Kapı kanatları"),
    open: num({ min: 0, max: 110, default: 75, step: 1, hint: "Kanatların içeri açıldığı açı, derece. Oyunda kapı aralığından geçilir." }),
  }, { hint: "Kapı." }),
};

export const FenceStyleAssetType = defineJsonAssetType(
  "forge.fenceStyle",
  1,
  { suffix: ".fencestyle.json", fields: FenceStyleFields },
  { label: "Fence Style", hint: "Çit, bahçe duvarı ya da korkuluğun nasıl kurulduğu; ölçüsünü ve yerini her çit kendisi taşır." },
);
export type FenceStyleData = FieldValues<typeof FenceStyleFields>;

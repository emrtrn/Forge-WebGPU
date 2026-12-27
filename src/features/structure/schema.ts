// Structure: component schema (buildings plan PB1, decision BK11 of 2026-12-27).
//
// A wall or a flight of steps as one actor. The component keeps measures, never a mesh: the solid is made when it is
// drawn (engine/procgen/structures/placedStructure.ts), with texture coordinates in metres, so a texture has the same
// size on walls of any length (BK10). The actor's scale multiplies the measures and stretches nothing. World Builder's
// retaining walls, field walls and steps are these; a deep wall holds earth behind it, a thin one stands free.

import { assetRef, bool, defineComponent, enumOf, num, vec3, type ComponentData } from "../../core/index.ts";

export const STRUCTURE_KINDS = ["wall", "steps"] as const;

export const Structure = defineComponent(
  "forge.structure",
  1,
  {
    kind: enumOf(STRUCTURE_KINDS, {
      default: "wall", labels: { wall: "Wall", steps: "Steps" },
      hint: "Duvar ya da basamaklar. Görünen yüz ve basamakların çıkış yönü aktörün +Z'sidir.",
    }),
    size: vec3({
      default: [4, 1.2, 0.5], min: 0.05,
      hint: "Metre. Duvarda uzunluk, yükseklik, derinlik (0,75 m'den derini arkasında toprak tutar). Basamakta genişlik, kot farkı, yatay boy. Aktörün ölçeği bunları çarpar; doku gerilmez.",
    }),
    fillTop: num({ default: 0.4, min: 0, max: 5, step: 0.05, label: "Fill Below Top", hint: "Duvarın tuttuğu toprağın üstten ne kadar aşağıda olduğu, metre." }),
    fillDrop: num({ default: 0, min: 0, max: 5, step: 0.05, hint: "Toprağın duvarın arka kenarına kadar alçalması, metre." }),
    material: assetRef({ assetType: "forge.material", hint: "Duvarın ya da basamakların materyali. Boşsa düz taş rengi." }),
    capMaterial: assetRef({ assetType: "forge.material", hint: "Duvarın üst taşlarının materyali. Boşsa düz taş rengi." }),
    seed: num({ default: 1, min: 0, max: 4294967295, step: 1, hint: "Taşların boylarını ve dokunun başlangıcını değiştirir." }),
    castShadow: bool({ default: true, hint: "Gölge düşürür. Gölge almak her zaman açık." }),
    collision: bool({ default: true, hint: "Oyunda çarpışır; basamaklarda yürünür. Kapalıysa içinden geçilir." }),
    landmark: bool({ default: false, hint: "Görüş mesafesinin ötesinden de siluet olarak görünür (HLOD landmark katmanı; Landmark Distance'a kadar)." }),
  },
  { label: "Structure", hint: "Ölçülerinden üretilen duvar ya da basamaklar.", spatial: true },
);

export type StructureData = ComponentData<typeof Structure>;

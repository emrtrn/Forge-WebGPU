// Ground Marker: component schema. A ring or a rectangle painted on whatever
// ground lies under it: a selection, an area's border, a target. It has no
// thickness of its own and no body; it follows its actor, also as a child of
// one that moves.
//
// Every field is read each frame: gameplay may write the live component
// (colour, opacity, size) without spawning the actor again.

import { color, defineComponent, enumOf, num, vec2, type ComponentData } from "../../core/index.ts";

export const GroundMarker = defineComponent(
  "forge.groundMarker",
  1,
  {
    shape: enumOf(["ring", "rectangle"] as const, {
      default: "ring", labels: { ring: "Ring", rectangle: "Rectangle" },
      hint: "Halka ya da dikdörtgen.",
    }),
    size: vec2({ min: 0.01, default: [2, 2], step: 0.1, hint: "Dıştan dışa genişlik ve derinlik, metre. Aktörün ölçeği bunu çarpar." }),
    thickness: num({ min: 0, default: 0.12, slider: [0, 1], step: 0.01, hint: "Kenar çizgisinin kalınlığı, metre; içe doğru. Uzaktan bakınca en az bir buçuk piksel çizilir." }),
    fill: num({ min: 0, max: 1, default: 0, step: 0.01, hint: "İçinin görünürlüğü. 0 = yalnız kenar çizgisi." }),
    color: color({ default: "#ffffff", hint: "İşaretin rengi; ışıktan ve gölgeden etkilenmez." }),
    opacity: num({ min: 0, max: 1, default: 1, step: 0.01, hint: "Bütün işaretin görünürlüğü. 0 = çizilmez." }),
    height: num({ min: 0.05, default: 1, slider: [0.1, 10], step: 0.1, hint: "Zemini aradığı pay, metre: bu kadar yukarıdaki ve aşağıdaki zemine boyanır. Eğimli arazide büyüt." }),
  },
  { label: "Ground Marker", hint: "Zemine boyanan halka ya da dikdörtgen: seçim, alan sınırı, hedef.", spatial: true },
);

export type GroundMarkerData = ComponentData<typeof GroundMarker>;

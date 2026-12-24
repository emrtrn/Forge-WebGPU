// Model Ghost: component schema. A model shown see-through and tinted, for
// what is not there yet: where a thing would stand, and whether it may. No
// body, no shadow.
//
// Colour, tint and opacity are read each frame: gameplay may write the live
// component without spawning the actor again.

import { assetRef, color, defineComponent, num, type ComponentData } from "../../core/index.ts";

export const ModelGhost = defineComponent(
  "forge.modelGhost",
  1,
  {
    model: assetRef({ assetType: "forge.model", hint: "Yarı saydam gösterilen model." }),
    color: color({ default: "#ffffff", hint: "Modelin üstüne gelen renk; açık ve koyu yerleri kalır." }),
    tint: num({ min: 0, max: 1, default: 0.5, step: 0.01, hint: "Rengin payı. 0 = modelin kendi renkleri, 1 = yalnız bu renk." }),
    opacity: num({ min: 0, max: 1, default: 0.5, step: 0.01, hint: "Görünürlük. 0 = çizilmez." }),
  },
  { label: "Model Ghost", hint: "Modelin yarı saydam, renklendirilmiş önizlemesi. Çarpışmaz, gölge düşürmez.", spatial: true },
);

export type ModelGhostData = ComponentData<typeof ModelGhost>;

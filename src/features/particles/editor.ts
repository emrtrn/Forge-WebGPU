import { componentTypeTag } from "../../core/index.ts";
import { defineFeatureEditor } from "../../editor-sdk/index.ts";
import { ParticleEffect, ParticleEmitter } from "./schema.ts";

export default defineFeatureEditor({
  feature: "forge.particles",
  newAssets: [
    { type: ParticleEffect.name, label: "Particle Effect", values: {} },
    { type: ParticleEffect.name, label: "Dust", values: { rate: 24, tint: "#cdb899", size: 0.18, endSize: 0.75, velocity: [0, 0.55, 0], spread: 1.5 } },
    { type: ParticleEffect.name, label: "Embers", values: { rate: 20, tint: "#ffad44", size: 0.08, endSize: 0.015, velocity: [0, 2, 0], spread: 1.25, gravity: 0.3 } },
  ],
  assetEditors: [{ assetType: ParticleEffect.name, preview: ParticleEffect.name }],
  assets: [{
    assetType: ParticleEffect.name,
    place: (asset) => ({ components: { emitter: { type: componentTypeTag(ParticleEmitter), effect: asset.guid } } }),
  }],
});

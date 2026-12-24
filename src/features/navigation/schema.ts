import { bool, defineComponent, num, vec3 } from "../../core/index.ts";

export const NavigationVolume = defineComponent("forge.navigationVolume", 1, {
  size: vec3({ default: [20, 8, 20], min: 0.1, hint: "Recast gezinme hacminin yerel boyutu, metre." }),
  agentRadius: num({ default: 0.5, min: 0.05, max: 5, step: 0.05, hint: "Gezinme ağı duvarlardan bu kadar uzak durur, metre. Kalabalık bu ağda yürür." }),
  agentHeight: num({ default: 1.8, min: 0.1, max: 20, step: 0.1, hint: "Bir yerden geçmek için gereken yükseklik, metre." }),
  agentStepHeight: num({ default: 0.45, min: 0.2, max: 2, step: 0.05, hint: "Bir adımda çıkılan en yüksek basamak, metre." }),
  agentMaxSlope: num({ default: 45, min: 0, max: 85, step: 1, label: "Agent Max Slope (°)", hint: "Yürünebilir en dik eğim, derece." }),
}, { label: "Navigation Volume", spatial: true });

export const CrowdAgent = defineComponent("forge.crowdAgent", 1, {
  radius: num({ default: 0.4, min: 0.05, max: 5, step: 0.05, hint: "Diğerlerinin uzak durduğu gövde yarıçapı, metre." }),
  height: num({ default: 1.8, min: 0.1, max: 20, step: 0.1, hint: "Gövde yüksekliği, metre." }),
  speed: num({ default: 3.5, min: 0, max: 50, step: 0.1, hint: "En yüksek hız, metre/saniye. Oyun çalışırken değiştirebilir." }),
  acceleration: num({ default: 20, min: 0.1, max: 200, step: 0.5, hint: "Hızlanma ve yavaşlama, metre/saniye²." }),
  turnRate: num({ default: 720, min: 1, max: 3600, step: 5, label: "Turn Rate (°/s)", hint: "Yürüdüğü yöne dönme hızı, derece/saniye." }),
  turnInPlace: bool({ default: false, hint: "Önce olduğu yerde döner, sonra yola çıkar (top, araba)." }),
}, { label: "Crowd Agent", hint: "Aktörü gezinme ağında yürütür: engelleri ve diğer ajanları dolaşır. Hedefi oyun verir." });

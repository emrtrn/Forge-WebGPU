import { defineComponent, enumOf, num } from "../../core/index.ts";

/**
 * The instrument cluster shown while the player drives this actor (a Vehicle
 * with Player Input). The needles and lamps read the vehicle's own state; this
 * component only picks the unit and the dial.
 */
export const VehicleDashboard = defineComponent("forge.vehicleDashboard", 1, {
  speedUnit: enumOf(["kmh", "mph"], { default: "kmh", hint: "Hız göstergesinin birimi." }),
  speedDialMax: num({ default: 160, min: 20, max: 600, step: 10, hint: "Hız kadranının sonundaki değer, seçili birimde. İbre bunu aşınca sona dayanır." }),
  scale: num({ default: 1, min: 0.3, max: 2, step: 0.05, hint: "Panelin genişlik çarpanı; 1 = 640 piksel. Dar ekranda ekranı aşmaz." }),
}, { label: "Vehicle Dashboard", hint: "Sürerken ekranın altında analog hız, devir, vites, uyarı lambaları ve oturum yol sayacı gösterir." });

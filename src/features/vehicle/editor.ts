import { componentTypeTag, type FieldValues } from "../../core/index.ts";
import { defineFeatureEditor, type AssetEditorExtensionContext } from "../../editor-sdk/index.ts";
import { createReferenceCarDefinition } from "../../engine/physics/vehicle/vehicleTypes.ts";
import { Collider } from "../physics/schema.ts";
import { Shape } from "../shape/schema.ts";
import { Vehicle, VehicleAiDriver, VehicleAsset } from "./schema.ts";

type Wheel = FieldValues<typeof VehicleAsset.json.fields>["wheels"][number];

function wheelTools(ctx: AssetEditorExtensionContext) {
  const element = ctx.document.createElement("div");
  const selection = ctx.document.createElement("select");
  selection.setAttribute("aria-label", "Tekerlek seç");
  const wheels = () => (ctx.value().wheels ?? []) as readonly Wheel[];
  const duplicate = (mirror: boolean) => {
    const wheel = wheels()[selection.selectedIndex];
    if (!wheel) return;
    const [x, y, z] = wheel.position;
    const copy = mirror ? { ...wheel, visualNode: "", position: [-x, y, z] } : { ...wheel, visualNode: "" };
    ctx.edit(mirror ? "Mirror wheel" : "Duplicate wheel", ["wheels"], [...wheels(), copy]);
    selection.selectedIndex = wheels().length - 1;
  };
  const button = (label: string, action: () => void) => {
    const control = ctx.document.createElement("button");
    control.type = "button";
    control.className = "detail-inline-button";
    control.textContent = label;
    control.addEventListener("click", action);
    return control;
  };
  const copy = button("Duplicate Wheel", () => duplicate(false));
  const mirror = button("Mirror Wheel", () => duplicate(true));
  element.append(selection, copy, mirror);
  const update = () => {
    const selected = selection.selectedIndex;
    selection.replaceChildren(...wheels().map((wheel, index) => {
      const option = ctx.document.createElement("option");
      option.textContent = wheel.visualNode || `Wheel ${index + 1} (${wheel.axle})`;
      return option;
    }));
    if (selection.options.length) selection.selectedIndex = Math.max(0, Math.min(selected, selection.options.length - 1));
    copy.disabled = mirror.disabled = ctx.readOnly || !selection.options.length;
  };
  update();
  return { element, update };
}

export default defineFeatureEditor({
  feature: "forge.vehicle",
  components: {
    [Vehicle.name]: { icon: "vehicle", outliner: "gameplay" },
    [VehicleAiDriver.name]: { icon: "vehicle", outliner: "gameplay" },
  },
  newAssets: [{
    type: VehicleAsset.name, label: "Vehicle",
    values: { wheels: createReferenceCarDefinition().wheels },
  }],
  assetEditors: [{ assetType: VehicleAsset.name, tools: wheelTools }],
  addActor: [{
    key: Vehicle.name, label: "Vehicle", category: "Vehicles", icon: "vehicle", lift: 0.8,
    components: {
      vehicle: { type: componentTypeTag(Vehicle) },
      chassis: { type: componentTypeTag(Collider), motion: "dynamic", size: [0.69, 0.25, 1.95], mass: 1150 },
      shape: { type: componentTypeTag(Shape), primitive: "cube", collision: false, color: "#517f98",
        local: { p: [0, 0, 0], r: [0, 0, 0, 1], s: [2.76, 1, 7.8] } },
    },
  }],
});

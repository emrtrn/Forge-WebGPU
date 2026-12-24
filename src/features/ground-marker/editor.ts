import { componentTypeTag } from "../../core/index.ts";
import { defineFeatureEditor } from "../../editor-sdk/index.ts";
import { GroundMarker } from "./schema.ts";

export default defineFeatureEditor({
  feature: "forge.groundMarker",
  components: { [GroundMarker.name]: { icon: "gameplay", outliner: "gameplay" } },
  addActor: [{
    key: GroundMarker.name, label: "Ground Marker", category: "Visual Effects", icon: "gameplay",
    components: { marker: { type: componentTypeTag(GroundMarker) } },
  }],
});

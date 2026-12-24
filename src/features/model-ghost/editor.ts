import { componentTypeTag } from "../../core/index.ts";
import { defineFeatureEditor } from "../../editor-sdk/index.ts";
import { ModelGhost } from "./schema.ts";

export default defineFeatureEditor({
  feature: "forge.modelGhost",
  components: { [ModelGhost.name]: { icon: "mesh", outliner: "mesh" } },
  addActor: [{
    key: ModelGhost.name, label: "Model Ghost", category: "Visual Effects", icon: "mesh",
    components: { ghost: { type: componentTypeTag(ModelGhost) } },
  }],
});

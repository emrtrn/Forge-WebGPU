// Structures in the editor: Add Actor > Shapes. A wall and a flight stand on their own origin, so they are placed by it.
import { componentTypeTag } from "../../core/index.ts";
import { defineFeatureEditor } from "../../editor-sdk/index.ts";
import { Structure } from "./schema.ts";

const type = componentTypeTag(Structure);
const entry = { category: "Shapes", icon: "shapeCube" } as const;

export default defineFeatureEditor({
  feature: "forge.structure",
  components: {
    "forge.structure": {
      icon: "shapeCube", outliner: "mesh",
      hiddenFields: ({ kind }) => (kind === "steps" ? ["fillTop", "fillDrop", "capMaterial"] : []),
    },
  },
  addActor: [
    { ...entry, key: "forge.structure:wall", label: "Garden Wall", components: { structure: { type, size: [4, 1.2, 0.5] } } },
    { ...entry, key: "forge.structure:retainingWall", label: "Retaining Wall", components: { structure: { type, size: [6, 2, 2] } } },
    { ...entry, key: "forge.structure:steps", label: "Steps", components: { structure: { type, kind: "steps", size: [2.5, 1.5, 2.3] } } },
  ],
});

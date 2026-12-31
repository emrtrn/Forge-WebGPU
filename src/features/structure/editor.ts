// Structures in the editor: Add Actor > Shapes. A wall and a flight stand on their own origin, so they are placed by it.
// A fence starts as a small lot with a gate; its points are dragged in the viewport (editor/gameplaySplineTool.ts). A
// fence style dropped in the viewport is a new fence of its measures, on a fence or a flight it becomes its style.
import { componentTypeTag } from "../../core/index.ts";
import { defineFeatureEditor } from "../../editor-sdk/index.ts";
import { PAVING_SIZE } from "../../engine/procgen/structures/paving.ts";
import { Structure } from "./schema.ts";

const type = componentTypeTag(Structure);
const entry = { category: "Shapes", icon: "shapeCube" } as const;
/** Four metres of front with a gate in it, round to the first post; the lot on the left. */
const LOT = [
  { at: [-4, 0, 3], next: "panel", post: true }, { at: [-0.6, 0, 3], next: "gate", post: true }, { at: [0.6, 0, 3], next: "panel", post: true },
  { at: [4, 0, 3], next: "panel", post: true }, { at: [4, 0, -3], next: "panel", post: true }, { at: [-4, 0, -3], next: "panel", post: true },
];
const PAVING = [[-3, 0, 2], [3, 0, 2], [3, 0, -2], [-3, 0, -2]].map((at) => ({ at, next: "panel" }));

export default defineFeatureEditor({
  feature: "forge.structure",
  components: {
    "forge.structure": {
      icon: "shapeCube", outliner: "mesh",
      hiddenFields: ({ kind }) => (kind === "steps" ? ["fillTop", "fillDrop", "capMaterial", "points"]
        : kind === "fence" ? ["fillTop", "fillDrop", "material", "capMaterial"]
        : kind === "paving" ? ["fillTop", "fillDrop", "fence", "wear", "seed", "size[0]", "points[].post"] : ["points", "fence", "wear"]),
    },
  },
  addActor: [
    { ...entry, key: "forge.structure:wall", label: "Garden Wall", components: { structure: { type, size: [4, 1.2, 0.5] } } },
    { ...entry, key: "forge.structure:retainingWall", label: "Retaining Wall", components: { structure: { type, size: [6, 2, 2] } } },
    { ...entry, key: "forge.structure:steps", label: "Steps", components: { structure: { type, kind: "steps", size: [2.5, 1.5, 2.3] } } },
    { ...entry, key: "forge.structure:fence", label: "Fence", components: { structure: { type, kind: "fence", size: [1, 1.2, 0.1], points: LOT } } },
    { ...entry, key: "forge.structure:paving", label: "Paving", components: { structure: { type, kind: "paving", size: PAVING_SIZE, points: PAVING } } },
  ],
  assets: [{
    assetType: "forge.fenceStyle",
    place: (asset) => ({ icon: "shapeCube", components: { structure: { type, kind: "fence", size: [1, 1.2, 0.1], points: LOT, fence: asset.guid } } }),
    assign: { component: Structure.name, fields: (data, asset) => (data.kind === "fence" || data.kind === "steps" ? { fence: asset.guid } : null) },
  }],
});

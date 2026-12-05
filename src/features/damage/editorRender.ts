import { createAssetPreview, type AssetPreviewRegistration } from "../../render/editor/assetPreview.ts";
import { normalizeJsonAsset } from "../../core/index.ts";
import { deformableDefFromAsset, fractureDefFromAsset } from "../../engine/physics/damageAssets.ts";
import { DeformableAsset, FractureAsset } from "./schema.ts";

export const assetPreviews: readonly AssetPreviewRegistration[] = [
  { key: "forge.fracture", create: (context) => createAssetPreview(context, {
    kind: "fracture",
    read(draft) {
      const values = normalizeJsonAsset(FractureAsset, draft, { strict: true }).value;
      return values?.model ? { model: values.model, def: fractureDefFromAsset(values), interiorMaterial: values.interiorMaterial } : null;
    },
  }) },
  { key: "forge.deformable", create: (context) => createAssetPreview(context, {
    kind: "deformable",
    read(draft) {
      const values = normalizeJsonAsset(DeformableAsset, draft, { strict: true }).value;
      return values?.model ? { model: values.model, def: deformableDefFromAsset(values) } : null;
    },
  }) },
];

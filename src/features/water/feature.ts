import { defineFeature } from "../../core/index.ts";
import { Lake, LakeEcosystem, LakeEcosystemProfileAssetType, MirrorPlane, Ocean, ReflectiveSurface, River, RiverEcosystem, RiverEcosystemProfileAssetType } from "./schema.ts";

export default defineFeature({ id: "forge.water", components: [Ocean, Lake, River, MirrorPlane, ReflectiveSurface, LakeEcosystem, RiverEcosystem], assetTypes: [LakeEcosystemProfileAssetType, RiverEcosystemProfileAssetType] });

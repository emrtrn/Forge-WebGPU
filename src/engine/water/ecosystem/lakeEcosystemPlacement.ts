import type { FoliageTypeParams } from "../../foliage/foliageTypeParams.ts";
import type { LakeGeometry, LakeSnapshot } from "../terrainLakeWater.ts";
import type { LakeEcosystemRule } from "./lakeEcosystemRules.ts";
import { isFloatingRule, lakeFloatingCover, lakeOpenWaterScale, scaleFloatingRules } from "./lakeSurfaceCover.ts";
import { capSubmergedRules, lakeVisibleDepth, type LakeClarity } from "./lakeSubmerged.ts";
import type { LakeWaterField, LakeWaterFieldInput } from "./lakeWaterField.ts";

/** Convert the snapshot and connected shoreline to the ecosystem's world frame. */
export function lakeFieldInput(coverage: NonNullable<LakeGeometry["coverage"]>, shape: LakeGeometry, snapshot: LakeSnapshot): LakeWaterFieldInput {
  const { min, nx, nz, spacing, triangles } = coverage;
  const heights = Float32Array.from(snapshot.heights, (height) => height + snapshot.def.origin[1]);
  const shore = new Float32Array(shape.shore.length);
  for (let i = 0; i < shore.length; i += 2) {
    shore[i] = shape.shore[i]! + shape.position[0];
    shore[i + 1] = shape.shore[i + 1]! + shape.position[2];
  }
  return { min, nx, nz, spacing, heights, level: snapshot.lake.surfaceLevel, wet: triangles, shore };
}

/** Apply the placement limits of a lake before growing its rules in the editor, runtime or stats command. */
export function limitLakeEcosystemPlacement(
  compiled: readonly LakeEcosystemRule[], field: LakeWaterField | undefined, heights: ArrayLike<number> | undefined,
  typeOf: (guid: string) => (FoliageTypeParams & { radius: number }) | null,
  openWater: number, visibility: number, clarity: LakeClarity | undefined,
): { rules: LakeEcosystemRule[]; dropped: string[] } {
  const result = clarity ? capSubmergedRules(compiled, lakeVisibleDepth(clarity, visibility)) : { rules: [...compiled], dropped: [] };
  if (!field || !heights || !result.rules.some(({ rule }) => isFloatingRule(rule))) return result;
  const cover = lakeFloatingCover(field, heights, result.rules.flatMap(({ rule, foliageType }) => {
    if (!isFloatingRule(rule)) return [];
    const type = typeOf(foliageType);
    return type ? [{ rule, radius: type.radius, scaleMin: type.scaleMin[0], scaleMax: type.scaleMax[0] }] : [];
  }));
  return { ...result, rules: scaleFloatingRules(result.rules, lakeOpenWaterScale(cover, openWater)) };
}

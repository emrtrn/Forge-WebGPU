// One piece of street furniture from its recipe (`forge.propRecipe`, buildings plan PB4, §6.4): it stands on y = 0 around
// the origin with its front to +Z, in the surfaces of a building style.
import { BuildingKit, type BuildingSlotMesh } from "../building/buildingKit.ts";
import type { BuildingStyle } from "../building/buildingRecipe.ts";
import { createStream } from "../random.ts";
import type { Vec3 } from "../vector.ts";
import { drawBench } from "./bench.ts";
import { CABINET_DEPTH, drawCabinet, drawLitterBin, litterBinBottom } from "./boxes.ts";
import { ARBOUR_POST, arbourPosts, crateSize, drawArbour, drawCrates } from "./garden.ts";
import { drawLampPost } from "./lampPost.ts";
import { drawBollard, drawPowerPole, POLE_FOOT, poleBase, poleShaftTop } from "./posts.ts";
import { drawSettlementSign, drawStreetSign, settlementBoardHeight, settlementPostOffset } from "./signs.ts";

export const STREET_PROP_KINDS = ["lamp", "bench", "settlementSign", "streetSign", "powerPole", "bollard", "litterBin", "cabinet", "arbour", "crates"] as const;

export interface StreetPropRecipe {
  readonly kind: (typeof STREET_PROP_KINDS)[number];
  readonly height: number;
  readonly width: number;
  readonly surface: string;
  readonly accent: string;
  readonly second: string;
}

export function drawStreetProp(kit: BuildingKit, recipe: StreetPropRecipe): void {
  const { height, width, surface, accent } = recipe;
  switch (recipe.kind) {
    case "lamp": return drawLampPost(kit, { height, metal: surface, glass: accent });
    case "bench": return drawBench(kit, { length: width, metal: surface, wood: accent });
    case "settlementSign": return drawSettlementSign(kit, recipe);
    case "streetSign": return drawStreetSign(kit, recipe);
    case "powerPole": return drawPowerPole(kit, recipe);
    case "bollard": return drawBollard(kit, recipe);
    case "litterBin": return drawLitterBin(kit, recipe);
    case "cabinet": return drawCabinet(kit, recipe);
    case "arbour": return drawArbour(kit, recipe);
    case "crates": return drawCrates(kit, recipe);
  }
}

export interface GeneratedStreetProp {
  readonly slots: readonly BuildingSlotMesh[];
  readonly bounds: { readonly min: Vec3; readonly max: Vec3 };
  readonly triangles: number;
  readonly vertices: number;
  readonly collision: ReturnType<typeof streetPropCollision>;
}

export function generateStreetProp(style: BuildingStyle, recipe: StreetPropRecipe): GeneratedStreetProp {
  const kit = new BuildingKit(style, createStream(1, `prop/${recipe.kind}`));
  drawStreetProp(kit, recipe);
  const slots = kit.build(false, kit.wears), min: Vec3 = [Infinity, Infinity, Infinity], max: Vec3 = [-Infinity, -Infinity, -Infinity];
  for (const { mesh: { positions } } of slots) positions.forEach((value, i) => { min[i % 3] = Math.min(min[i % 3]!, value); max[i % 3] = Math.max(max[i % 3]!, value); });
  return {
    slots, bounds: { min, max }, triangles: slots.reduce((sum, { mesh }) => sum + mesh.indices.length / 3, 0),
    vertices: slots.reduce((sum, { mesh }) => sum + mesh.positions.length / 3, 0), collision: streetPropCollision(recipe),
  };
}

export function streetPropCollision(recipe: StreetPropRecipe): { shape: "box"; size: Vec3; center: Vec3; rotation: Vec3 }[] {
  const { height, width } = recipe;
  const box = (size: Vec3, center: Vec3 = [0, size[1] / 2, 0]) => ({ shape: "box" as const, size, center, rotation: [0, 0, 0] as Vec3 });
  switch (recipe.kind) {
    case "lamp": return [box([0.3, height, 0.3])];
    case "bench": return [box([width, 0.46, 0.55])];
    case "settlementSign": {
      const board = settlementBoardHeight(recipe), post = height - board / 2, offset = settlementPostOffset(width);
      return [
        box([0.064, post, 0.064], [-offset, post / 2, -0.03]),
        box([0.064, post, 0.064], [offset, post / 2, -0.03]),
        box([width, board, 0.04], [0, height - board / 2, 0]),
      ];
    }
    case "streetSign": return [box([0.076, height, 0.076])];
    case "powerPole": {
      const base = poleBase(width), top = poleShaftTop(height);
      return [box([base, top - POLE_FOOT, base], [0, (top + POLE_FOOT) / 2, 0])];
    }
    case "bollard": return [box([width, height, width])];
    case "litterBin": {
      const bottom = litterBinBottom(height);
      return [box([width * 0.22, bottom, width * 0.22]), box([width, height - bottom, width], [0, (height + bottom) / 2, 0])];
    }
    case "cabinet": return [box([width, height, CABINET_DEPTH])];
    case "arbour": {
      const [x, z] = arbourPosts(width);
      return [[-x, -z], [x, -z], [-x, z], [x, z]].map(([px, pz]) => box([ARBOUR_POST, height, ARBOUR_POST], [px!, height / 2, pz!]));
    }
    case "crates": {
      const [length, tall, depth] = crateSize(recipe);
      return [box([width, tall, depth]), box([length, tall, depth], [-(width - length) * 0.175, tall * 1.5, 0])];
    }
  }
}

import * as TSL from "three/tsl";
import type { Node } from "three/webgpu";
import { riverBankSteps } from "../../engine/water/ecosystem/riverBank.ts";
import { RIVER_PATCH_SIZE as SIZE } from "../../engine/water/ecosystem/riverHabitat.ts";
import type { RiverHabitatSet } from "../../engine/water/ecosystem/riverHabitatSet.ts";
import { CooperativeWork } from "../../engine/work/cooperativeWork.ts";
import { TerrainWaterAtlas, waterScalar } from "./terrainWaterAtlas.ts";
import type { TerrainWaterEffects } from "./terrainWaterEffects.ts";

/** Share the terrain's water binding. One lookup for a patch address and one
 * for the four corners, regardless of how many bends the river has. */
export async function prepareRiverBank(water: RiverHabitatSet, width: number, effects: TerrainWaterEffects, signal: AbortSignal) {
  const work = new CooperativeWork({ signal });
  const field = await work.run("river-bank", riverBankSteps(water, width));
  if (!field) return null;
  const { minX, minZ, nx, nz, directory, patches } = field;
  const atlas = new TerrainWaterAtlas(effects.pool);
  const address = atlas.add(directory);
  const read = atlas.add(patches[0]!);
  for (let i = 1; i < patches.length; i++) atlas.add(patches[i]!);
  try {
    await atlas.prepare(work);
    work.check();
    const riverBank = TSL.Fn(([xz]: [Node<"vec2">]) => {
      const local = xz.sub(TSL.vec2(minX, minZ)).toVar();
      const tile = TSL.ivec2(TSL.floor(local.div(SIZE))).toVar();
      const weight = TSL.float(0).toVar();
      TSL.If(effects.enabled.and(tile.x.greaterThanEqual(0)).and(tile.y.greaterThanEqual(0))
        .and(tile.x.lessThan(nx)).and(tile.y.lessThan(nz)), () => {
        const slot = TSL.int(waterScalar(address, tile.y.mul(nx).add(tile.x))).toVar();
        TSL.If(slot.greaterThan(0), () => {
          const cell = TSL.ivec2(local).sub(tile.mul(SIZE));
          const w = read(slot.sub(1).mul(SIZE * SIZE).add(cell.y.mul(SIZE)).add(cell.x)).toVar();
          const f = TSL.fract(local);
          weight.assign(TSL.mix(TSL.mix(w.x, w.y, f.x), TSL.mix(w.z, w.w, f.x), f.y));
        });
      });
      return weight;
    });
    return { riverBank, caustics: false, dispose: () => atlas.dispose() };
  } catch (error) {
    atlas.dispose();
    throw error;
  }
}

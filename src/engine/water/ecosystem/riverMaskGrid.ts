import type { Vec3 } from "../../../core/index.ts";
import { compileLakePlacementMasks, LAKE_BRUSH_CELL, type LakeBrushLayer } from "./lakeBrushMask.ts";
import { lakeEcosystemLayerSeed } from "./lakeEcosystemRules.ts";
import { RIVER_PATCH_SIZE, RiverHabitatFlag } from "./riverHabitat.ts";
import { riverGridBuilder, riverGridSteps, type Rgb } from "./riverHabitatGrid.ts";
import { riverBend, riverPlacementSample, sampleRiverSet, type RiverHabitatSet } from "./riverHabitatSet.ts";
import { resolveRiverReaches, riverReachOwner, type RiverReach } from "./riverReaches.ts";

export type RiverMask =
  | { mode: "depth" | "curvature" | "shelter" }
  | { mode: "flow"; speed: number }
  | { mode: "reaches"; reaches: readonly RiverReach[]; blend: number; picked: string | undefined }
  | { mode: "brush"; layers: readonly LakeBrushLayer[]; layer: string; locks: readonly { position: Vec3; active: boolean }[] };

const BLUE: Rgb = [0.025, 0.08, 0.85], CYAN: Rgb = [0.02, 0.95, 1], GOLD: Rgb = [1, 0.8, 0.025];
const ORANGE: Rgb = [1, 0.18, 0.02], GREEN: Rgb = [0.02, 0.95, 0.22], WHITE: Rgb = [1, 1, 1];
const FAINT = { color: CYAN, alpha: 0.12 }, SKIP = { color: WHITE, alpha: 0 };
const { unknown, wet, contested, fall } = RiverHabitatFlag;

function ramp(a: Rgb, b: Rgb, value: number): Rgb {
  const t = Math.max(0, Math.min(1, value));
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

function reachColor(id: string): Rgb {
  const hue = (lakeEcosystemLayerSeed(0, "reach", id) % 360) / 60;
  const channel = (offset: number) => Math.max(0.04, Math.min(1, Math.abs((hue + offset) % 6 - 3) - 1));
  return [channel(0), channel(4), channel(2)];
}

export function* riverMaskGridSteps(set: RiverHabitatSet, width: number, mask: RiverMask) {
  if (mask.mode === "brush") return yield* brushSteps(set, mask);
  const blend = mask.mode === "reaches" ? mask.blend : 0;
  const spans = mask.mode === "reaches" ? resolveRiverReaches(set, mask.reaches, blend).spans : [];
  const colors = spans.map(span => reachColor(span.id));
  return yield* riverGridSteps(set, width, (patch, x, z) => {
    const i = z * (RIVER_PATCH_SIZE + 1) + x, flags = patch.flags[i]!;
    if (flags & unknown) return SKIP;
    const wx = patch.minX + x, wz = patch.minZ + z;
    const alpha = flags & wet || -patch.distance[i]! <= width ? 0.72 : 0.22;
    switch (mask.mode) {
      case "depth": {
        const depth = patch.level[i]! - patch.ground[i]!;
        return { color: depth < 0 ? ramp(CYAN, GOLD, -depth) : ramp(CYAN, BLUE, depth / 2), alpha };
      }
      case "flow":
        return { color: ramp(BLUE, ORANGE, mask.speed * patch.multiplier[i]! / 3), alpha };
      case "curvature": {
        const bend = riverBend(patch.width[i]!, patch.curvature[i]!, patch.lateral[i]!);
        return { color: ramp(WHITE, bend < 0 ? ORANGE : GREEN, Math.abs(bend)), alpha };
      }
      case "shelter":
        return { color: ramp(BLUE, GOLD, riverPlacementSample(set, wx, wz)?.shelter ?? 0), alpha };
      case "reaches": {
        if (flags & (contested | fall)) return FAINT;
        const owner = riverReachOwner({ spans, blend }, {
          x: wx, z: wz, chain: patch.chain[i]!, arc: patch.arc[i]!, lateral: patch.lateral[i]!,
        });
        return owner < 0 ? FAINT : { color: colors[owner]!, alpha: spans[owner]!.id === mask.picked ? 0.87 : 0.52 };
      }
    }
  }, false);
}

function* brushSteps(set: RiverHabitatSet, mask: Extract<RiverMask, { mode: "brush" }>) {
  const grid = riverGridBuilder();
  const { paint, erase, exclude } = compileLakePlacementMasks(mask.layers)(mask.layer) ?? {};
  const height = (x: number, z: number) => {
    const sample = sampleRiverSet(set, x, z);
    return sample && (sample.flags & wet ? sample.level : sample.ground);
  };
  // Separate corners keep the two-metre cell edges sharp, even where colours meet.
  const quad = (x: number, z: number, size: number, color: Rgb, y?: number) => {
    const a = y ?? height(x, z), b = y ?? height(x + size, z);
    const c = y ?? height(x, z + size), d = y ?? height(x + size, z + size);
    if (a === null || b === null || c === null || d === null || !Number.isFinite(a + b + c + d)) return;
    const base = grid.vertex(x, a + 0.1, z, color, 0.9);
    grid.vertex(x + size, b + 0.1, z, color, 0.9);
    grid.vertex(x, c + 0.1, z + size, color, 0.9);
    grid.vertex(x + size, d + 0.1, z + size, color, 0.9);
    grid.indices.push(base, base + 2, base + 1, base + 1, base + 2, base + 3);
  };
  for (const key of new Set([...Object.keys(paint ?? {}), ...Object.keys(erase ?? {}), ...Object.keys(exclude ?? {})])) {
    const [cx, cz] = key.split(",").map(Number);
    const color: Rgb = exclude?.[key] ? [1, 0.01, 0.05] : erase?.[key] ? GOLD : GREEN;
    for (let dz = 0; dz < LAKE_BRUSH_CELL; dz++) for (let dx = 0; dx < LAKE_BRUSH_CELL; dx++) {
      quad(cx! * LAKE_BRUSH_CELL + dx, cz! * LAKE_BRUSH_CELL + dz, 1, color);
    }
    yield;
  }
  for (const { position: [x, y, z], active } of mask.locks) {
    const ground = height(x, z);
    const top = ground !== null && Number.isFinite(ground) ? ground : y;
    quad(x - 0.5, z - 0.5, 1, active ? CYAN : [1, 0.02, 1], top + 0.6);
  }
  return grid.finish();
}

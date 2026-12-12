import { createCoastSampler } from "./coastSampler.ts";
import { createGeologyAnalysisSampler } from "./geologyAnalysis.ts";
import type { WorldTerrainDef, WorldTerrainLayerDef } from "./terrainTypes.ts";
import { worldTerrainExtent } from "./worldTerrainActor.ts";

export const GEOLOGY_VIEWS = ["protection", "deposition", "paint", "footprint"] as const;
export type GeologyView = typeof GEOLOGY_VIEWS[number];
type RGB = readonly [number, number, number];

/** First recognized word in layer id, then display name, then physical material.
 * Split camel case and separators. Unclassified cover stays green. Linear RGB. */
export function geologyPaintColor(layer: Pick<WorldTerrainLayerDef, "id" | "name" | "physicalMaterial">): RGB {
  for (const field of [layer.id, layer.name, layer.physicalMaterial ?? ""]) {
    for (const word of field.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase().split(/[^a-z]+/)) {
      if (["rock", "rocky", "stone", "cliff", "granite", "sandstone"].includes(word)) return [0.48, 0.5, 0.54];
      if (["earth", "soil", "mud", "dirt"].includes(word)) return [0.45, 0.17, 0.045];
      if (["sand", "sandy", "beach"].includes(word)) return [1, 0.77, 0.1];
    }
  }
  return [0.08, 0.54, 0.12];
}

const PARTS = { cliff: [255, 68, 30], ledge: [60, 230, 105], outcrop: [245, 66, 205], shelf: [255, 195, 30] } as const;
const SHORE = { cliff: [200, 65, 25], platform: [40, 210, 195], cove: [40, 125, 255], beach: [255, 220, 75] } as const;

type OverlayDef = Pick<WorldTerrainDef, "geology" | "origin" | "tilesX" | "tilesZ" | "tileQuads" | "spacing">;

export function geologyOverlaySize(def: OverlayDef): [number, number] {
  const [x, z] = worldTerrainExtent(def);
  return [Math.min(1024, Math.ceil(x)), Math.min(1024, Math.ceil(z))];
}

/** Linear RGBA8, north at v=0. Paint uses the live weights in the material instead. */
export function rasterizeGeologyOverlay(
  def: OverlayDef, mode: Exclude<GeologyView, "paint">, bytes?: Uint8Array,
  target?: Uint8Array,
) {
  const [width, height] = geologyOverlaySize(def);
  const pixels = target ?? new Uint8Array(width * height * 4);
  if (pixels.length !== width * height * 4) throw new Error("Geology overlay size does not match terrain");
  const [spanX, spanZ] = worldTerrainExtent(def);
  const dx = spanX / width, dz = spanZ / height, line = Math.max(dx, dz);
  const x0 = def.origin[0] + dx / 2, z0 = def.origin[2] + dz / 2;
  pixels.fill(0);
  const paint = (i: number, color: RGB, alpha: number) => {
    pixels[i] = color[0]; pixels[i + 1] = color[1]; pixels[i + 2] = color[2]; pixels[i + 3] = alpha;
  };
  if (mode !== "footprint") {
    if (!bytes) return pixels;
    const sampler = createGeologyAnalysisSampler(def, bytes);
    const sample = mode === "protection" ? sampler.protection : sampler.erosion;
    for (let j = 0; j < height; j++) for (let i = 0; i < width; i++) {
      const value = sample(x0 + i * dx, z0 + j * dz);
      if (!value) continue;
      const at = (j * width + i) * 4;
      if (mode === "protection") paint(at, [255, 12, 8], Math.round(value * 255));
      else paint(at, value < 0 ? [255, 65, 6] : [4, 165, 255], Math.round(Math.min(1, Math.abs(value)) * 255));
    }
    return pixels;
  }
  const geology = def.geology;
  if (!geology) return pixels;
  const [ox, oz] = geology.offset ?? [0, 0];
  const coast = geology.coast;
  if (coast) {
    const sampler = createCoastSampler(coast.shoreSeed, coast, geology.offset);
    for (let j = 0; j < height; j++) for (let i = 0; i < width; i++) {
      const x = x0 + i * dx, z = z0 + j * dz;
      const s = sampler.at(sampler.frame.along(x, z));
      const d = sampler.frame.distance(x, z) - s.shift;
      if (d >= -line && d <= 8 + line) paint((j * width + i) * 4, SHORE[s.kind], Math.abs(d) <= line ? 255 : 155);
    }
  }
  // Clip each shape to its bounding rectangle instead of visiting every shape per texel.
  const draw = (x: number, z: number, rx: number, rz: number, color: RGB, distance: (u: number, v: number) => number) => {
    const cx = x + ox - x0, cz = z + oz - z0;
    const right = Math.min(width - 1, (cx + rx + line) / dx), bottom = Math.min(height - 1, (cz + rz + line) / dz);
    const left = Math.max(0, Math.ceil((cx - rx - line) / dx));
    for (let j = Math.max(0, Math.ceil((cz - rz - line) / dz)); j <= bottom; j++) {
      for (let i = left; i <= right; i++) {
        const d = distance(i * dx - cx, j * dz - cz);
        if (d <= line / 2) paint((j * width + i) * 4, color, d < -line ? 125 : 255);
      }
    }
  };
  for (const form of geology.landforms ?? []) {
    if (form.kind === "bench") {
      const [a, b] = form.radii, c = Math.cos(form.downhill), s = Math.sin(form.downhill);
      draw(...form.center, Math.hypot(c * b, s * a), Math.hypot(s * b, c * a), [190, 105, 255],
        (u, v) => (Math.hypot((c * v - s * u) / a, (c * u + s * v) / b) - 1) * Math.min(a, b));
    } else {
      for (let i = 1; i < form.points.length; i++) {
        const a = form.points[i - 1]!, b = form.points[i]!;
        const x = b.at[0] - a.at[0], z = b.at[1] - a.at[1], radius = Math.max(a.halfWidth, b.halfWidth);
        draw(a.at[0] + x / 2, a.at[1] + z / 2, Math.abs(x) / 2 + radius, Math.abs(z) / 2 + radius, [25, 150, 255], (u, v) => {
          const t = Math.max(-0.5, Math.min(0.5, (u * x + v * z) / (x * x + z * z || 1)));
          return Math.hypot(u - x * t, v - z * t) - (a.halfWidth * (0.5 - t) + b.halfWidth * (0.5 + t));
        });
      }
    }
  }
  for (const box of geology.formations ?? []) {
    const [a, b] = box.halfExtents, c = Math.cos(box.yaw), s = Math.sin(box.yaw);
    const r = Math.hypot(a, b);
    draw(...box.center, r, r, PARTS[box.kind], (u, v) => Math.max(Math.abs(c * u - s * v) - a, Math.abs(s * u + c * v) - b));
  }
  return pixels;
}

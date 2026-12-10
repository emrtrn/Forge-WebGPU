/** Brush cells are attached to the terrain in world X/Z, in a two-metre grid. */
export const LAKE_BRUSH_CELL = 2;

export interface LakeBrushLayer {
  /** Empty means the shared exclusion, otherwise a profile layer id. */
  readonly layer: string;
  readonly paint: string;
  readonly erase: string;
}

export type LakeBrushMode = "paint" | "erase" | "restore" | "exclude" | "clearExclusion";

export interface LakePlacementMask {
  readonly paint?: Readonly<Record<string, true>>;
  readonly erase?: Readonly<Record<string, true>>;
  readonly exclude?: Readonly<Record<string, true>>;
}

const cellKey = (x: number, z: number): string => `${x},${z}`;
const keysOf = (cells: string): string[] => cells.split(" ").filter((key) => /^-?\d+,-?\d+$/.test(key));

export function lakeBrushDab(cells: Set<string>, x: number, z: number, radius: number): void {
  const spacing = LAKE_BRUSH_CELL;
  for (let j = Math.floor((z - radius) / spacing); j <= Math.floor((z + radius) / spacing); j += 1) {
    for (let i = Math.floor((x - radius) / spacing); i <= Math.floor((x + radius) / spacing); i += 1) {
      if (((i + 0.5) * spacing - x) ** 2 + ((j + 0.5) * spacing - z) ** 2 <= radius ** 2) cells.add(cellKey(i, j));
    }
  }
}

export function editLakeBrushMask(
  layers: readonly LakeBrushLayer[], layer: string, mode: LakeBrushMode, cells: ReadonlySet<string>,
): readonly LakeBrushLayer[] {
  const target = mode === "exclude" || mode === "clearExclusion" ? "" : layer;
  if (cells.size === 0 || (!target && mode !== "exclude" && mode !== "clearExclusion")) return layers;
  const old = [...layers].reverse().find((entry) => entry.layer === target);
  const paint = new Set(keysOf(old?.paint ?? "")), erase = new Set(keysOf(old?.erase ?? ""));
  for (const cell of cells) {
    paint.delete(cell);
    erase.delete(cell);
    if (mode === "paint") paint.add(cell);
    if (mode === "erase" || mode === "exclude") erase.add(cell);
  }
  const encode = (set: ReadonlySet<string>): string => [...set].sort().join(" ");
  const next = { layer: target, paint: encode(paint), erase: encode(erase) };
  if ((old?.paint ?? "") === next.paint && (old?.erase ?? "") === next.erase) return layers;
  const others = layers.filter((entry) => entry.layer !== target);
  return next.paint || next.erase ? [...others, next] : others;
}

export function compileLakePlacementMasks(layers: readonly LakeBrushLayer[]): (layer: string) => LakePlacementMask | undefined {
  const table = (text: string): Readonly<Record<string, true>> | undefined => {
    const keys = keysOf(text);
    return keys.length > 0 ? Object.fromEntries(keys.map((key) => [key, true] as const)) : undefined;
  };
  const entries = new Map(layers.map(({ layer, paint, erase }) => [layer, { paint: table(paint), erase: table(erase) }]));
  const exclude = entries.get("")?.erase;
  return (layer) => {
    const { paint, erase } = entries.get(layer) ?? {};
    return paint || erase || exclude ? { ...(paint && { paint }), ...(erase && { erase }), ...(exclude && { exclude }) } : undefined;
  };
}

export function applyLakePlacementMask(mask: LakePlacementMask | undefined, x: number, z: number, habitat: number): number {
  if (!mask || habitat <= 0) return habitat;
  const cell = cellKey(Math.floor(x / LAKE_BRUSH_CELL), Math.floor(z / LAKE_BRUSH_CELL));
  if (mask.exclude?.[cell] || mask.erase?.[cell]) return 0;
  return mask.paint?.[cell] ? 1 : habitat;
}

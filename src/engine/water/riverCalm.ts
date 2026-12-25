import { riverSections } from "./ecosystem/riverSections.ts";
import type { RiverWaterRibbonData } from "./riverRibbon.ts";

export const riverCalmSpeed = (multiplier: number, calm: number) => multiplier * (1 - 0.8 * calm);

function ease(a: number, b: number, x: number) {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

/** Shared by surface shading and floating plants. Ribbon travel and gameplay flow stay intact. */
export function riverCalm(ribbon: RiverWaterRibbonData): Float32Array {
  const { lateralOffsets: offsets, bedDepths: bed, inletRows } = ribbon;
  const field = new Float32Array(bed.length);
  if (!field.length) return field;
  const rows = riverSections(ribbon, { curvatureWindow: 10 });
  const width = bed.length / rows.length;
  const step = (r: number) => rows[r]!.row ? rows[r]!.distance - rows[r - 1]!.distance : Infinity;
  const clear = rows.map(({ fall }, r) => {
    const i = r * width;
    return fall || ribbon.plunge[i] || ribbon.rapidness[i]! >= 0.35 || ribbon.foamMasks[i]! >= 0.55
      || (inletRows && r >= inletRows[0] && r < inletRows[1]) ? 0 : Infinity;
  });
  for (let r = 1; r < rows.length; r++) clear[r] = Math.min(clear[r]!, clear[r - 1]! + step(r));
  for (let r = rows.length - 2; r >= 0; r--) clear[r] = Math.min(clear[r]!, clear[r + 1]! + step(r + 1));

  // One advancing cursor per metre upstream keeps the work linear even on very finely sampled bends.
  const upstream = new Int32Array(9);
  const limit = new Float32Array(bed.length);
  const half = (width - 1) / 2;
  for (const [r, row] of rows.entries()) {
    if (!row.row) upstream.fill(r);
    const start = r * width, end = start + width - 1;
    let left = start, right = end;
    while (left < right && bed[left]! <= 0) left++;
    while (right > left && bed[right]! <= 0) right--;
    if (left === right || clear[r]! <= 2) continue;
    const span = offsets[right]! - offsets[left]!;
    if (span <= 0) continue;
    const reach = Math.min(upstream.length, Math.floor(row.distance));
    for (let k = 0; k < reach; k++) {
      let j = upstream[k]!;
      const target = row.distance - k - 1;
      while (j + 1 < r && (rows[j]!.distance + rows[j + 1]!.distance) / 2 < target) j++;
      upstream[k] = j;
    }
    for (let i = left; i <= right; i++) {
      if (bed[i]! <= 0.05) continue;
      const off = offsets[i]!, side = (off - offsets[left]!) / span - 0.5;
      limit[i] = ease(1 / 6, 0.3, Math.abs(side)) * ease(2, 6, clear[r]!);
      if (!limit[i]) continue;
      // Bend strength is the angle turned over one wet width, on the inside only.
      const bend = ease(0.08, 0.2, Math.sign(side) * row.curvature * span);
      let blocked = 0, total = 0;
      for (let k = 0; k < reach; k++) {
        const a = upstream[k]! * width;
        // Each half of an asymmetric row is linear in signed offset, even with an even lane count.
        const edge = offsets[off < 0 ? a : a + width - 1]!;
        const lane = Math.round(half + half * off / Math.abs(edge));
        const weight = upstream.length - k;
        if (lane < 0 || lane >= width || bed[a + lane]! < -0.05) blocked += weight;
        total += weight;
      }
      field[i] = Math.max(bend, total ? Math.min(1, 1.6 * blocked / total) : 0);
    }
  }

  // Symmetric exponential smoothing. A dry lane or a new chain breaks the filter.
  for (const sign of [1, -1]) {
    for (let j = 0; j < field.length; j++) {
      const i = sign > 0 ? j : field.length - 1 - j, prev = i - sign;
      if (bed[i]! > 0 && bed[prev]! > 0 && Math.floor(prev / width) === Math.floor(i / width)) {
        field[i] = field[i]! + (field[prev]! - field[i]!) * Math.exp(-Math.abs(offsets[i]! - offsets[prev]!) / 0.55);
      }
    }
  }
  for (const sign of [1, -1]) {
    for (let j = 1; j < rows.length; j++) {
      const r = sign > 0 ? j : rows.length - 1 - j, weight = Math.exp(-step(Math.max(r, r - sign)) / 1.1);
      for (let i = r * width; i < (r + 1) * width; i++) {
        const prev = i - sign * width;
        if (bed[i]! > 0 && bed[prev]! > 0) field[i] = field[i]! + (field[prev]! - field[i]!) * weight;
      }
    }
  }
  for (let i = 0; i < field.length; i++) {
    // End the exponential tail so a distant pixel can skip the slow ripple branch.
    const value = field[i]! * limit[i]!;
    field[i] = value * ease(0.01, 0.05, value);
  }

  const { labels } = riverCalmPockets(ribbon, field, rows);
  for (let i = 0; i < field.length; i++) if (!labels[i]) field[i] = 0;
  return field;
}

/** Connected cores and their downhill skirts. Zero means outside a pocket. */
export function riverCalmPockets(ribbon: RiverWaterRibbonData, field: Float32Array, rows = riverSections(ribbon)) {
  const offsets = ribbon.lateralOffsets, width = field.length / rows.length;
  const labels = new Uint32Array(field.length), areas = [0];
  const seen = new Uint8Array(field.length), kept: number[] = [];
  const visit = (i: number, add: (j: number) => void) => {
    const r = Math.floor(i / width);
    if (i % width) add(i - 1);
    if (i % width < width - 1) add(i + 1);
    if (rows[r]!.row) add(i - width);
    if (rows[r + 1]?.row) add(i + width);
  };
  for (let i = 0; i < field.length; i++) {
    if (seen[i] || field[i]! <= 0.5) continue;
    const first = kept.length;
    seen[i] = 1;
    kept.push(i);
    let area = 0;
    for (let k = first; k < kept.length; k++) {
      const u = kept[k]!, r = Math.floor(u / width);
      const lane = u % width === width - 1 ? u - 1 : u;
      area += (offsets[lane + 1]! - offsets[lane]!) * (rows[r]!.row ? rows[r]!.distance - rows[r - 1]!.distance : 0);
      visit(u, v => {
        if (!seen[v] && field[v]! > 0.5) { seen[v] = 1; kept.push(v); }
      });
    }
    if (area < 8) kept.length = first;
    else {
      for (let k = first; k < kept.length; k++) labels[kept[k]!] = areas.length;
      areas.push(area);
    }
  }
  for (const u of kept) {
    visit(u, v => {
      if (!seen[v] && field[v]! > 0 && field[v]! <= field[u]!) {
        seen[v] = 1; labels[v] = labels[u]!; kept.push(v);
      }
    });
  }
  return { labels, areas };
}

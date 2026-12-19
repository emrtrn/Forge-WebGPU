import { expect, test } from "vitest";
import { encodeSurfaceEdits, restoreSurfaceEdits } from "./surfaceEdits.ts";
import { createBrushRegion, createSurfaceQuery, type SurfaceBrush } from "./surfaceRegions.ts";

const base = { height: "bed-7", paint: "layers-3" };
const dab = { source: "manual", version: 2, priority: 10, z: 0, radius: 4, falloff: 2, strength: 1 };
const paint = { ...dab, id: "z", x: 0, operation: "paint", layer: 1, paintSpacing: 0.5 } as const;
const raise = { ...dab, id: "a", x: 3, operation: "raise", geometrySpacing: 0.5 } as const;
const surface = { height: 7, weights: [1, 0], geometrySpacing: 2, paintSpacing: 2 };

function sample(sources: readonly SurfaceBrush[], x: number) {
  return createSurfaceQuery(sources.map(createBrushRegion))(x, 0, surface);
}

test("persist only the authored brush inputs and preserve undo order across reopen", () => {
  const cached = { ...paint, page: [123], generated: true };
  const text = encodeSurfaceEdits([cached, raise], base);
  const { sources, conflicts } = restoreSurfaceEdits(text, base);
  expect(conflicts).toEqual([]);
  expect(sources).toEqual([paint, raise]);
  expect(encodeSurfaceEdits(sources, base)).toBe(text);
  expect(sample(sources, 0).weights).toEqual([0, 1]);
  expect(sample(sources, 3).height).toBe(8);
  expect(sample(sources.slice(0, -1), 3).height).toBe(7);
});

test("regeneration quarantines only dabs on a changed channel and keeps them recoverable", () => {
  const text = encodeSurfaceEdits([paint, raise], base);
  const raisedBed = restoreSurfaceEdits(text, { ...base, height: "bed-8" });
  expect(raisedBed.sources).toEqual([paint]);
  expect(raisedBed.conflicts).toEqual([{ source: raise, channel: "height", expected: "bed-7", actual: "bed-8" }]);
  const reorderedLayers = restoreSurfaceEdits(text, { ...base, paint: "layers-4" });
  expect(reorderedLayers.sources).toEqual([raise]);
  expect(reorderedLayers.conflicts).toEqual([{ source: paint, channel: "paint", expected: "layers-3", actual: "layers-4" }]);
  const changed = restoreSurfaceEdits(text, { height: "bed-8", paint: "layers-4" });
  expect(changed.sources).toEqual([]);
  expect(changed.conflicts.map(({ source }) => source)).toEqual([paint, raise]);
  expect(restoreSurfaceEdits(text, base).sources).toEqual([paint, raise]);
});

test("reject incompatible or ambiguous history before returning even a partial result", () => {
  const record = { version: 1, base, sources: [raise] };
  for (const overrides of [
    { version: 2 }, { base: { height: "bed-7" } }, { sources: [raise, raise] },
    { sources: [{ ...raise, radius: -1 }] }, { sources: [{ ...raise, operation: "unknown" }] },
  ]) {
    expect(() => restoreSurfaceEdits(JSON.stringify({ ...record, ...overrides }), base)).toThrow();
  }
  expect(() => encodeSurfaceEdits([{ ...raise, strength: NaN }], base)).toThrow();
  expect(() => restoreSurfaceEdits(JSON.stringify(record), { ...base, height: "" })).toThrow();
});

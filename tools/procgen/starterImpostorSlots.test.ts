// The starter trees' impostor slots (PG3b.6): the cropped frame table, the user's cutoff decisions and the mip bias
// survive a regeneration. A slot that lost its table would silently draw the full card; a cutoff that drifted would
// change the crown density the tone work settled on (Birch 0.6, Poplar 0.5, the rest 0.3).
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { expect, test } from "vitest";
import { decodeImpostorFrames } from "../../src/engine/procgen/bake/impostorBounds.ts";

const ROOT = resolve(import.meta.dirname, "../../content/packs/starter/procgen/trees");
const LEAF_CUTOFF: Record<string, number> = { Birch: 0.6, Poplar: 0.5 };

interface Slot { albedo: string | null; normal: string | null; views: number; frameSize?: number; frames?: string; woodCutoff?: number; leafCutoff?: number; mipBias?: number }
interface Family { generatorVersion: number; prototypes: { impostor?: Slot }[] }

const trees = readdirSync(ROOT, { withFileTypes: true })
  .filter((entry) => entry.isDirectory() && existsSync(join(ROOT, entry.name, `${entry.name}.plantfamily.json`)))
  .map((entry) => entry.name);

test("the starter pack carries its tree and shrub families", () => {
  expect(trees).toEqual(["Alnus", "Birch", "Broadleaf", "Conifer", "Cypress", "Dogwood", "Hawthorn", "Hazel", "JuniperCreeping", "JuniperUpright", "Maple", "Oak", "Oleander", "Pine", "Poplar", "Salix", "WildRose"]);
});

for (const name of trees) {
  const family = JSON.parse(readFileSync(join(ROOT, name, `${name}.plantfamily.json`), "utf8")) as Family;
  const slots = family.prototypes.flatMap((prototype) => prototype.impostor?.albedo ? [prototype.impostor] : []);
  test(`${name}: every impostor slot keeps its cropped frame table, cutoffs and mip bias`, () => {
    expect(family.generatorVersion).toBe(7);
    for (const slot of slots) {
      expect(slot.normal, "an atlas has both layers").toBeTruthy();
      expect(slot.frameSize, "the table names its frame size").toBeGreaterThan(0);
      const table = decodeImpostorFrames(slot.frames, slot.views, slot.frameSize!);
      expect(table, "a missing or unreadable table draws the full card").not.toBeNull();
      expect(table!.length).toBe(slot.views * slot.views * 4);
      for (let i = 0; i < table!.length; i += 4) {
        const [minX, maxX, minY, maxY] = [table![i]!, table![i + 1]!, table![i + 2]!, table![i + 3]!];
        expect(minX).toBeGreaterThanOrEqual(-1.001);
        expect(maxX).toBeLessThanOrEqual(1.001);
        expect(minY).toBeGreaterThanOrEqual(-1.001);
        expect(maxY).toBeLessThanOrEqual(1.001);
      }
      expect(slot.woodCutoff).toBe(0.3);
      expect(slot.leafCutoff).toBe(LEAF_CUTOFF[name] ?? 0.3);
      expect(slot.mipBias).toBe(-1);
    }
  });
}

test("the starter shrubs have no impostors", () => {
  for (const name of ["Dogwood", "Hawthorn", "Hazel", "JuniperCreeping", "JuniperUpright", "WildRose"]) {
    const family = JSON.parse(readFileSync(join(ROOT, name, `${name}.plantfamily.json`), "utf8")) as Family;
    expect(family.prototypes.every((prototype) => !prototype.impostor?.albedo)).toBe(true);
  }
});

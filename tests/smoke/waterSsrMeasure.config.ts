// `npm run measure:water-ssr`: measure:lake-ecosystem's world with its lakes' and river's Reflection Mode set to
// environment, ssr and planar, one level each. Headed real WebGPU. Not in the gate or CI.
import { cpSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { defineConfig } from "@playwright/test";
import lakeEcosystem from "./lakeEcosystemMeasure.config.ts";
import { LAKE_LEVELS, LAKE_PROJECT } from "./lakeEcosystemScene.ts";
import { REPO_ROOT } from "./renderPaths.ts";

// The imported config prepares the world in the runner only; so does this.
if (process.env.FORGE_WATER_SSR_PREPARED !== "1") {
  for (const mode of ["environment", "ssr", "planar"]) {
    const folder = join(LAKE_PROJECT, `${LAKE_LEVELS.on}-${mode}`);
    cpSync(join(LAKE_PROJECT, LAKE_LEVELS.on), folder, { recursive: true });
    const path = join(folder, "level.json");
    const level = JSON.parse(readFileSync(path, "utf8")) as { actors: { components: Record<string, Record<string, unknown>> }[] };
    let set = 0;
    for (const { components } of level.actors) for (const component of Object.values(components)) {
      if (!/^forge\.(?:lake|river)@/.test(String(component.type))) continue;
      component.reflectionMode = mode;
      set += 1;
    }
    if (set === 0) throw new Error("measure:water-ssr: the world has no inland water");
    writeFileSync(path, `${JSON.stringify(level, null, 2)}\n`);
  }
  process.env.FORGE_WATER_SSR_PREPARED = "1";
}

export default defineConfig({
  ...lakeEcosystem,
  testMatch: "waterSsr.measure.ts",
  outputDir: `${REPO_ROOT}/test-results/measure-water-ssr`,
});

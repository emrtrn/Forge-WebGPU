// Against the disposable project produced by tools/building-surfaces/preview.ts.
import { resolve } from "node:path";
import { defineConfig } from "@playwright/test";
import smoke from "../playwright.config.ts";

const root = process.env.FORGE_PROJECT_ROOT;
if (!root) throw new Error("Set FORGE_PROJECT_ROOT to the project printed by node tools/building-surfaces/preview.ts");
const server = smoke.webServer;
if (!server || Array.isArray(server)) throw new Error("Expected the render smoke dev server");
export default defineConfig({
  ...smoke,
  testDir: ".",
  testMatch: "windows.spec.ts",
  outputDir: resolve("test-results/pb6"),
  webServer: { ...server, env: { FORGE_PROJECT_ROOT: resolve(root) } },
});

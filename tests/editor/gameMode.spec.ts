import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { openEditor, projectPath, watchErrors, EXPECTED_MISSES, WEBGPU, writeLevel } from "./support.ts";

const LEVEL = "content/levels/game-mode-smoke";
const PAWN = "act_f013e046136d439d8e24129da7791002";
const MODE = "ast_e6d05b8d29f1a98eda5845b66230a3af";

function pawnYAndZ(page: Page) {
  return page.evaluate((id) => {
    const dev = (window as unknown as { __forgeDev?: { actor(key: string): { transform: { p: number[] } } | null } }).__forgeDev;
    return dev?.actor(id)?.transform.p.slice(1) ?? [];
  }, PAWN);
}

test("World Settings Game Mode starts the selected Third Person Game Mode in unsaved Play", async ({ page, context }, info) => {
  const data = JSON.parse(readFileSync(projectPath("content/levels/tps-pilot/level.json"), "utf8")) as { actors: unknown[] };
  if (WEBGPU) data.actors.push({
    id: "act_ea207bb75e2c4f1a95a423d2852f53f8", name: "Post Process", spatiallyLoaded: false,
    components: { postProcess: { type: "forge.postProcess@1", antialias: "traa" } },
  });
  const folder = writeLevel(LEVEL, "lvl_ab48480931054324abfd164d1bd69000", data.actors);
  const levelFile = join(folder, "level.json");
  const errors = await openEditor(page, { level: LEVEL, drawn: true });
  await page.getByTestId("editor-main-menu").click();
  await page.getByTestId("main-menu-world-settings").click();
  const selector = page.getByTestId("world-settings-game-mode");
  await expect(selector).toHaveValue("");
  await selector.selectOption(MODE);
  await expect(selector).toHaveValue(MODE);
  await page.getByTestId("world-settings-close").click();
  await expect(page.getByTestId("editor-save")).toBeEnabled();
  const opened = context.waitForEvent("page");
  await page.getByTestId("editor-play").click();
  const game = await opened;
  const gameErrors = watchErrors(game, EXPECTED_MISSES);
  const canvas = game.getByTestId("forge-canvas");
  await expect(canvas).toHaveAttribute("data-forge-ready", "1", { timeout: 60_000 });
  await expect(canvas).toHaveAttribute("data-forge-resource-errors", "0");
  if (WEBGPU) {
    await expect(canvas).toHaveAttribute("data-forge-backend", "webgpu");
    await expect.poll(async () => {
      const perf = JSON.parse((await canvas.getAttribute("data-forge-perf")) ?? "{}") as { pipeline?: string; mrt?: string };
      return { traa: perf.pipeline?.split(",").includes("traa"), velocity: perf.mrt?.split(",").includes("velocity") };
    }).toEqual({ traa: true, velocity: true });
  }
  await game.bringToFront();
  await info.attach("TPS pilot", { body: await canvas.screenshot(), contentType: "image/png" });
  await game.keyboard.down("KeyW");
  try {
    await expect.poll(async () => (await pawnYAndZ(game))[1] ?? 2).toBeLessThan(1.4);
    await game.keyboard.down("ShiftLeft");
    try {
      await expect.poll(async () => (await pawnYAndZ(game))[1] ?? 2).toBeLessThan(0.3);
    } finally {
      await game.keyboard.up("ShiftLeft");
    }
  } finally {
    await game.keyboard.up("KeyW");
  }
  await game.keyboard.press("Space");
  await expect.poll(async () => (await pawnYAndZ(game))[0] ?? 0, { intervals: [30, 40, 50] }).toBeGreaterThan(0.25);
  await expect.poll(async () => (await pawnYAndZ(game))[0] ?? 1).toBeLessThan(0.1);
  expect(readFileSync(levelFile, "utf8")).not.toContain(MODE);
  await page.bringToFront();
  await page.getByTestId("editor-save").click();
  await expect.poll(() => JSON.parse(readFileSync(levelFile, "utf8")).settings.gameMode).toBe(MODE);
  expect([...errors, ...gameErrors]).toEqual([]);
});

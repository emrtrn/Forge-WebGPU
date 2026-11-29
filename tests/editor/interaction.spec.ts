import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { EXPECTED_MISSES, projectPath, WEBGL_QUERY, WEBGPU, watchErrors, writeLevel } from "./support.ts";

// Interaction (plan S1): the TPS pilot's door, moved in front of the Player
// Start. The engine focuses it, the starter game prompts it, and the interact
// key swings it open and shut through its behavior.
const LEVEL = "content/levels/interaction-smoke";
const DOOR = "act_f3966ba8df96422983486ffd5b36ee72";

function doorYaw(page: Page) {
  return page.evaluate((id) => {
    const dev = (window as unknown as { __forgeDev?: { actor(key: string): { transform: { r: number[] } } | null } }).__forgeDev;
    const r = dev?.actor(id)?.transform.r;
    return r ? 2 * Math.atan2(r[1]!, r[3]!) : null;
  }, DOOR);
}

test("the TPS pilot's door is prompted and the interact key opens and shuts it", async ({ page }, info) => {
  const pilot = JSON.parse(readFileSync(projectPath("content/levels/tps-pilot/level.json"), "utf8")) as {
    settings: { gameMode: string };
    actors: { id: string; transform: { p: number[] } }[];
  };
  const door = pilot.actors.find(({ id }) => id === DOOR)!;
  door.transform.p = [-0.5, 0, 0.4];
  const folder = writeLevel(LEVEL, "lvl_5d0c2f8e9a6b4c71b3e1f0a2d4c6e800", pilot.actors);
  const file = join(folder, "level.json");
  const level = JSON.parse(readFileSync(file, "utf8")) as { settings: Record<string, unknown> };
  level.settings.gameMode = pilot.settings.gameMode;
  writeFileSync(file, `${JSON.stringify(level, null, 2)}\n`);

  const errors = watchErrors(page, EXPECTED_MISSES);
  await page.goto(`/?level=${encodeURIComponent(LEVEL)}${WEBGL_QUERY}`);
  const canvas = page.getByTestId("forge-canvas");
  await expect(canvas).toHaveAttribute("data-forge-ready", "1", { timeout: 60_000 });
  await expect(canvas).toHaveAttribute("data-forge-resource-errors", "0");
  if (WEBGPU) await expect(canvas).toHaveAttribute("data-forge-backend", "webgpu");
  const prompt = page.getByText("E  Door", { exact: true });
  await expect(prompt).toBeVisible();
  expect(await doorYaw(page)).toBeCloseTo(0);
  await canvas.click();

  await page.keyboard.press("KeyE");
  await expect.poll(() => doorYaw(page)).toBeCloseTo(Math.PI / 2);
  await info.attach("door open", { body: await canvas.screenshot(), contentType: "image/png" });
  await page.keyboard.press("KeyE");
  await expect.poll(() => doorYaw(page)).toBeCloseTo(0);
  await expect(prompt).toBeVisible();
  expect(errors).toEqual([]);
});

import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";
import { dragHandle, gizmoHandles, IDENTITY, named, openEditor, projectPath, shape, writeLevel } from "./support.ts";

const LEVEL = "content/levels/gameplay-spline-smoke";
const SPLINE = "act_000000000000000000000000000000b1";

test("D27 places gameplay splines and edits a point with one undo step", async ({ page }) => {
  writeLevel(LEVEL, "lvl_000000000000000000000000000000b1", [
    { id: "act_000000000000000000000000000000b2", name: "Floor", spatiallyLoaded: false,
      transform: { ...IDENTITY, p: [0, -1, 0], s: [25, 1, 25] }, components: { shape: shape() } },
    { id: SPLINE, name: "Route", spatiallyLoaded: false, transform: IDENTITY,
      components: { spline: { type: "forge.spline@1", points: [[-3, 0, 0], [3, 0, 0]] } } },
  ]);
  const errors = await openEditor(page, { level: LEVEL, drawn: true });
  await named(page, "Route").click();
  await page.getByTestId("tool-move").click();
  const canvas = page.getByTestId("forge-canvas");
  await expect(canvas).toHaveAttribute("data-forge-spline-points", /gameplay\/0/);
  const markers = async () => JSON.parse((await canvas.getAttribute("data-forge-spline-points"))!) as Record<string, [number, number]>;
  const points = await markers();
  const actorOrigin = (await gizmoHandles(canvas)).origin;
  await page.mouse.click(...points["gameplay/1"]!);
  await expect.poll(async () => (await gizmoHandles(canvas)).origin).not.toEqual(actorOrigin);
  await dragHandle(page, canvas, "move:x", 45);
  await expect(page.getByTestId("editor-undo")).toBeEnabled();
  await expect.poll(async () => (await markers())["gameplay/1"]).not.toEqual(points["gameplay/1"]);
  await page.getByTestId("editor-undo").click();
  await expect.poll(async () => (await markers())["gameplay/1"]).toEqual(points["gameplay/1"]);
  await page.getByTestId("editor-redo").click();
  await page.getByTestId("editor-save").click();
  await expect(page.getByTestId("editor-status")).toHaveText(/^Saved \d+ files?$/);
  const level = JSON.parse(readFileSync(projectPath(`${LEVEL}/level.json`), "utf8"));
  const route = level.actors.find((actor: { id: string }) => actor.id === SPLINE);
  expect(route.transform).toEqual(IDENTITY);
  expect(route.components.spline.points[0]).toEqual([-3, 0, 0]);
  expect(route.components.spline.points[1]).not.toEqual([3, 0, 0]);
  expect(errors).toEqual([]);
});

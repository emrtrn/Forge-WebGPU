// A production build under a sub folder (F06): the game opens its start level
// from the build's static content, every request stays under the base path,
// nothing goes to the dev server's endpoints, and the editor is not there.

import { expect, test } from "@playwright/test";

const BASE = "/forge-base/";

test("the build opens its start level under a sub folder, reading only from it", async ({ page }) => {
  const errors: string[] = [];
  const requests: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (url.protocol === "http:" || url.protocol === "https:") requests.push(url.pathname);
  });
  await page.goto(`${BASE}?forceWebGL`);
  const ready = page.locator("canvas[data-forge-ready='1']");
  const bootError = page.getByTestId("boot-error");
  await expect(ready.or(bootError)).toBeVisible({ timeout: 90_000 });
  expect(await bootError.isVisible() ? await bootError.innerText() : "").toBe("");
  await expect(ready).toHaveAttribute("data-forge-backend", "webgl2");
  await expect(page.getByTestId("forge-backend-badge")).toHaveText("WebGL2 test mode");
  await expect(ready).toHaveAttribute("data-forge-resource-errors", "0");

  expect(requests.filter((path) => !path.startsWith(BASE))).toEqual([]);
  expect(requests.filter((path) => path.includes("/__forge/"))).toEqual([]);
  expect(requests.some((path) => path.endsWith("/forge/files/project/content/levels/main/level.json"))).toBe(true);
  expect(errors).toEqual([]);

  // The editor is a development page: a build has none.
  await page.goto(`${BASE}?editor&forceWebGL`);
  await expect(page.getByTestId("forge-editor")).toHaveCount(0);
});

test("the Starter checkpoint menu saves and restores a named slot in the production build", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const ready = page.locator("canvas[data-forge-ready='1']");
  await page.goto(`${BASE}?forceWebGL`);
  await expect(ready).toBeVisible({ timeout: 90_000 });
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Save Slot 1", exact: true }).click();
  await expect(page.locator('[data-ui-id="oneStatus"]')).toContainText("Saved");
  await expect(page.locator('[data-ui-id="oneLevel"]')).toHaveText("main");
  await Promise.all([
    page.waitForURL((url) => url.searchParams.get("checkpoint") === "slot-1"),
    page.getByRole("button", { name: "Load Slot 1", exact: true }).click(),
  ]);
  await expect(ready).toBeVisible({ timeout: 90_000 });
  await page.keyboard.press("Escape");
  await expect(page.locator('[data-ui-id="oneStatus"]')).toContainText("Saved");
  await page.getByRole("button", { name: "Delete Slot 1", exact: true }).click();
  await expect(page.locator('[data-ui-id="oneStatus"]')).toHaveText("Empty");
  expect(errors).toEqual([]);
});

test("production reports a missing WebGPU adapter without creating a WebGL2 context", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "gpu", { value: { requestAdapter: async () => null } });
    const requested: string[] = [];
    Object.assign(window, { contextRequests: requested });
    const getContext = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, options?: unknown) {
      requested.push(type);
      return Reflect.apply(getContext, this, [type, options]);
    } as typeof getContext;
  });

  await page.goto(BASE);
  await expect(page.getByTestId("boot-error")).toContainText("WebGPU is required");
  await expect(page.getByTestId("forge-canvas")).toHaveCount(0);
  const requested = await page.evaluate(() => (window as unknown as { contextRequests: string[] }).contextRequests);
  expect(requested).not.toContain("webgl2");
});

for (const [browser, userAgent] of [
  ["Firefox", "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:151.0) Gecko/20100101 Firefox/151.0"],
  ["Android Chrome", "Mozilla/5.0 (Linux; Android 16) AppleWebKit/537.36 Chrome/157.0.0.0 Mobile Safari/537.36"],
] as const) {
  test(`production points ${browser} users to a supported desktop browser`, async ({ page }) => {
    await page.addInitScript((agent) => {
      Object.defineProperty(navigator, "userAgentData", { value: undefined });
      Object.defineProperty(navigator, "userAgent", { value: agent });
    }, userAgent);

    await page.goto(BASE);
    await expect(page.getByTestId("boot-error")).toContainText("desktop Chrome or Microsoft Edge");
    await expect(page.getByTestId("forge-canvas")).toHaveCount(0);
  });
}

import { expect, test, type Locator } from "@playwright/test";
import { IDENTITY, named, openEditor, shape, writeLevel } from "./support.ts";

const LEVEL = "content/levels/navigation-smoke";
const FILL_TINT = 12;
const WIRE_TINT = 8;

test.beforeAll(() => {
  writeLevel(LEVEL, "lvl_0000000000000000000000000000a17e", [{
    id: "act_0000000000000000000000000000a17e",
    name: "Ground",
    class: null,
    parent: null,
    spatiallyLoaded: false,
    transform: { ...IDENTITY, p: [0, -0.25, 0], s: [48, 1, 48] },
    components: { shape: shape("cube", "#808080") },
  }]);
});

/** Average blue-minus-red over the middle of the ground, away from the volume's edges. */
async function floorTint(canvas: Locator): Promise<number> {
  const png = await canvas.screenshot();
  return canvas.page().evaluate(async (imageData) => {
    const image = new Image();
    image.src = `data:image/png;base64,${imageData}`;
    await image.decode();
    const sample = document.createElement("canvas");
    sample.width = 32;
    sample.height = 32;
    const context = sample.getContext("2d")!;
    context.drawImage(image, image.width / 2 - 16, image.height / 2 - 16, 32, 32, 0, 0, 32, 32);
    const { data } = context.getImageData(0, 0, 32, 32);
    let blueMinusRed = 0;
    for (let i = 0; i < data.length; i += 4) blueMinusRed += data[i + 2]! - data[i]!;
    return blueMinusRed / (data.length / 4);
  }, png.toString("base64"));
}

test("Navigation Volume can be edited and the preview updates after collider edits and undo", async ({ page }, info) => {
  await page.addInitScript((level) => {
    localStorage.setItem(`forge.editor.cameraPose.${encodeURIComponent(`Starter/${level}`)}`, JSON.stringify({
      position: [0, 18, 8], quaternion: [-Math.sin(Math.atan2(18, 8) / 2), 0, 0, Math.cos(Math.atan2(18, 8) / 2)],
      up: [0, 1, 0],
    }));
  }, LEVEL);
  const errors = await openEditor(page, { level: LEVEL, drawn: true });
  await page.getByTestId("add-actor-button").hover();
  await page.locator(".add-actor-category-label", { hasText: "Volumes" }).hover();
  await page.locator('[data-add-key="forge.navigationVolume"]').click();
  await expect(named(page, "Navigation Volume")).toHaveClass(/active/);
  const width = page.getByTestId("detail-volume-size[0]");
  await expect(width).toHaveValue("20");
  await width.fill("22");
  await width.press("Enter");
  await expect(width).toHaveValue("22");
  await page.getByTestId("editor-save").click();
  await expect(page.getByTestId("editor-save")).toBeDisabled();
  await expect(page.getByTestId("editor-save")).toHaveAttribute("aria-busy", "false"); // disabled already while the save runs
  await page.reload();
  const canvas = page.getByTestId("forge-canvas");
  await expect(canvas).toHaveAttribute("data-forge-ready", "1", { timeout: 60_000 });
  await named(page, "Navigation Volume").click();
  await expect(width).toHaveValue("22");

  await named(page, "Ground").click();
  const show = page.getByTestId("show-button");
  const navigation = page.locator('[data-show-choice="navigation"]');
  const baseline = await floorTint(canvas);
  await show.hover();
  await navigation.click();
  await expect(navigation).toHaveAttribute("aria-pressed", "true");
  await expect.poll(() => floorTint(canvas), { timeout: 20_000 }).toBeGreaterThan(baseline + FILL_TINT);

  const collision = page.getByTestId("detail-shape-collision");
  await collision.uncheck();
  // The volume's blue wire remains visible when the floor polygons disappear.
  await expect.poll(async () => Math.abs(await floorTint(canvas) - baseline)).toBeLessThan(WIRE_TINT);
  await page.getByTestId("editor-undo").click();
  await expect(collision).toBeChecked();
  await expect.poll(() => floorTint(canvas)).toBeGreaterThan(baseline + FILL_TINT);
  await canvas.screenshot({ path: info.outputPath("navigation-preview.png") });

  await show.hover();
  await navigation.click();
  await expect(navigation).toHaveAttribute("aria-pressed", "false");
  await expect.poll(async () => Math.abs(await floorTint(canvas) - baseline)).toBeLessThan(4);
  expect(errors).toEqual([]);
});

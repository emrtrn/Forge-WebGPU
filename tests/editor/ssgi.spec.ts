import { expect, test } from "@playwright/test";
import sharp from "sharp";
import { IDENTITY, named, openEditor, shape, WEBGPU, writeLevel } from "./support.ts";

// Two coloured walls under white ambient light. Only diffuse bounce can tint the grey floor.
test("Cinematic SSGI transfers each wall's colour to the adjacent floor", async ({ page }, info) => {
  test.skip(!WEBGPU, "SSGI requires WebGPU");
  const level = "content/levels/ssgi-bounce";
  // A Forge cube has a 0.5 m side. Specify the test geometry in metres.
  const box = (name: string, color: string, p: number[], size: number[]) => ({
    name, transform: { ...IDENTITY, p, s: size.map((m) => 2 * m) }, components: { shape: { ...shape("cube", color), castShadow: false } },
  });
  const actors = [
    box("Floor", "#cccccc", [0, -0.1, 0], [6, 0.2, 8]),
    box("Left", "#ff1010", [-1.6, 1, 0], [0.2, 2, 5]),
    box("Right", "#10ff10", [1.6, 1, 0], [0.2, 2, 5]),
    { name: "Ambient", components: { light: { type: "forge.skyLight@1", intensity: 0, ambientIntensity: 2 } } },
    { name: "Post Process", components: { post: { type: "forge.postProcess@1", antialias: "traa", ao: { enabled: true, radius: 2 } } } },
  ];
  writeLevel(level, "lvl_1806d84b8437463488de46545dda8836", actors.map((actor, i) => ({
    ...actor, id: `act_${String(i + 1).padStart(32, "0")}`, spatiallyLoaded: false,
  })));
  await page.addInitScript((level) => {
    localStorage.setItem("forge.editor.showFlags", JSON.stringify({ grid: false }));
    localStorage.setItem(`forge.editor.cameraPose.${encodeURIComponent(`Starter/${level}`)}`, JSON.stringify({
      position: [0, 4, 4], quaternion: [-Math.sin(Math.PI / 8), 0, 0, Math.cos(Math.PI / 8)], up: [0, 1, 0],
    }));
  }, level);
  const errors = await openEditor(page, { level, drawn: true });
  const canvas = page.getByTestId("forge-canvas");
  const sample = async (pass: string, name = pass) => {
    await expect(canvas).toHaveAttribute("data-forge-perf", new RegExp(`scene,${pass},traa`), { timeout: 15_000 });
    const shot = await canvas.screenshot({ path: info.outputPath(`${name}.png`) });
    const { width, height } = await sharp(shot).metadata();
    // At the centre scanline the walls start 0.328 viewport heights from centre (44 degree vertical FOV).
    const patch = async (side: number) => {
      const size = Math.round(height * 0.025);
      const left = Math.round(width / 2 + side * height * 0.3 - size / 2);
      const top = Math.round((height - size) / 2);
      const mean = await sharp(shot).extract({ left, top, width: size, height: size }).resize(1, 1, { kernel: "linear" }).raw().toBuffer();
      return mean[0]! - mean[1]!;
    };
    return [await patch(-1), await patch(1)] as const;
  };
  const neutral = await sample("gtao");
  await page.getByTestId("quality-button").hover();
  await page.locator('[data-quality-choice="cinematic"]').click();
  await page.mouse.move(0, 0);
  const bounce = await sample("ssgi");
  console.log("Floor red minus green (left, right)", { neutral, bounce });
  expect(Math.max(...neutral.map(Math.abs))).toBeLessThan(3);
  expect(bounce[0]).toBeGreaterThan(5);
  expect(bounce[1]).toBeLessThan(-5);

  // The legacy AO radius above still works. A zero GI gain removes the tint without disabling SSGI.
  await named(page, "Post Process").click();
  const field = (key: string) => page.getByTestId(`detail-post-ssgi.${key}`);
  const edit = async (key: string, value: string) => {
    await field(key).fill(value);
    await field(key).press("Enter");
  };
  await expect(field("radius")).toHaveValue("0");
  await edit("giIntensity", "0");
  await expect.poll(async () => Math.max(...(await sample("ssgi", "occlusion-only")).map(Math.abs))).toBeLessThan(3);
  await edit("giIntensity", "15");
  await edit("radius", "3");
  await edit("thickness", "0.75");
  await edit("sliceCount", "3");
  await edit("stepCount", "12");
  await page.getByTestId("editor-save").click();
  await expect(page.getByTestId("editor-save")).toBeDisabled();
  await expect(page.getByTestId("editor-save")).toHaveAttribute("aria-busy", "false"); // disabled already while the save runs
  await page.reload();
  await expect(canvas).toHaveAttribute("data-forge-ready", "1", { timeout: 60_000 });
  await named(page, "Post Process").click();
  for (const [key, value] of Object.entries({ giIntensity: "15", radius: "3", thickness: "0.75", sliceCount: "3", stepCount: "12" })) {
    await expect(field(key)).toHaveValue(value);
  }
  await expect(page.getByTestId("detail-post-ao.radius")).toHaveValue("2");
  const tuned = await sample("ssgi", "tuned");
  expect(tuned[0]).toBeGreaterThan(5);
  expect(tuned[1]).toBeLessThan(-5);
  expect(errors).toEqual([]);
});

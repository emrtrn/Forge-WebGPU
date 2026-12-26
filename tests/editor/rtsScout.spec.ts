import { resolve } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { createServer, type ViteDevServer } from "vite";
import { BACKEND, projectPath, watchErrors, WEBGL_QUERY } from "./support.ts";

const UNIT = "act_2699d8d7b1f2411583afea1d9138a71c";
let server: ViteDevServer;

test.beforeAll(async () => {
  // The RTS project is opened read-only. Keep Vite's cache in this run's project copy.
  const previous = process.env.FORGE_PROJECT_ROOT;
  process.env.FORGE_PROJECT_ROOT = resolve("samples/rts");
  try {
    server = await createServer({
      cacheDir: projectPath(".forge/rts-vite-cache"),
      // Vite reads port 0 as unset (5173); the project config's strictPort would fail when it is taken.
      server: { host: "127.0.0.1", port: 0, strictPort: false },
    });
    await server.listen();
  } finally {
    if (previous === undefined) delete process.env.FORGE_PROJECT_ROOT;
    else process.env.FORGE_PROJECT_ROOT = previous;
  }
});

test.afterAll(async () => { await server?.close(); });

async function trackScout(page: Page): Promise<void> {
  await page.evaluate((id) => {
    interface Pose {
      readonly transform: { readonly p: readonly number[]; readonly r: readonly number[] };
    }
    interface SceneObject {
      readonly quaternion: { toArray(): number[] };
      getObjectByName(name: string): SceneObject | undefined;
      getObjectByProperty(name: string, value: unknown): SkinnedObject | undefined;
    }
    interface SkinnedObject extends SceneObject {
      readonly skeleton: { getBoneByName(name: string): SceneObject | undefined };
    }
    const dev = (window as unknown as {
      __forgeDev: {
        actor(id: string): Pose | null;
        host(): { readonly world: { readonly scene: SceneObject } } | null;
      };
    }).__forgeDev;
    const frames: { p: readonly number[]; r: readonly number[]; thigh: number[] }[] = [];
    Object.assign(window, { scoutFrames: frames });
    const frame = () => {
      const actor = dev.actor(id);
      const body = dev.host()?.world.scene.getObjectByName("Scout/body");
      // Bones live outside the scene; the drawn mesh's skeleton holds them.
      const bone = body?.getObjectByProperty("isSkinnedMesh", true)?.skeleton.getBoneByName("thigh_l");
      if (actor && bone) frames.push({ ...actor.transform, thigh: bone.quaternion.toArray() });
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  }, UNIT);
}

interface ScoutFrame { readonly p: number[]; readonly r: number[]; readonly thigh: number[] }
const frames = (page: Page): Promise<ScoutFrame[]> =>
  page.evaluate(() => (window as unknown as { scoutFrames: ScoutFrame[] }).scoutFrames);

const poseDistance = (a: readonly number[], b: readonly number[]): number =>
  Math.min(Math.hypot(...a.map((value, i) => value - b[i]!)), Math.hypot(...a.map((value, i) => value + b[i]!)));

test("Scout walks around the wall, faces the route, and returns to idle at both goals", async ({ page }, info) => {
  const errors = watchErrors(page);
  await page.goto(`${server.resolvedUrls!.local[0]!}${WEBGL_QUERY.replace(/^&/, "?")}`);
  const canvas = page.getByTestId("forge-canvas");
  await expect(canvas).toHaveAttribute("data-forge-ready", "1", { timeout: 60_000 });
  await expect(canvas).toHaveAttribute("data-forge-backend", BACKEND);
  await expect(canvas).toHaveAttribute("data-forge-resource-errors", "0");
  await trackScout(page);
  await expect.poll(async () => (await frames(page)).length).toBeGreaterThan(3);
  const idle = (await frames(page)).at(-1)!;
  const label = page.getByText("Scout", { exact: true });
  await expect(label).toBeVisible();
  const homeLabel = (await label.boundingBox())!;

  await page.keyboard.press("KeyE");
  await expect.poll(async () => {
    const trace = await frames(page);
    return trace.some(({ thigh }, i) =>
      i > 0 && Math.hypot(trace[i]!.p[0]! + 6, trace[i]!.p[2]! - 4) > 0.3 && poseDistance(thigh, idle.thigh) > 0.15);
  }, { timeout: 20_000 }).toBe(true);
  await info.attach("Scout follows the Recast route", { body: await canvas.screenshot(), contentType: "image/png" });
  const atGoal = (x: number, z: number) => async () => {
    const recent = (await frames(page)).slice(-8);
    const current = recent.at(-1)!;
    return Math.hypot(current.p[0]! - x, current.p[2]! - z) < 0.3 &&
      recent.every(({ p, thigh }) => p[0] === current.p[0] && p[2] === current.p[2] && poseDistance(thigh, idle.thigh) < 0.08);
  };
  await expect.poll(atGoal(6, -5), { timeout: 25_000 }).toBe(true);
  const trace = await frames(page);
  const crossing = trace.filter(({ p }) => Math.abs(p[0]!) < 0.45);
  expect(crossing.length).toBeGreaterThan(0);
  expect(crossing.every(({ p }) => Math.abs(p[2]!) > 4.25)).toBe(true);
  const facing = trace.slice(1).filter(({ p, r }, i) => {
    const previous = trace[i]!.p;
    const dx = p[0]! - previous[0]!, dz = p[2]! - previous[2]!;
    const distance = Math.hypot(dx, dz);
    const yaw = 2 * Math.atan2(r[1]!, r[3]!);
    return distance > 0.02 && (-Math.sin(yaw) * dx - Math.cos(yaw) * dz) / distance > 0.95;
  });
  expect(facing.length).toBeGreaterThan(10);
  expect(Math.abs((await label.boundingBox())!.x - homeLabel.x)).toBeGreaterThan(40);

  await page.keyboard.press("KeyE");
  await expect.poll(atGoal(-6, 4), { timeout: 25_000 }).toBe(true);
  expect(errors).toEqual([]);
});

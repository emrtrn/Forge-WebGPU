// PRE A3. One browser context per shot. No probes in the clean image or timing sample.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import type { RenderHost } from "../../src/render/host/renderHost.ts";
import { gpuMemory, installGpuMemory } from "./gpuMemory.ts";
import { riverBaseline } from "./riverBaseline.ts";
import { evaluate, settle } from "./lakeMeasurePage.ts";
import { RENDER_REFS, SMOKE_QUALITY, SMOKE_VIEWPORT } from "./renderPaths.ts";
import { RIVER_CAMERA, RIVER_WORLDS } from "./riverReference.ts";
import { surveyRiver } from "./riverSurvey.ts";
import { git, isOptionalHlodMiss, openSmokeLevel } from "./smokePage.ts";

type Shot = ReturnType<typeof surveyRiver>["poses"][number];
interface ProbeDev {
  host(): RenderHost;
  cameraFov(fov: number): void;
  waterResult(actor: string): Promise<string | undefined>;
}

// Actual depth-tested objects, so an occluded bed marker stays occluded.
// Short alternating bars at the mean surface are spaced one centimetre apart.
async function probes(page: Page, shot: Shot, path: string) {
  await page.evaluate(async ({ passage, shallow, banks, id }) => {
    const modulePath = "/@id/three/webgpu";
    const three: typeof import("three/webgpu") = await import(modulePath);
    const scene = window.__forgeDev.host()!.world!.scene;
    const group = new three.Group();
    group.name = "PRE reference markers";
    const geometry = new three.BoxGeometry();
    const colors = [0xff32ce, 0xffe221, 0x00e5ff, 0xffffff, 0x171717].map(color =>
      new three.MeshBasicMaterial({ color, toneMapped: false }));
    function mark(x: number, y: number, z: number, size: number, height: number, color: number) {
      const mesh = new three.Mesh(geometry, colors[color]!);
      mesh.position.set(x, y, z);
      mesh.scale.set(size, height, size);
      group.add(mesh);
    }
    const size = id === "G0" ? 1.2 : 0.24;
    for (const { x, ground, level, z } of [...passage, ...shallow]) {
      mark(x, ground + 0.035, z, size, 0.05, 0);
      // Offset in X to leave the vertical sightline to the bed clear.
      mark(x + size, level, z, size / 2, 0.01, 1);
      if (id !== "G0") for (let i = -3; i <= 3; i++) mark(x + size * 1.5, level + i * 0.01, z, 0.05, 0.01, i % 2 ? 3 : 4);
    }
    for (const { x, ground, z } of banks) mark(x, ground + size, z, size / 2, size * 2, 2);
    scene.add(group);
    Object.assign(window, { removeRiverMarkers() {
      group.removeFromParent();
      geometry.dispose();
      for (const material of colors) material.dispose();
    } });
  }, shot);
  try {
    for (let i = 0; i < 3; i++) {
      await evaluate(page, async (dev, hz) => {
        for (let frame = 0; frame < 15; frame++) if (!(await dev.step(1000 / hz, false)).ran) throw new Error("Skipped probe frame");
      }, RIVER_CAMERA.hz);
      await page.getByTestId("forge-canvas").screenshot({ path: path + "-markers-" + i + ".png" });
    }
  } finally {
    await page.evaluate(() => (window as unknown as { removeRiverMarkers(): void }).removeRiverMarkers());
  }
}

const project = process.env.FORGE_PRE_PROJECT!;
for (const world of RIVER_WORLDS) {
  const survey = surveyRiver(project, world);
  for (const shot of survey.poses) test(`PRE A ${shot.id} seed ${world.seed}`, async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", error => errors.push(error.message));
    page.on("console", message => {
      if ((message.type() === "error" && !isOptionalHlodMiss(message)) || /Device lost|warmup failed|not drawn/.test(message.text())) errors.push(message.text());
    });
    await installGpuMemory(page);
    await openSmokeLevel(page, world.level, shot);
    const device = await evaluate(page, (dev, camera) => {
      const probe = dev as unknown as ProbeDev;
      const { proof, quality, renderer } = probe.host();
      const backend = renderer.backend as unknown as { device?: { adapterInfo?: { isFallbackAdapter?: boolean } } };
      probe.cameraFov(camera.fov);
      dev.setHour(camera.hour);
      return { proof, quality, ratio: renderer.getPixelRatio(), fallback: backend.device?.adapterInfo?.isFallbackAdapter };
    }, RIVER_CAMERA);
    expect(device.proof.backend).toBe("webgpu");
    expect(device.fallback).not.toBe(true);
    const adapter = Object.values(device.proof.adapter ?? {}).join(" ").trim();
    expect(adapter).not.toBe("");
    expect(adapter).not.toMatch(/swiftshader|llvmpipe|lavapipe|software|fallback|\bwarp\b/i);
    expect(device.ratio).toBe(1);
    expect(device.quality.level).toBe(SMOKE_QUALITY);
    const state = await settle(page, shot);
    const status = await evaluate(page, (dev, id) => (dev as unknown as ProbeDev).waterResult(id), survey.actor);
    expect(status).toMatch(/^Hazır\./);
    const date = new Date().toISOString(), stamp = date.replace(/[:.]/g, "-");
    const images = join(RENDER_REFS, "candidates", stamp), runs = join(RENDER_REFS, "runs");
    mkdirSync(images, { recursive: true });
    mkdirSync(runs, { recursive: true });
    const path = join(images, `pre-a-${shot.id}-${world.seed}-${survey.ecosystem ? "on" : "off"}`);
    await evaluate(page, async (dev, camera) => {
      dev.setHour(camera.hour);
      if (!(await dev.step(1000 / camera.hz, false)).ran) throw new Error("Skipped reference frame");
    }, RIVER_CAMERA);
    await page.getByTestId("forge-canvas").screenshot({ path: path + ".png" });
    const environment = await evaluate(page, dev => dev.environmentState(), null);
    const baseline = await riverBaseline(page, device.proof.timestampQuery);
    const { pipelineLabels: _, ...memory } = await gpuMemory(page);
    await probes(page, shot, path);
    const record = { schema: 1, date, commit: git(["rev-parse", "HEAD"]), dirty: !!git(["status", "--porcelain"]),
      project, survey, shot, camera: RIVER_CAMERA, viewport: SMOKE_VIEWPORT, device, environment, status, state, baseline, memory, path, errors };
    writeFileSync(join(runs, stamp + "-pre-a-" + shot.id + (survey.ecosystem ? "-on" : "") + ".json"), JSON.stringify(record, null, 2) + "\n");
    expect(errors).toEqual([]);
    if (shot.id === "Planar") {
      for (const group of Object.values(baseline.summary)) {
        expect(group.blocks.every(block => block.count > 0), "Need both capturing and plain frames").toBe(true);
      }
    }
  });
}

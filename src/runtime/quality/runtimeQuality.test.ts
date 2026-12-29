import { describe, expect, test } from "vitest";
import type { FrameMetrics } from "../../engine/perf/frameMetrics.ts";
import { defaultGraphicsPreferences, resolveQualitySettings, type GraphicsPreferences } from "../../engine/perf/qualityProfiles.ts";
import { createMemoryStorageAdapter } from "../../engine/persistence/saveGameStore.ts";
import { UserSettingsStore } from "../../engine/persistence/userSettingsStore.ts";
import { createRuntimeQuality, STARTUP_CALIBRATION_SECONDS, type FrameSignals, type QualityState } from "./runtimeQuality.ts";
import { createPlayQuality } from "./playQuality.ts";

const metrics = (averageFrameTimeMs: number): FrameMetrics => ({
  frameTimeMs: averageFrameTimeMs,
  averageFrameTimeMs,
  p95FrameTimeMs: averageFrameTimeMs,
  spikeCount: 0,
  sampleWindowSeconds: 5,
  sampleCount: 300,
  estimatedRefreshIntervalMs: 16.7,
});

/** A desktop with a discrete GPU: Forge's hint lands above Medium. */
const STRONG = { hardwareConcurrency: 16, deviceMemoryGb: 8, screenWidth: 2560, screenHeight: 1440, devicePixelRatio: 1, isTouch: false, webglRenderer: "NVIDIA GeForce RTX 3070" };

function harness(graphics: Partial<GraphicsPreferences> = {}, frameMs = 10) {
  const store = new UserSettingsStore({ storage: createMemoryStorageAdapter() });
  store.setGraphics({ ...defaultGraphicsPreferences(), ...graphics });
  const applied: QualityState[] = [];
  const frame: { ms: number; cpuFrameMs?: number | null } = { ms: frameMs };
  const signals = (): FrameSignals => ({ metrics: metrics(frame.ms), drawCalls: 10, triangles: 1000, textures: 2, cpuFrameMs: frame.cpuFrameMs });
  const quality = createRuntimeQuality({ store, apply: (state) => applied.push(state), signals });
  const run = (seconds: number): void => {
    for (let t = 0; t < seconds; t += 0.1) quality.tick(0.1);
  };
  return { store, applied, frame, quality, run };
}

describe("runtime quality driver", () => {
  test("Play follows the editor, independent of calibration and the player's adaptive permissions", () => {
    const { store, applied } = harness({ selectedQualityLevel: "medium", startupCalibrated: true });
    const saved = store.read();
    const play = createPlayQuality({ store, apply: (s) => applied.push(s) }, null);
    play.start();
    expect(applied[0]).toEqual({ level: "ultra", settings: resolveQualitySettings("ultra"), adaptive: false, reductionDepth: 0 });
    play.select("high");
    expect(store.read()).toEqual(saved);
    store.setAudioBusVolume("master", 0.3);
    play.storageChanged();
    expect(play.level).toBe("high");
    store.setGraphics({ ...saved.graphics, manuallySelected: true, selectedQualityLevel: "cinematic" });
    play.storageChanged();
    expect(play.editor).toBe("cinematic");
    store.setGraphics(saved.graphics);
    play.storageChanged();
    expect(applied.map(s => s.level)).toEqual(["ultra", "high", "cinematic", "ultra"]);
    expect(applied.every(s => !s.adaptive && !s.reductionDepth)).toBe(true);
  });

  test("the viewport preset travels with Play even without shared storage", () => {
    const applied: QualityState[] = [];
    const options = { store: null, apply: (s: QualityState) => applied.push(s) };
    createPlayQuality(options, "medium").start();
    createPlayQuality(options, "custom").start();
    expect(applied.map(s => s.level)).toEqual(["medium", "ultra"]);
  });

  test("a fresh player starts on the hardware hint, then one measurement is remembered", () => {
    const { store, applied, quality, run } = harness();
    quality.start(STRONG);
    expect(applied).toHaveLength(1);
    const hinted = applied[0]!.level;
    expect(hinted).not.toBe("medium");
    expect(store.read().graphics.selectedQualityLevel).toBe(hinted);
    expect(store.read().graphics.startupCalibrated).toBe(false);
    run(STARTUP_CALIBRATION_SECONDS + 0.5);
    expect(store.read().graphics.startupCalibrated).toBe(true);
    expect(store.read().graphics.manuallySelected).toBe(false);
  });

  test("a manual pick is kept: no hint, no calibration", () => {
    const { store, applied, quality, run } = harness({ selectedQualityLevel: "medium", manuallySelected: true, allowAdaptiveFineTuning: false });
    quality.start(STRONG);
    run(STARTUP_CALIBRATION_SECONDS + 1);
    expect(applied.map((state) => state.level)).toEqual(["medium"]);
    expect(applied[0]!.settings).toEqual(resolveQualitySettings("medium"));
    expect(store.read().graphics.startupCalibrated).toBe(false);
  });

  test("sustained load lowers below the base without touching the stored profile", () => {
    const { store, applied, quality, run } = harness({ selectedQualityLevel: "high", manuallySelected: true }, 40);
    quality.start(STRONG);
    run(1);
    expect(applied.length).toBeGreaterThan(1);
    const reduced = applied.at(-1)!;
    expect(reduced.reductionDepth).toBe(1);
    expect(reduced.level).toBe("high");
    expect(reduced.settings).not.toEqual(resolveQualitySettings("high"));
    expect(store.read().graphics.selectedQualityLevel).toBe("high");
  });

  test.each([27, 8, null, undefined])("sustained 30 ms frames with %s ms CPU time target the right settings", (cpuFrameMs) => {
    const { applied, frame, quality, run } = harness({ selectedQualityLevel: "ultra", manuallySelected: true, targetFrameRate: 60 }, 30);
    frame.cpuFrameMs = cpuFrameMs;
    quality.start(STRONG);
    run(900);
    const base = applied[0]!.settings;
    const last = applied.at(-1)!.settings;
    expect(last.particleDensity).toBeLessThan(base.particleDensity);
    if (cpuFrameMs === 27) expect(last.renderScale).toBe(base.renderScale);
    else expect(last.renderScale).toBeLessThan(base.renderScale);
  });

  test("adaptive off holds the profile under load", () => {
    const { applied, quality, run } = harness({ selectedQualityLevel: "high", manuallySelected: true, adaptiveOptimizationEnabled: false }, 40);
    quality.start(STRONG);
    run(30);
    expect(applied.map((state) => state.reductionDepth)).toEqual([0]);
  });

  test("a manual pick from another tab applies live", () => {
    const { store, applied, quality } = harness({ selectedQualityLevel: "high", manuallySelected: true });
    quality.start(STRONG);
    store.setGraphics({ ...store.read().graphics, selectedQualityLevel: "medium", manuallySelected: true });
    quality.storageChanged();
    expect(applied.at(-1)!.level).toBe("medium");
    expect(applied.at(-1)!.settings).toEqual(resolveQualitySettings("medium"));
    quality.storageChanged();
    expect(applied).toHaveLength(2);
  });
});

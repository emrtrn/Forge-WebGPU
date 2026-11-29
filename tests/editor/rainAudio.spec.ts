import { expect, test, type Page } from "@playwright/test";
import { EXPECTED_MISSES, WEBGL_QUERY, WEBGPU, watchErrors, writeLevel } from "./support.ts";

const LEVEL = "content/levels/rain-audio-smoke";
const CLIP = "ast_34e189daf4b0449fad0f66ac3ebfa04f";
interface PlayedLoop { duration: number; nonSilent: boolean; state: string; ended: boolean }
type Weather = "clear" | "rain";

function loops(page: Page) {
  return page.evaluate(() => (window as unknown as { rainAudioLoops: PlayedLoop[] }).rainAudioLoops);
}

function setWeather(page: Page, preset: Weather, intensity = 1) {
  return page.evaluate(({ preset, intensity }) => {
    const dev = (window as unknown as { __forgeDev: { setWeather(preset: Weather, intensity: number): void } }).__forgeDev;
    dev.setWeather(preset, intensity);
  }, { preset, intensity });
}

test("the Starter rain asset decodes, plays once per rain event, and ends when the sky clears", async ({ page }) => {
  writeLevel(LEVEL, "lvl_f41bf7b64f604fbd8371c50b7e0af463", [{
    id: "act_b71a0336717d4698a3f58401b59115f0", name: "World Environment", spatiallyLoaded: false,
    components: { environment: { type: "forge.worldEnvironment@3", precipitation: { rain: { sound: CLIP, soundVolume: 0.5 } } } },
  }]);

  await page.addInitScript(() => {
    const rainAudioLoops: PlayedLoop[] = [];
    Object.assign(window, { rainAudioLoops });
    const start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (...args: Parameters<typeof start>) {
      start.apply(this, args);
      const buffer = this.buffer;
      if (!this.loop || !buffer) return;
      const entry = {
        duration: buffer.duration, nonSilent: buffer.getChannelData(0).some((sample) => Math.abs(sample) > 0.01),
        state: this.context.state, ended: false,
      };
      this.addEventListener("ended", () => { entry.ended = true; }, { once: true });
      rainAudioLoops.push(entry);
    };
  });

  const errors = watchErrors(page, EXPECTED_MISSES);
  const requests: string[] = [];
  page.on("response", (response) => {
    if (response.url().includes("AM_Fine_Rain_Loop.wav") && response.ok()) requests.push(response.url());
  });
  await page.goto(`/?level=${encodeURIComponent(LEVEL)}${WEBGL_QUERY}`);
  const canvas = page.getByTestId("forge-canvas");
  await expect(canvas).toHaveAttribute("data-forge-ready", "1", { timeout: 60_000 });
  if (WEBGPU) await expect(canvas).toHaveAttribute("data-forge-backend", "webgpu");
  await expect.poll(() => loops(page)).toEqual([]);

  await canvas.click();
  await setWeather(page, "rain", 0.5);
  await expect.poll(() => loops(page)).toEqual([{ duration: 7.5, nonSilent: true, state: "running", ended: false }]);
  await setWeather(page, "rain", 1);
  await setWeather(page, "clear");
  await expect.poll(async () => (await loops(page)).map(({ ended }) => ended)).toEqual([true]);

  await setWeather(page, "rain");
  await expect.poll(async () => (await loops(page)).map(({ ended }) => ended)).toEqual([true, false]);
  expect(requests).toHaveLength(1);
  expect(errors).toEqual([]);
});

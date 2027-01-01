// The World Environment feature in the editor: Forge's Outliner icon and type
// group, its Add Actor entry (one per level: clicked, not dragged), and the
// Preview strip at the top of its Details (Forge WebGL worldEnvironmentDetails.ts
// `previewStrip` @ forge-webgl-final; user decision 2026-11-14; its place and
// the one-open-at-a-time form groups, user decision 2026-11-26): the hour
// (scrubbed, or played at 0,25 / 1 / 4 hours a second), the season, the
// weather and its intensity, shown in the viewport through the editor
// world's World Environment and never saved. Make Default writes them into
// the level (one undo step); Reset goes back to the level's. Cover sliders
// preview the amount directly; only Make Default changes authored targets.
// A weather or season button with a transition time (plan phase W2) runs the
// timed change (`transitionWeather` / `transitionSeason`); the time itself is
// never saved or undone.
// Plan phase W5: the surface amounts are shown, and Simulate runs the
// World Environment ahead by a span of simulation time ("20 min of rain")
// over a few seconds, so wetting, drying and melting can be watched; like the
// rest of the preview it is never saved and never undone.
// Auto Weather and Auto Season run the level's automatic weather and seasons
// in the viewport, at 1 / 10 / 60 times the speed, with the time left until
// the next change; the viewport keeps the authored ones until pressed.
import { componentTypeTag } from "../../core/index.ts";
import { defineFeatureEditor, type DetailsExtensionContext } from "../../editor-sdk/index.ts";
import { seasonAfter } from "../../engine/environment/autoSeason.ts";
import { SNOW_DEPTH_LIMIT } from "../../engine/environment/worldEnvironmentController.ts";
import { WorldEnvironmentKey } from "../../engine/environment/worldEnvironmentRuntime.ts";
import { SEASONS, WEATHER_PRESETS, WorldEnvironment, type WorldEnvironmentData } from "./schema.ts";

const PREVIEW_SPEEDS = [0.25, 1, 4] as const;
/** Simulate's spans, simulation minutes. */
const SIMULATE_MINUTES = [1, 5, 20, 60] as const;
/** Auto Weather's and Auto Season's preview speeds, simulation seconds a wall-clock second. */
const AUTO_WEATHER_SPEEDS = [1, 10, 60] as const;
/** Wall-clock seconds a Simulate run takes, whatever its span. */
const SIMULATE_SECONDS = 4;
const titleCase = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);
/** `07:30` (Forge's formatHour). */
export function formatHour(hour: number): string {
  const minutes = Math.round((((hour % 24) + 24) % 24) * 60) % (24 * 60);
  return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
}

function previewStrip(ctx: DetailsExtensionContext): { element: HTMLElement; dispose(): void } {
  const doc = ctx.document;
  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className = "", text?: string): HTMLElementTagNameMap[K] => {
    const node = doc.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  };
  /** The editor world's live World Environment (null: the level has none, or it is hidden). */
  const controller = () => ctx.service(WorldEnvironmentKey)?.controller ?? null;
  const box = el("div", "detail-extension wes-preview");
  box.dataset.testid = "wes-preview";
  const title = el("div", "detail-actions-title", "Preview ");
  title.append(el("span", "detail-hint", "kaydedilmez"));
  box.append(title);

  const row = (label: string, control: HTMLElement): HTMLElement => {
    const line = el("div", "detail-row");
    line.append(el("span", "", label), control);
    box.append(line);
    return line;
  };
  const hourLabel = el("span", "", "");
  hourLabel.dataset.testid = "wes-preview-hour-label";
  const hourRow = el("div", "detail-row");
  const hourName = el("span", "", "Time ");
  hourName.append(hourLabel);
  const hour = el("input", "param-slider");
  hour.type = "range";
  hour.min = "0";
  hour.max = "23.99";
  hour.step = "0.01";
  hour.dataset.testid = "wes-preview-hour";
  hourRow.append(hourName, hour);
  box.append(hourRow);

  const playBox = el("span", "wes-preview-buttons");
  const play = el("button", "detail-action-button", "Play");
  play.type = "button";
  play.dataset.testid = "wes-preview-play";
  const speed = el("select");
  speed.dataset.testid = "wes-preview-speed";
  for (const value of PREVIEW_SPEEDS) {
    const option = el("option", "", `${value} h/s`);
    option.value = String(value);
    speed.append(option);
  }
  speed.value = "1";
  playBox.append(play, speed);
  row("Play", playBox);

  const choices = (label: string, values: readonly string[], testId: string, pick: (value: string) => void): HTMLButtonElement[] => {
    const line = el("span", "wes-preview-buttons");
    const buttons = values.map((value) => {
      const button = el("button", "detail-action-button", titleCase(value));
      button.type = "button";
      button.dataset.value = value;
      button.dataset.testid = `${testId}-${value}`;
      button.addEventListener("click", () => pick(value));
      return button;
    });
    line.append(...buttons);
    row(label, line);
    return buttons;
  };
  const seasons = choices("Season", SEASONS, "wes-preview-season", (value) => {
    const season = value as WorldEnvironmentData["season"];
    const seconds = Number(transition.value);
    if (seconds > 0) void controller()?.transitionSeason({ season, seconds });
    else controller()?.setSeason(season);
  });
  const weathers = choices("Weather", WEATHER_PRESETS, "wes-preview-weather", (preset) => {
    const live = controller()?.current();
    const seconds = Number(transition.value);
    const target = preset as WorldEnvironmentData["weather"]["preset"];
    if (seconds > 0) void controller()?.transitionWeather({ preset: target, intensity: live?.weather.intensity ?? 1, seconds });
    else controller()?.setWeather(target, live?.weather.intensity);
  });
  // The preview's transition time of both, beside the weather buttons (not a level value).
  const transition = el("input");
  transition.type = "number";
  transition.min = "0";
  transition.max = "600";
  transition.step = "1";
  transition.value = "0";
  transition.dataset.testid = "wes-preview-transition";
  transition.setAttribute("aria-label", "Transition");
  transition.title = "Hava ve mevsim düğmelerinin geçiş süresi (simülasyon saniyesi); 0 anında değiştirir. Kaydedilmez.";
  transition.addEventListener("change", () => {
    const value = Number(transition.value);
    transition.value = String(Number.isFinite(value) ? Math.min(600, Math.max(0, value)) : 0);
  });
  const transitionBox = el("span", "wes-preview-buttons");
  const progress = el("span", "detail-hint", "");
  progress.dataset.testid = "wes-preview-transition-progress";
  transitionBox.append(transition, el("span", "detail-hint", "s"), progress);
  row("Transition", transitionBox);
  const automatic = (label: string, testId: string, hint: string, toggle: () => void) => {
    const line = el("span", "wes-preview-buttons");
    const button = el("button", "detail-action-button", "Run");
    button.type = "button";
    button.dataset.testid = testId;
    button.title = hint;
    button.addEventListener("click", toggle);
    const status = el("span", "detail-hint", "");
    status.dataset.testid = `${testId}-status`;
    line.append(button, status);
    row(label, line);
    return { button, status };
  };
  const auto = automatic("Auto Weather", "wes-preview-auto", "Otomatik havayı viewport'ta oynatır (level'ın süreleri ve mevsim olasılıklarıyla). Bir hava seçmek durdurur. Kaydedilmez.",
    () => controller()?.setAutoWeather(!controller()?.autoWeather));
  const autoSeason = automatic("Auto Season", "wes-preview-auto-season", "Otomatik mevsimleri viewport'ta oynatır (level'ın mevsim uzunluğu ve geçişiyle). Bir mevsim seçmek durdurur. Kaydedilmez.",
    () => controller()?.setAutoSeason(!controller()?.autoSeason));
  const autoSpeed = el("select");
  autoSpeed.dataset.testid = "wes-preview-auto-speed";
  autoSpeed.setAttribute("aria-label", "Auto speed");
  autoSpeed.title = "Auto Weather ve Auto Season önizlemesinin hızı; hava, mevsim ve yüzey birlikte hızlanır. Kaydedilmez.";
  for (const value of AUTO_WEATHER_SPEEDS) {
    const option = el("option", "", `${value}x`);
    option.value = String(value);
    autoSpeed.append(option);
  }
  autoSpeed.value = "10";
  row("Auto Speed", autoSpeed);
  const showNext = (status: HTMLElement, next: string, remaining: number): void => {
    const left = Math.ceil(remaining);
    const text = next === "" ? "" : `${titleCase(next)} in ${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`;
    if (status.textContent !== text) status.textContent = text;
  };
  const updateAutoStatus = (): void => {
    const live = controller();
    const weather = live?.autoWeather ? live.getAutoWeather() : null;
    showNext(auto.status, weather ? (weather.next === "none" ? "next change" : weather.next) : "", weather?.remaining ?? 0);
    const season = live?.autoSeason ? live.current()?.season : undefined;
    showNext(autoSeason.status, season ? seasonAfter(season) : "", live?.getAutoSeason().remaining ?? 0);
  };
  const intensity = el("input", "param-slider");
  intensity.type = "range";
  intensity.min = "0";
  intensity.max = "1";
  intensity.step = "0.05";
  intensity.dataset.testid = "wes-preview-intensity";
  row("Intensity", intensity);
  const authored = (): WorldEnvironmentData => ctx.value() as unknown as WorldEnvironmentData;
  box.append(el("div", "detail-actions-title", "Surface"));
  type Amount = "snowCoverage" | "snowDepth" | "wetness" | "puddleFill" | "snowAge";
  const coverSlider = (label: string, field: Amount, hint: string) => {
    const max = field === "snowDepth" ? SNOW_DEPTH_LIMIT : 1;
    const unit = field === "snowDepth" ? "cm" : "%";
    const control = el("span", "param-control");
    const slider = el("input", "param-slider");
    slider.type = "range"; slider.min = "0"; slider.max = String(max); slider.step = ".01";
    slider.dataset.testid = `wes-preview-${field}`;
    slider.setAttribute("aria-label", label);
    const input = el("input");
    input.type = "number"; input.min = "0"; input.max = String(max * 100); input.step = "0.1";
    input.dataset.testid = `${slider.dataset.testid}-value`;
    input.setAttribute("aria-label", `${label} (${unit})`);
    const apply = (value: number) => {
      const live = controller();
      if (field === "snowDepth" && value > 0 && !live?.current()?.surface.snowCoverage) {
        live?.setSurface({ snowCoverage: 1, snowDepth: value });
      } else if (field === "snowCoverage" && value === 0) {
        live?.setSurface({ snowCoverage: 0, snowDepth: 0 });
      } else live?.setSurface({ [field]: value });
    };
    slider.addEventListener("input", () => apply(slider.valueAsNumber));
    input.addEventListener("change", () => {
      if (Number.isFinite(input.valueAsNumber)) apply(input.valueAsNumber / 100);
      input.value = display(controller()?.current()?.surface[field] ?? 0);
    });
    input.addEventListener("keydown", (event) => {
      if (event.key === "Enter") input.blur();
    });
    const display = (value: number) => String(Math.round(value * 1000) / 10);
    control.append(slider, input);
    row(`${label} (${unit})`, control).title = hint;
    return { field, slider, input, display };
  };
  const amounts = [
    coverSlider("Snow Coverage", "snowCoverage", "Karın kapladığı alan. Sıfırlamak kar kalınlığını ve yaşını da temizler."),
    coverSlider("Snow Depth", "snowDepth", "Kar kalınlığı (0–200 cm). Örtü yoksa kalınlık vermek örtüyü %100 yapar."),
    coverSlider("Wetness", "wetness", "Yüzeyin genel ıslaklığı."),
    coverSlider("Puddle Fill", "puddleFill", "Islak bölgelerin ve su birikintilerinin doluluğu. Yayılımı Wet Spread ve eğim de etkiler."),
    coverSlider("Snow Age", "snowAge", "Kar örtüsü gerekir. %0 taze, %100 eski kar."),
  ];
  const lock = el("input");
  lock.type = "checkbox";
  lock.dataset.testid = "wes-preview-lockSurface";
  lock.setAttribute("aria-label", "Lock Surface preview");
  lock.addEventListener("change", () => controller()?.setSurfaceLocked(lock.checked));
  row("Lock Surface", lock).title = "Yüzeyi sabit tutar. Hava, mevsim ve saat ilerlemeye devam eder.";
  const resetSurface = () => {
    const level = authored().surface;
    const live = controller();
    live?.setSurfaceLocked(level.lockSurface);
    live?.setSurface({ ...level, freshSnow: 0, snowThaw: 0 });
  };
  const presets = choices("Presets", ["dry", "wet", "snow", "reset"], "wes-preview-preset", (preset) => {
    if (preset === "reset") return resetSurface();
    controller()?.setSurface({
      wetness: preset === "wet" ? 1 : 0, puddleFill: preset === "wet" ? .5 : 0,
      snowCoverage: preset === "snow" ? 1 : 0, snowDepth: preset === "snow" ? .3 : 0,
      snowAge: 0, freshSnow: 0, snowThaw: 0,
    });
  });
  presets[3]!.title = "Yalnız yüzeyi ve kilidini level değerlerine döndür.";

  // The live surface (plan phase W5) and Simulate.
  const surfaceReadout = el("span", "detail-hint", "");
  surfaceReadout.dataset.testid = "wes-preview-surface";
  row("Live", surfaceReadout);
  const simulateBox = el("span", "wes-preview-buttons");
  const span = el("select");
  span.dataset.testid = "wes-preview-simulate-span";
  for (const minutes of SIMULATE_MINUTES) {
    const option = el("option", "", `${minutes} min`);
    option.value = String(minutes * 60);
    span.append(option);
  }
  span.value = String(20 * 60);
  const simulate = el("button", "detail-action-button", "Run");
  simulate.type = "button";
  simulate.dataset.testid = "wes-preview-simulate";
  simulate.title = `Seçili süreyi (simülasyon zamanı) ${SIMULATE_SECONDS} saniyede oynatır: hava, geçiş ve yüzey ilerler. Kaydedilmez.`;
  const linkHint = el("span", "detail-hint", "");
  linkHint.dataset.testid = "wes-preview-surface-link";
  simulateBox.append(span, simulate, linkHint);
  row("Simulate", simulateBox);
  /** Simulation seconds still to run, and how many a wall-clock second runs. */
  let simulating: { left: number; rate: number } | null = null;
  simulate.addEventListener("click", () => {
    const seconds = Number(span.value);
    simulating = simulating ? null : { left: seconds, rate: seconds / SIMULATE_SECONDS };
    update();
  });

  const actions = el("div", "wes-preview-buttons");
  const makeDefault = el("button", "detail-action-button", "Make Default");
  makeDefault.type = "button";
  makeDefault.dataset.testid = "wes-preview-default";
  makeDefault.title = "Önizlemeyi level'ın değeri yap (geri alınabilir)";
  const reset = el("button", "detail-action-button", "Reset");
  reset.type = "button";
  reset.dataset.testid = "wes-preview-reset";
  reset.title = "Level'ın değerlerine dön";
  actions.append(makeDefault, reset);
  box.append(actions);
  const missing = el("div", "detail-hint", "Bu World Environment gizli ya da çizilmiyor; önizleme yok.");
  box.append(missing);

  let playing = false;
  const update = (): void => {
    const live = controller()?.current() ?? null;
    missing.hidden = live !== null;
    for (const control of [hour, play, speed, intensity, transition, lock, ...presets, auto.button, autoSeason.button, autoSpeed, span, simulate, makeDefault, reset, ...seasons, ...weathers]) control.disabled = live === null;
    for (const { field, input, slider, display } of amounts) {
      slider.disabled = input.disabled = !live || (field === "snowAge" && !live.surface.snowCoverage);
      if (!live) continue;
      slider.value = String(live.surface[field]);
      if (doc.activeElement !== input) input.value = display(live.surface[field]);
    }
    if (!live) return;
    if (doc.activeElement !== hour) hour.value = String(live.hour);
    hourLabel.textContent = formatHour(live.hour);
    play.textContent = playing ? "Pause" : "Play";
    for (const button of seasons) button.classList.toggle("on", button.dataset.value === live.season);
    for (const button of weathers) button.classList.toggle("on", button.dataset.value === live.weather.preset);
    if (doc.activeElement !== intensity) intensity.value = String(live.weather.intensity);
    const changing = live.weatherProgress !== undefined && live.weatherProgress < 1;
    const seasonChanging = live.seasonProgress !== undefined && live.seasonProgress < 1;
    progress.textContent = [changing ? `${Math.round(live.weatherProgress! * 100)}%` : "", seasonChanging ? `season ${Math.round(live.seasonProgress! * 100)}%` : ""].filter(Boolean).join(" · ");
    lock.checked = controller()?.surfaceLocked === true;
    const s = live.surface;
    surfaceReadout.textContent = `wet ${s.wetness.toFixed(2)} · water ${s.puddleFill.toFixed(2)} · snow ${s.snowCoverage.toFixed(2)} · ${(s.snowDepth * 100).toFixed(1)} cm · age ${s.snowAge.toFixed(2)}`
      + (s.freshSnow > 0 ? ` · fresh ${s.freshSnow.toFixed(2)}` : "")
      + (s.snowThaw > 0 ? ` · thaw ${s.snowThaw.toFixed(2)}` : "")
      + (s.meltWater > 0 ? ` · melt ${s.meltWater.toFixed(2)}` : "");
    simulate.textContent = simulating ? "Stop" : "Run";
    const weatherRuns = controller()?.autoWeather === true;
    const seasonsRun = controller()?.autoSeason === true;
    auto.button.textContent = weatherRuns ? "Stop" : "Run";
    autoSeason.button.textContent = seasonsRun ? "Stop" : "Run";
    updateAutoStatus();
    const level = authored();
    linkHint.textContent = lock.checked ? "Yüzey kilitli." : level.surface.weatherDrivesSurface ? "" : "Weather Drives Surface kapalı: yüzey hedefe gider.";
    const modified = Math.abs(live.hour - level.hour) > 1e-6 || live.season !== level.season || changing || seasonChanging || weatherRuns || seasonsRun || live.weather.preset !== level.weather.preset || Math.abs(live.weather.intensity - level.weather.intensity) > 1e-6
      || amounts.some(({ field }) => Math.abs(s[field] - level.surface[field]) > 1e-6)
      || lock.checked !== level.surface.lockSurface;
    makeDefault.disabled = !modified;
    reset.disabled = !modified && !s.freshSnow && !s.snowThaw && !s.meltWater && !simulating;
  };

  hour.addEventListener("input", () => {
    playing = false;
    controller()?.setHour(Number(hour.value));
  });
  play.addEventListener("click", () => {
    playing = !playing;
    update();
  });
  intensity.addEventListener("input", () => {
    const live = controller()?.current();
    if (live) controller()?.setWeather(live.weather.preset, Number(intensity.value));
  });
  makeDefault.addEventListener("click", () => {
    controller()?.setAutoWeather(false);
    controller()?.setAutoSeason(false);
    const live = controller()?.current();
    if (!live) return;
    playing = false;
    simulating = null;
    // A running change is live state: its target becomes the level's season or weather, shown at once.
    if (live.seasonProgress !== undefined) controller()?.setSeason(live.season);
    if (live.weatherProgress !== undefined) controller()?.setWeather(live.weather.preset, live.weather.intensity);
    ctx.edit("Make preview default", { hour: Number(live.hour.toFixed(2)), season: live.season, weather: { preset: live.weather.preset, intensity: live.weather.intensity },
      surface: { ...authored().surface, snowCoverage: live.surface.snowCoverage, wetness: live.surface.wetness,
        snowDepth: live.surface.snowDepth, puddleFill: live.surface.puddleFill, snowAge: live.surface.snowAge, lockSurface: lock.checked } });
  });
  reset.addEventListener("click", () => {
    const level = authored();
    const live = controller();
    playing = false;
    simulating = null;
    live?.setHour(level.hour);
    live?.setSeason(level.season);
    live?.setWeather(level.weather.preset, level.weather.intensity);
    resetSurface();
  });

  const stopChanged = controller()?.onChanged(() => update()) ?? (() => {});
  ctx.onFrame((dt) => {
    const live = controller();
    const state = live?.current();
    if (playing && live && state) live.setHour((state.hour + Number(speed.value) * dt) % 24);
    if (simulating && live && state) {
      // The world's own tick runs one second of this; Simulate adds the rest.
      const seconds = Math.min(simulating.left, simulating.rate * dt);
      simulating.left -= seconds;
      live.advance(Math.max(0, seconds - dt));
      if (simulating.left <= 0) {
        simulating = null;
        update();
      }
    } else if (simulating) {
      simulating = null;
    } else if (live?.autoWeather || live?.autoSeason) {
      // The world's own tick runs the first of these.
      live.advance((Number(autoSpeed.value) - 1) * dt);
    }
    updateAutoStatus();
  });
  update();
  return { element: box, dispose: stopChanged };
}

export default defineFeatureEditor({
  feature: "forge.worldEnvironment",
  components: { "forge.worldEnvironment": { icon: "worldEnvironment", outliner: "environment", groups: "accordion", extension: "top" } },
  // A new World Environment lets the weather drive the surface (plan phase W, HK2); the schema's default (off) keeps older levels as they are.
  addActor: [{ key: "forge.worldEnvironment", label: "World Environment", category: "Visual Effects", icon: "worldEnvironment", components: { environment: { type: componentTypeTag(WorldEnvironment), surface: { weatherDrivesSurface: true } } } }],
  details: { "forge.worldEnvironment": previewStrip },
});

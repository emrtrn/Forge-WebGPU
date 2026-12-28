import type { AudioBus } from "../../engine/audio/audioTypes.ts";
import type { TimeControl } from "../../engine/time/timeControl.ts";
import { QUALITY_LEVELS, resolveQualitySettings, type ProfileQualityLevel } from "../../engine/perf/qualityProfiles.ts";
import { AudioSubsystem } from "../audio/audioSubsystem.ts";
import type { PlayQuality } from "../quality/playQuality.ts";
import { pauseStyle } from "./pauseStyle.ts";

interface PauseOptions {
  viewport: HTMLElement;
  level: string;
  ready(): boolean;
  quality: PlayQuality;
  time: TimeControl | null | undefined;
  audio: AudioBus | null | undefined;
  resetInput(): void;
  resumed(): void;
}

const presets: ProfileQualityLevel[] = [...QUALITY_LEVELS].reverse();
presets.push("cinematic");
const names = { low: "Low", medium: "Medium", high: "High", ultra: "Ultra", cinematic: "Cinematic" };
const buses = [["master", "Genel ses"], ["sfx", "Efektler"], ["ambience", "Ortam"], ["music", "Müzik"]] as const;
const icons = {
  play: "M6 4 20 12 6 20Z",
  video: "M2 4h20v13H2z M8 21h8m-4-4v4",
  audio: "M3 9h4l5-5v16l-5-5H3z M16 8q4 4 0 8m3-11q7 7 0 14",
  back: "M20 12H4m7-7-7 7 7 7",
  next: "M9 6l6 6-6 6",
};
const icon = (name: keyof typeof icons) =>
  `<svg aria-hidden="true" viewBox="0 0 24 24"><path d="${icons[name]}"/></svg>`;

/** An editor Play game has its own top-layer dialog. No input reaches the game behind it. */
export function attachPauseMenu(options: PauseOptions) {
  const { quality, viewport, time } = options;
  const audio = options.audio instanceof AudioSubsystem ? options.audio : null;
  const doc = viewport.ownerDocument;
  const win = doc.defaultView!;
  const dialog = doc.createElement("dialog");
  dialog.className = "forge-pause";
  dialog.lang = "tr";
  dialog.setAttribute("aria-labelledby", "pause-title");
  dialog.dataset.testid = "pause-menu";
  dialog.innerHTML = `
    <style>${pauseStyle}</style>
    <div class="pause-wrap">
      <header><i></i><span></span><b></b></header>
      <section>
        <h1 id="pause-title">Duraklatıldı</h1>
        <nav>
          <button data-act="resume" autofocus>${icon("play")}Devam et</button>
          <button data-act="graphics">${icon("video")}Görüntü <small></small>${icon("next")}</button>
          <button data-act="audio">${icon("audio")}Ses ${icon("next")}</button>
        </nav>
        <div class="pause-settings" hidden>
          <div class="pause-video">
            <div class="pause-label">Grafik kalitesi</div>
            <div class="pause-cycle"><button data-act="prev" aria-label="Önceki kalite">${icon("next")}</button>
            <strong aria-live="polite"></strong><button data-act="next" aria-label="Sonraki kalite">${icon("next")}</button></div>
            <div class="pause-meter"></div>
            <p></p>
            <button data-act="reset">Editör ayarına dön <small></small></button>
          </div>
          <div class="pause-mix"></div>
          <button data-act="back">${icon("back")}Geri</button>
        </div>
      </section>
      <footer><kbd>Esc</kbd><span>Devam et</span></footer>
    </div>`;
  doc.body.append(dialog);
  const get = <T extends HTMLElement = HTMLElement>(selector: string) => dialog.querySelector<T>(selector)!;
  const action = (id: string) => get<HTMLButtonElement>(`[data-act="${id}"]`);
  get("header span").textContent = options.level;
  action("audio").hidden = !audio;
  if (audio) for (const [id, name] of buses) {
    const label = doc.createElement("label");
    label.innerHTML = `${name}<output></output><input type="range" aria-label="${name}" min="0" max="100">`;
    const input = label.querySelector("input")!;
    const output = label.querySelector("output")!;
    input.value = String(Math.round(audio.getBusVolume(id) * 100));
    output.value = input.value + "%";
    input.oninput = () => {
      output.value = input.value + "%";
      audio.setBusVolume(id, input.valueAsNumber / 100);
    };
    get(".pause-mix").append(label);
  }
  const refresh = () => {
    const preset = quality.level;
    const settings = resolveQualitySettings(preset);
    const name = names[preset];
    get("nav small").textContent = get("strong").textContent = name;
    get('[data-act="reset"] small').textContent = names[quality.editor];
    action("reset").disabled = preset === quality.editor;
    get(".pause-meter").style.setProperty("--steps", String(presets.indexOf(preset) + 1));
    get("p").textContent = `Çözünürlük ölçeği %${Math.round(settings.renderScale * 100)}  ·  ${settings.shadowsEnabled ? "Gölgeler açık" : "Gölgeler kapalı"}`;
  };
  let page: "main" | "graphics" | "audio" = "main";
  const show = (next: typeof page) => {
    const previous = page;
    page = next;
    const main = page === "main";
    get("h1").textContent = main ? "Duraklatıldı" : page === "graphics" ? "Görüntü" : "Ses";
    get("nav").hidden = !main;
    get(".pause-settings").hidden = main;
    get(".pause-video").hidden = page !== "graphics";
    get(".pause-mix").hidden = page !== "audio";
    get("footer span").textContent = main ? "Devam et" : "Geri";
    refresh();
    const target = main ? action(previous === "main" ? "resume" : previous) : page === "graphics" ? action("next") : get("input");
    target.focus({ preventScroll: true });
  };
  const open = () => {
    if (dialog.open || !options.ready()) return;
    time?.pause("play-menu");
    audio?.suspendContext();
    options.resetInput();
    dialog.showModal();
    if (doc.pointerLockElement === viewport) doc.exitPointerLock();
    show("main");
  };
  const resume = () => {
    if (!dialog.open) return;
    dialog.close();
    options.resetInput();
    time?.resume("play-menu");
    audio?.resumeContext();
    options.resumed();
  };
  const back = () => page === "main" ? resume() : show("main");
  const cycle = (delta: number) => {
    quality.select(presets[(presets.indexOf(quality.level) + delta + presets.length) % presets.length]!);
    refresh();
  };
  action("resume").onclick = resume;
  action("graphics").onclick = () => show("graphics");
  action("audio").onclick = () => show("audio");
  action("back").onclick = back;
  action("prev").onclick = () => cycle(-1);
  action("next").onclick = () => cycle(1);
  action("reset").onclick = () => { quality.select(quality.editor); refresh(); action("next").focus(); };
  dialog.addEventListener("cancel", (event) => { event.preventDefault(); back(); });
  win.addEventListener("storage", () => { if (dialog.open) refresh(); });
  win.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && options.ready()) {
      event.preventDefault();
      event.stopImmediatePropagation();
      if (!event.repeat) dialog.open ? back() : open();
      return;
    }
    if (!dialog.open) return;
    event.stopImmediatePropagation();
    if (page === "graphics" && (event.key === "ArrowLeft" || event.key === "ArrowRight")) {
      event.preventDefault();
      cycle(event.key === "ArrowLeft" ? -1 : 1);
    } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const list = [...dialog.querySelectorAll<HTMLElement>("button:enabled,input")].filter(el => el.getClientRects().length);
      const index = list.indexOf(doc.activeElement as HTMLElement);
      list[(index + (event.key === "ArrowDown" ? 1 : -1) + list.length) % list.length]?.focus();
    }
  }, true);
  return { open, get active() { return dialog.open; } };
}

import { AnimationMixer, LoopOnce, type AnimationAction, type AnimationClip, type Object3D } from "three/webgpu";
import type { ModelAnimationEvent } from "../../core/assets/modelAnimationEvents.ts";
import { createModelAnimationMarkers } from "./modelAnimationMarkers.ts";

export function createModelAnimationPreview(container: HTMLElement, options: {
  readOnly: boolean;
  edit: (events: readonly ModelAnimationEvent[]) => void;
}) {
  const doc = container.ownerDocument;
  const bar = doc.createElement("div");
  bar.className = "model-animation-bar";
  bar.dataset.previewUi = "";
  bar.hidden = true;
  const clips = doc.createElement("select");
  clips.setAttribute("aria-label", "Animation Clip");
  const play = doc.createElement("button");
  play.type = "button";
  play.className = "detail-inline-button";
  const timeline = doc.createElement("input");
  timeline.type = "range";
  timeline.min = "0";
  timeline.step = "any";
  timeline.setAttribute("aria-label", "Animation Time");
  const time = doc.createElement("output");
  const main = doc.createElement("div"), timelineControl = doc.createElement("div");
  main.className = "model-animation-main";
  timelineControl.className = "model-animation-timeline";
  const markers = createModelAnimationMarkers({ document: doc, ...options, position: () => position, seek });
  timelineControl.append(markers.track, timeline);
  main.append(clips, play, timelineControl, time, markers.add);
  bar.append(main, markers.inspector);
  container.append(bar);

  let mixer: AnimationMixer | null = null, action: AnimationAction | null = null;
  let sources: readonly AnimationClip[] = [];
  let playing = false, position = 0, lastFrame: number | null = null;

  const display = () => {
    const duration = action?.getClip().duration ?? 0;
    play.textContent = playing ? "Pause" : "Play";
    play.disabled = timeline.disabled = duration <= 0;
    timeline.max = String(duration);
    timeline.value = String(position);
    time.value = `${position.toFixed(2)} / ${duration.toFixed(2)} s`;
  };
  const pose = () => {
    if (action) action.time = position;
    mixer?.update(0);
    display();
  };
  function seek(seconds: number): void {
    playing = false;
    position = Math.min(action?.getClip().duration ?? 0, Math.max(0, seconds));
    pose();
  }
  const select = (index: number) => {
    action?.stop();
    const clip = sources[index];
    action = clip && mixer ? mixer.clipAction(clip).reset().setLoop(LoopOnce, 1).play() : null;
    if (action) action.paused = true;
    markers.setClip(clip?.name ?? "", clip?.duration ?? 0);
  };
  const detach = () => {
    mixer?.stopAllAction();
    if (mixer) mixer.uncacheRoot(mixer.getRoot());
    mixer = action = null;
  };
  clips.addEventListener("change", () => {
    select(Number(clips.value));
    position = 0;
    lastFrame = null;
    pose();
  });
  play.addEventListener("click", () => {
    playing = !playing;
    lastFrame = null;
    display();
  });
  timeline.addEventListener("input", () => seek(timeline.valueAsNumber));
  return {
    setEvents: markers.setEvents,
    attach(root: Object3D, next: readonly AnimationClip[]) {
      if (sources !== next) {
        sources = next;
        clips.replaceChildren(...next.map((clip, index) => {
          const option = doc.createElement("option");
          option.value = String(index);
          option.textContent = clip.name || `Clip ${index + 1}`;
          return option;
        }));
        position = 0;
        playing = false;
      }
      bar.hidden = next.length === 0;
      if (bar.hidden) return;
      mixer = new AnimationMixer(root);
      select(Number(clips.value));
      pose();
    },
    frame(now: number) {
      const before = lastFrame;
      lastFrame = now;
      const duration = action?.getClip().duration ?? 0;
      if (!playing || before === null || duration <= 0) return;
      position = (position + (now - before) / 1000) % duration;
      pose();
    },
    detach,
    dispose() { detach(); bar.remove(); },
  };
}

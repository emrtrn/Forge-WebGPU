import type { ModelAnimationEvent } from "../../core/assets/modelAnimationEvents.ts";

export function createModelAnimationMarkers(options: {
  document: Document;
  readOnly: boolean;
  position: () => number;
  seek: (time: number) => void;
  edit: (events: readonly ModelAnimationEvent[]) => void;
}) {
  const { document: doc, readOnly, position, seek, edit } = options;
  const button = (label: string) => {
    const element = doc.createElement("button");
    element.type = "button";
    element.className = "detail-inline-button";
    element.textContent = label;
    return element;
  };
  const track = doc.createElement("div");
  track.className = "model-animation-marker-track";
  track.setAttribute("role", "group");
  track.setAttribute("aria-label", "Animation Event Markers");
  const add = button("Add Event");
  const inspector = doc.createElement("div");
  inspector.className = "model-animation-marker-inspector";
  const name = doc.createElement("input");
  name.type = "text";
  name.required = true;
  const time = doc.createElement("input");
  time.type = "number";
  time.min = "0";
  time.step = "any";
  const field = (label: string, input: HTMLInputElement) => {
    const element = doc.createElement("label");
    input.disabled = readOnly;
    element.append(label, input);
    return element;
  };
  const remove = button("Remove Event");
  remove.disabled = readOnly;
  inspector.append(field("Event Name", name), field("Time (s)", time), remove);

  let events: readonly ModelAnimationEvent[] = [], clip = "", duration = 0, selected: number | null = null;
  const draw = () => {
    track.hidden = add.hidden = !clip || !(duration > 0);
    add.disabled = readOnly;
    const chosen = selected === null ? undefined : events[selected];
    inspector.hidden = track.hidden || !chosen || chosen.clip !== clip;
    if (inspector.hidden) selected = null;
    else if (chosen) {
      name.value = chosen.name;
      time.max = String(duration);
      time.value = String(chosen.time);
    }
    track.replaceChildren(...events.flatMap((event, index) => {
      if (event.clip !== clip || track.hidden) return [];
      const marker = button("");
      marker.className = "model-animation-marker";
      marker.style.left = `${Math.min(1, Math.max(0, event.time / duration)) * 100}%`;
      const label = `${event.name} at ${event.time.toFixed(3)} s`;
      marker.title = label;
      marker.setAttribute("aria-label", label);
      marker.setAttribute("aria-pressed", String(selected === index));
      marker.addEventListener("click", () => {
        selected = index;
        seek(event.time);
        draw();
        track.querySelectorAll("button")[events.slice(0, index).filter((entry) => entry.clip === clip).length]?.focus();
      });
      return [marker];
    }));
  };
  const update = (fields: Partial<ModelAnimationEvent>) => {
    if (!readOnly && selected !== null) edit(events.map((event, index) => index === selected ? { ...event, ...fields } : event));
  };
  add.addEventListener("click", () => {
    if (readOnly || !clip || !(duration > 0)) return;
    seek(position());
    selected = events.length;
    const seconds = Math.min(duration, Math.round(position() * 1000) / 1000);
    edit([...events, { clip, name: "Event", time: seconds }]);
    name.focus();
    name.select();
  });
  name.addEventListener("change", () => {
    const label = name.value.trim();
    if (label) update({ name: label }); else draw();
  });
  time.addEventListener("change", () => {
    const seconds = time.valueAsNumber;
    if (!Number.isFinite(seconds)) { draw(); return; }
    const next = Math.min(duration, Math.max(0, seconds));
    seek(next);
    update({ time: next });
  });
  remove.addEventListener("click", () => {
    if (readOnly || selected === null) return;
    const next = events.filter((_, index) => index !== selected);
    selected = null;
    edit(next);
    add.focus();
  });
  return {
    track, add, inspector,
    setClip(next: string, seconds: number) {
      if (clip === next && duration === seconds) return;
      clip = next; duration = seconds; selected = null; draw();
    },
    setEvents(next: readonly ModelAnimationEvent[]) {
      if (events === next) return;
      events = next; draw();
    },
  };
}

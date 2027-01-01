// The World Builder window's bird's-eye preview (Forge WebGL
// randomWorldPanel.ts @ forge-webgl-final): the builder's own generator in a
// worker (src/runtime/worldbuilder/randomWorldPreviewWorker.ts), drawn on a
// canvas with the settlements, roads, landmarks, rivers and lakes over it. Only
// the latest request's picture is shown.

import type { RandomWorldOptions, SettlementType } from "../../engine/worldbuilder/randomWorld.ts";
import type { RandomWorldPreview } from "../../engine/worldbuilder/randomWorldPreview.ts";
import type { PreviewStage, RandomWorldPreviewRequest, RandomWorldPreviewResponse } from "../../runtime/worldbuilder/randomWorldPreviewWorker.ts";

/** Preview canvas side, CSS pixels. */
export const PREVIEW_SIZE = 320;

export const SETTLEMENT_LABELS: Readonly<Record<SettlementType, string>> = { hamlet: "Hamlet", village: "Village", town: "Town", city: "City" };

export function drawWorldPreview(canvas: HTMLCanvasElement, preview: RandomWorldPreview, geologyDebug = false, bare = false): void {
  const doc = canvas.ownerDocument;
  const scale = Math.max(1, Math.round(doc.defaultView?.devicePixelRatio || 1));
  const size = PREVIEW_SIZE * scale;
  if (canvas.width !== size) {
    canvas.width = size;
    canvas.height = size;
  }
  const context = canvas.getContext("2d");
  if (!context) return;
  const source = doc.createElement("canvas");
  source.width = preview.resolution;
  source.height = preview.resolution;
  source.getContext("2d")!.putImageData(new ImageData(new Uint8ClampedArray(bare ? preview.barePixels : preview.pixels), preview.resolution, preview.resolution), 0, 0);
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = "high";
  context.drawImage(source, 0, 0, size, size);
  const at = ([u, v]: readonly [number, number]): [number, number] => [u * size, v * size];
  const trace = (points: readonly (readonly [number, number])[]): void => {
    context.beginPath();
    points.forEach((point, index) => (index ? context.lineTo(...at(point)) : context.moveTo(...at(point))));
  };
  if (geologyDebug && preview.geology) {
    const worldScale = size / preview.extent;
    context.strokeStyle = "#ffd58f";
    context.lineWidth = scale;
    const [ox, oz] = preview.geology.offset ?? [0, 0];
    const uv = ([x, z]: readonly [number, number]): [number, number] =>
      [0.5 + (x + ox) / preview.extent, 0.5 + (z + oz) / preview.extent];
    for (const { center, radii: [rx, rz], angle } of preview.geology.candidates) {
      context.beginPath();
      context.ellipse(...at(uv(center)), rx * worldScale, rz * worldScale, angle, 0, Math.PI * 2);
      context.stroke();
    }
    context.lineJoin = "round";
    for (const form of preview.geology.landforms ?? []) {
      if (form.kind === "bench") {
        const [x, z] = at(uv(form.center));
        const [contour, slope] = form.radii, tick = Math.min(12, slope) * worldScale;
        context.strokeStyle = "#f6a4bc";
        context.beginPath();
        context.ellipse(x, z, slope * worldScale, contour * worldScale, form.downhill, 0, 2 * Math.PI);
        context.moveTo(x, z);
        context.lineTo(x + Math.cos(form.downhill) * tick, z + Math.sin(form.downhill) * tick);
      } else {
        context.strokeStyle = "#9edee8";
        trace(form.points.map(({ at }) => uv(at)));
      }
      context.stroke();
    }
  }
  context.lineCap = "round";
  context.lineJoin = "round";
  // Lakes: the raster fills them; a shore line keeps small ones readable.
  context.strokeStyle = "rgba(160, 205, 240, 0.9)";
  context.lineWidth = 1.2 * scale;
  for (const lake of preview.lakes) {
    trace(lake.polygon);
    context.closePath();
    context.stroke();
  }
  context.strokeStyle = "rgb(70, 130, 190)";
  for (const river of preview.rivers) {
    context.lineWidth = Math.max(2 * scale, river.width * size);
    trace(river.points);
    context.stroke();
  }
  for (const road of preview.roads) {
    if (road.roadClass === "path") {
      context.strokeStyle = "rgb(246, 232, 196)";
      context.lineWidth = 1.2 * scale;
      context.lineCap = "butt";
      context.setLineDash([3 * scale, 2 * scale]);
      trace(road.points);
      context.stroke();
      context.setLineDash([]);
      context.lineCap = "round";
      continue;
    }
    const track = road.roadClass === "track";
    context.strokeStyle = "rgba(40, 32, 24, 0.55)";
    context.lineWidth = (track ? 3 : 4) * scale;
    trace(road.points);
    context.stroke();
    context.strokeStyle = track ? "rgb(222, 200, 160)" : "rgb(246, 232, 196)";
    context.lineWidth = (track ? 1.5 : 2) * scale;
    context.stroke();
  }
  for (const landmark of preview.landmarks) {
    const [x, y] = at(landmark.at);
    context.fillStyle = "rgb(246, 232, 196)";
    context.strokeStyle = "rgba(40, 32, 24, 0.8)";
    context.lineWidth = scale;
    context.beginPath();
    context.arc(x, y, 2.5 * scale, 0, Math.PI * 2);
    context.fill();
    context.stroke();
  }
  context.font = `${10 * scale}px system-ui, sans-serif`;
  context.textAlign = "center";
  context.textBaseline = "middle";
  for (const settlement of preview.settlements) {
    const [x, y] = at(settlement.at);
    context.fillStyle = "rgba(255, 255, 255, 0.22)";
    context.strokeStyle = "rgba(255, 255, 255, 0.95)";
    context.lineWidth = 1.5 * scale;
    context.beginPath();
    context.arc(x, y, Math.max(5 * scale, settlement.radius * size), 0, Math.PI * 2);
    context.fill();
    context.stroke();
    context.fillStyle = "#ffffff";
    context.strokeStyle = "rgba(0, 0, 0, 0.7)";
    context.lineWidth = 3 * scale;
    const label = SETTLEMENT_LABELS[settlement.type as SettlementType] ?? settlement.type;
    context.strokeText(label, x, y);
    context.fillText(label, x, y);
  }
  // North mark.
  context.fillStyle = "rgba(0, 0, 0, 0.45)";
  context.fillRect(6 * scale, 6 * scale, 18 * scale, 18 * scale);
  context.fillStyle = "#ffffff";
  context.font = `bold ${11 * scale}px system-ui, sans-serif`;
  context.fillText("N", 15 * scale, 15.5 * scale);
}

export interface WorldPreviewer {
  /** Asks for a picture; an older one still on its way is dropped. */
  request(options: RandomWorldOptions, cover: unknown, geologyProfile?: unknown): void;
  /** Drops the picture on its way. */
  cancel(): void;
  dispose(): void;
}

export function createWorldPreviewer(
  show: (preview: RandomWorldPreview, stage: PreviewStage) => void,
  failed: (message: string) => void,
): WorldPreviewer {
  let worker: Worker | null = null;
  let latest = 0;
  let busy = false;
  const dispose = (): void => {
    worker?.terminate();
    worker = null;
    busy = false;
  };
  // A worker running synchronous terrain analysis cannot read a cancel message.
  // Keep an idle worker warm, but stop a superseded computation immediately.
  const cancel = (): void => {
    if (busy) dispose();
  };
  const start = (): Worker => {
    const made = new Worker(new URL("../../runtime/worldbuilder/randomWorldPreviewWorker.ts", import.meta.url), { type: "module" });
    made.addEventListener("message", (event: MessageEvent<RandomWorldPreviewResponse>) => {
      if (worker !== made || event.data.id !== latest) return;
      if ("error" in event.data) {
        busy = false;
        failed(event.data.error);
      } else {
        busy = event.data.stage === "draft";
        show(event.data.preview, event.data.stage);
      }
    });
    made.addEventListener("error", (event) => {
      if (worker !== made) return;
      dispose();
      failed(event.message || "The preview worker failed.");
    });
    return made;
  };
  return {
    request(options, cover, geologyProfile) {
      cancel();
      latest += 1;
      worker ??= start();
      const request: RandomWorldPreviewRequest = { id: latest, options, cover, geologyProfile };
      worker.postMessage(request);
      busy = true;
    },
    cancel,
    dispose,
  };
}

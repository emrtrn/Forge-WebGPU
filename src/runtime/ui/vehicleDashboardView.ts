// The analog instrument cluster of a driven vehicle (a work truck's dash, not a
// race car's): a speedometer, a tachometer, a gear window, three lamps and a trip odometer,
// drawn as one SVG. What the dials show is `engine/physics/vehicle/vehicleDashboard.ts`.

import {
  DIAL_START_DEG, dialAngle, formatTrip, type DashboardReadout, type DashboardSpeedUnit, type DialModel,
} from "../../engine/physics/vehicle/vehicleDashboard.ts";

export interface VehicleDashboardOptions {
  readonly unit: DashboardSpeedUnit;
  readonly speed: DialModel;
  /** Null draws no tachometer (a vehicle without a drivetrain). */
  readonly rpm: DialModel | null;
  /** Width scale of the cluster; 1 is 640 px. */
  readonly scale: number;
}

export interface VehicleDashboardView {
  readonly element: HTMLElement;
  /** Moves the needles toward `readout` over `dt` seconds and lights the lamps. */
  update(readout: DashboardReadout, dt: number): void;
  dispose(): void;
}

const WIDTH = 640;
const HEIGHT = 262;
const SPEEDO = { cx: 497, cy: 134, radius: 118 } as const;
const TACHO = { cx: 136, cy: 148, radius: 92 } as const;
const LAMPS = [
  { key: "headlights", x: 262, label: "LIGHTS", on: "#5db4ff" },
  { key: "handbrake", x: 302, label: "BRAKE", on: "#ff4a3a" },
  { key: "slip", x: 342, label: "SLIP", on: "#ffb02e" },
] as const;

const CREAM = "#eee6cf", DIM = "#a99f86", AMBER = "#ffae3b", NEEDLE = "#ff7a1a", LAMP_OFF = "#1d2226";

const polar = (cx: number, cy: number, radius: number, angle: number): [number, number] => {
  const radians = angle * Math.PI / 180;
  return [cx + radius * Math.sin(radians), cy - radius * Math.cos(radians)];
};
const round = (value: number): string => (Math.round(value * 100) / 100).toString();
const point = (p: readonly [number, number]): string => `${round(p[0])} ${round(p[1])}`;

function dialMarkup(name: string, at: { cx: number; cy: number; radius: number }, model: DialModel, caption: string[]): string {
  const { cx, cy, radius } = at;
  const face = radius - 8;
  const tickOuter = face - 8;
  const parts: string[] = [
    `<circle cx="${cx}" cy="${cy}" r="${radius}" fill="url(#fd-bezel)" stroke="#05070a" stroke-width="2"/>`,
    `<circle cx="${cx}" cy="${cy}" r="${face}" fill="#0b0d0f" stroke="#000" stroke-width="2"/>`,
  ];
  if (model.redZone) {
    const r = tickOuter - 3;
    const { from, to } = model.redZone;
    parts.push(`<path d="M ${point(polar(cx, cy, r, from))} A ${r} ${r} 0 ${to - from > 180 ? 1 : 0} 1 ${point(polar(cx, cy, r, to))}" fill="none" stroke="#c2301d" stroke-width="5"/>`);
  }
  for (const tick of model.ticks) {
    const length = tick.major ? 13 : 6.5;
    parts.push(`<line x1="${round(polar(cx, cy, tickOuter, tick.angle)[0])}" y1="${round(polar(cx, cy, tickOuter, tick.angle)[1])}" x2="${round(polar(cx, cy, tickOuter - length, tick.angle)[0])}" y2="${round(polar(cx, cy, tickOuter - length, tick.angle)[1])}" stroke="${CREAM}" stroke-width="${tick.major ? 2.4 : 1.2}"/>`);
    if (tick.label !== null) {
      const [x, y] = polar(cx, cy, tickOuter - 27, tick.angle);
      parts.push(`<text x="${round(x)}" y="${round(y)}" fill="${CREAM}" font-size="${round(radius * 0.118)}" font-weight="600" text-anchor="middle" dominant-baseline="central">${tick.label}</text>`);
    }
  }
  caption.forEach((line, index) => parts.push(
    `<text x="${cx}" y="${round(cy + radius * (index === 0 ? 0.62 : 0.78))}" fill="${DIM}" font-size="${index === 0 ? 12 : 10.5}" letter-spacing="1" text-anchor="middle">${line}</text>`));
  const tip = face - 10;
  parts.push(
    `<g data-dash="${name}-needle" transform="translate(${cx} ${cy}) rotate(${DIAL_START_DEG})">`,
    `<polygon points="-3.4,20 3.4,20 1.2,${-tip} -1.2,${-tip}" fill="${NEEDLE}" stroke="#3a1600" stroke-width="0.7"/>`,
    `</g>`,
    `<circle cx="${cx}" cy="${cy}" r="9" fill="#17191b" stroke="#8c887c" stroke-width="2"/>`,
    `<circle cx="${cx}" cy="${cy}" r="${face}" fill="url(#fd-glass)" pointer-events="none"/>`,
  );
  return parts.join("");
}

/** The cluster's SVG markup; `createVehicleDashboard` mounts it. */
export function vehicleDashboardMarkup(options: VehicleDashboardOptions): string {
  const unit = options.unit === "mph" ? "mph" : "km/h";
  const lamps = LAMPS.map((lamp) =>
    `<circle data-dash="lamp-${lamp.key}" cx="${lamp.x}" cy="176" r="9" fill="${LAMP_OFF}" stroke="#394147" stroke-width="1.5"/>`
    + `<text x="${lamp.x}" y="200" fill="${DIM}" font-size="9" letter-spacing="0.8" text-anchor="middle">${lamp.label}</text>`).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${WIDTH} ${HEIGHT}" width="100%" style="display:block;overflow:visible" font-family="'Arial Narrow', 'Segoe UI', system-ui, sans-serif">`
    + `<defs>`
    + `<radialGradient id="fd-bezel" cx="40%" cy="30%" r="80%"><stop offset="0" stop-color="#6d6b64"/><stop offset="0.55" stop-color="#34363a"/><stop offset="1" stop-color="#17191c"/></radialGradient>`
    + `<radialGradient id="fd-glass" cx="35%" cy="25%" r="85%"><stop offset="0" stop-color="#fff" stop-opacity="0.09"/><stop offset="0.5" stop-color="#fff" stop-opacity="0"/></radialGradient>`
    + `<linearGradient id="fd-housing" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2a2d30"/><stop offset="1" stop-color="#101214"/></linearGradient>`
    + `</defs>`
    + `<rect x="6" y="46" width="${WIDTH - 12}" height="${HEIGHT - 52}" rx="30" fill="url(#fd-housing)" fill-opacity="0.92" stroke="#050607" stroke-width="3"/>`
    + `<rect x="12" y="52" width="${WIDTH - 24}" height="${HEIGHT - 64}" rx="25" fill="none" stroke="#ffffff" stroke-opacity="0.07" stroke-width="1.5"/>`
    + (options.rpm ? dialMarkup("rpm", TACHO, options.rpm, ["x1000", "r/min"]) : "")
    + dialMarkup("speed", SPEEDO, options.speed, [])
    + `<text data-dash="speed-value" x="${SPEEDO.cx}" y="${SPEEDO.cy + 58}" fill="${AMBER}" font-size="27" font-weight="700" text-anchor="middle" style="filter:drop-shadow(0 0 3px #ff9f2a88)">0</text>`
    + `<text x="${SPEEDO.cx}" y="${SPEEDO.cy + 76}" fill="${DIM}" font-size="12" letter-spacing="1" text-anchor="middle">${unit}</text>`
    + `<rect x="270" y="78" width="64" height="70" rx="7" fill="#07090a" stroke="#3a4044" stroke-width="2"/>`
    + `<text x="302" y="94" fill="${DIM}" font-size="9" letter-spacing="1.2" text-anchor="middle">GEAR</text>`
    + `<text data-dash="gear" x="302" y="134" fill="${AMBER}" font-size="42" font-weight="700" text-anchor="middle" style="filter:drop-shadow(0 0 4px #ff9f2a99)">${options.rpm ? "1" : "–"}</text>`
    + lamps
    + `<rect x="256" y="212" width="92" height="30" rx="6" fill="#07090a" stroke="#3a4044" stroke-width="2"/>`
    + `<text x="302" y="223" fill="${DIM}" font-size="8" letter-spacing="1.2" text-anchor="middle">TRIP</text>`
    + `<text data-dash="trip" x="302" y="237" fill="${AMBER}" font-size="14" font-weight="700" text-anchor="middle" style="filter:drop-shadow(0 0 3px #ff9f2a88)">${formatTrip(0, options.unit)} ${unit === "mph" ? "mi" : "km"}</text>`
    + `</svg>`;
}

/** Mounts the cluster at the bottom centre of `parent` (the HUD overlay). */
export function createVehicleDashboard(parent: HTMLElement, options: VehicleDashboardOptions): VehicleDashboardView {
  const element = parent.ownerDocument.createElement("div");
  element.dataset.testid = "vehicle-dashboard";
  Object.assign(element.style, {
    position: "absolute", left: "50%", bottom: "10px", transform: "translateX(-50%)",
    width: `min(${Math.round(WIDTH * Math.max(0.2, options.scale))}px, 94vw)`, pointerEvents: "none",
  });
  element.innerHTML = vehicleDashboardMarkup(options);
  const find = (name: string): SVGElement | null => element.querySelector<SVGElement>(`[data-dash="${name}"]`);
  const speedNeedle = find("speed-needle"), rpmNeedle = find("rpm-needle");
  const speedValue = find("speed-value"), gear = find("gear"), trip = find("trip");
  const lamps = new Map(LAMPS.map((lamp) => [lamp.key, { node: find(`lamp-${lamp.key}`), on: lamp.on }]));
  let speedAngle = DIAL_START_DEG, rpmAngle = DIAL_START_DEG;
  let shownSpeed = "", shownGear = "", shownTrip = "";
  const tripUnit = options.unit === "mph" ? "mi" : "km";
  const place = (needle: SVGElement | null, at: { cx: number; cy: number }, angle: number) =>
    needle?.setAttribute("transform", `translate(${at.cx} ${at.cy}) rotate(${round(angle)})`);
  parent.append(element);
  return {
    element,
    update(readout, dt) {
      // The needle follows its target with a little lag, as a gauge does; a
      // frame of 0 or a stalled tab still moves it by one 60 Hz step.
      const step = Number.isFinite(dt) && dt > 0 ? Math.min(dt, 0.25) : 1 / 60;
      speedAngle += (dialAngle(readout.speed, options.speed.max) - speedAngle) * (1 - Math.exp(-step * 9));
      place(speedNeedle, SPEEDO, speedAngle);
      if (options.rpm && readout.rpm !== null) {
        rpmAngle += (dialAngle(readout.rpm, options.rpm.max) - rpmAngle) * (1 - Math.exp(-step * 14));
        place(rpmNeedle, TACHO, rpmAngle);
      }
      const speed = String(Math.round(readout.speed));
      if (speedValue && speed !== shownSpeed) { speedValue.textContent = speed; shownSpeed = speed; }
      const odometer = `${formatTrip(readout.tripMeters, options.unit)} ${tripUnit}`;
      if (trip && odometer !== shownTrip) { trip.textContent = odometer; shownTrip = odometer; }
      const label = readout.gear ?? "–";
      if (gear && label !== shownGear) {
        gear.textContent = label;
        gear.setAttribute("fill", label === "R" ? "#ff6b4a" : label === "N" ? "#8a7a55" : AMBER);
        shownGear = label;
      }
      for (const [key, lamp] of lamps) lamp.node?.setAttribute("fill", readout[key] ? lamp.on : LAMP_OFF);
    },
    dispose() { element.remove(); },
  };
}

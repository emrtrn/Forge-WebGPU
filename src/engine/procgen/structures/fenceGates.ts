// The gates in a fence (buildings plan PB4). Their leaves stand open into the lot: there is nothing to open them with
// yet, and a closed leaf would shut the entrance. The courtyard gate carries its own roof on timber posts.
import { add } from "../building/buildingKit.ts";
import { cross, type Vec3 } from "../vector.ts";
import { UP, type FenceDraw, type Span } from "./fenceLine.ts";
import { spike } from "./railingFence.ts";
import { pantileRoof } from "./wallFence.ts";

/** A gate wider than this has two leaves. */
const TWO_LEAVES = 1.6;
const FRAME = 0.045, SHEET = 0.42, SPIKE = 0.11, GATE_CLEARANCE = 0.06, HINGE_ROOM = 0.03;

function hingedLeaf({ from, along, out }: Span, s: number, foot: number, angle: number, sign: number) {
  const hinge: Vec3 = [from[0] + along[0] * s, foot, from[2] + along[2] * s];
  // Both leaves turn toward the lot even though their closed axes point opposite ways.
  const [c, i] = [Math.cos(angle) * sign, -Math.sin(angle)];
  const x: Vec3 = [along[0] * c + out[0] * i, 0, along[2] * c + out[2] * i], z = cross(x, UP);
  const p = (u: number, y: number, d = 0): Vec3 => [hinge[0] + x[0] * u + z[0] * d, foot + y, hinge[2] + x[2] * u + z[2] * d];
  return { x, z, p };
}

/** The gate's leaves, level whatever the ground does under them. */
function ironGate({ kits: { trim: kit }, style, height }: FenceDraw, span: Span): void {
  const { from, length, slope } = span;
  const { surface: metal } = style.gate, { gap } = style.infill, inset = style.pillar.width / 2 + HINGE_ROOM, clear = length - 2 * inset;
  const foot = Math.max(from[1], from[1] + slope * length) + GATE_CLEARANCE, high = height - GATE_CLEARANCE;
  const two = length - style.pillar.width > TWO_LEAVES, width = two ? clear / 2 - 0.008 : clear, angle = style.gate.open * Math.PI / 180;
  for (const sign of two ? [1, -1] : [1]) {
    const s = sign > 0 ? inset : length - inset;
    const { x, z, p } = hingedLeaf(span, s, foot, angle, sign);
    const level = (u0: number, u1: number, y: number, tall: number, thick: number): void => kit.box(metal, p((u0 + u1) / 2, y), [x, UP, z], [u1 - u0, tall, thick]);
    for (const u of [FRAME / 2, width - FRAME / 2]) kit.box(metal, p(u, high / 2), [UP, z, x], [high, FRAME, FRAME]);
    for (const y of [FRAME / 2, SHEET, high - FRAME / 2]) level(FRAME, width - FRAME, y, FRAME, FRAME * 0.8);
    level(FRAME, width - FRAME, (SHEET + FRAME / 2) / 2, SHEET - FRAME, 0.008);
    const count = Math.max(2, Math.round((width - FRAME) / gap));
    for (let k = 1; k < count; k += 1) spike(kit, metal, p(FRAME / 2 + (width - FRAME) * k / count, SHEET), [x, z], high - SHEET + SPIKE);
    for (const y of [0.2, high - 0.2]) kit.box(metal, p(-HINGE_ROOM / 2, y), [x, UP, z], [HINGE_ROOM + 0.02, 0.05, 0.03]);
    // The lock and a handle on both faces, on the leaf that opens first.
    if (sign < 0) continue;
    kit.box("dark", p(width - FRAME * 1.6, 0.98 - GATE_CLEARANCE), [UP, z, x], [0.16, FRAME * 1.15, 0.08]);
    for (const d of [-1, 1]) kit.box("metal", p(width - FRAME * 2.2, 1.02 - GATE_CLEARANCE, d * 0.05), [x, UP, z], [0.11, 0.018, 0.018]);
  }
}

function timberLeaves({ kits: { trim }, style }: FenceDraw, span: Span, post: number, height: number, courtyard: boolean): void {
  const { from, length, slope } = span, { surface, open } = style.gate;
  const foot = from[1] + Math.max(0, slope * length) + GATE_CLEARANCE, inset = post / 2 + HINGE_ROOM;
  const clear = length - 2 * inset, two = courtyard || length - post > TWO_LEAVES, width = two ? clear / 2 - 0.008 : clear;
  if (width <= 0.04 || height <= 0.1) return;
  for (const sign of two ? [1, -1] : [1]) {
    const { x, z, p } = hingedLeaf(span, sign > 0 ? inset : length - inset, foot, open * Math.PI / 180, sign);
    const count = Math.ceil(width / (courtyard ? 0.17 : 0.13)), step = width / count, thickness = courtyard ? 0.046 : 0.032;
    const face = sign * thickness / 2, frame = -sign * (thickness / 2 + 0.021);
    const low = height * 0.19, high = height * 0.81, latch = Math.min(height * 0.62, 1.02);
    const box = (band: string, u: number, y: number, d: number, size: Vec3): void => trim.box(band, p(u, y, d), [x, UP, z], size);
    for (let i = 0; i < count; i += 1) {
      trim.box(surface, p(step * (i + 0.5), height / 2), [UP, z, x], [height, thickness, step - Math.min(0.003, step * 0.1)]);
    }
    for (const y of [low, high]) {
      box(surface, width / 2, y, frame, [width, Math.min(0.09, height * 0.16), 0.048]);
      const strap = Math.min(courtyard ? 0.38 : 0.13, width * 0.65);
      box("dark", (strap - HINGE_ROOM) / 2, y, face, [strap + HINGE_ROOM, 0.042, 0.02]);
    }
    trim.beam(surface, p(0.035, low, frame), p(width - 0.035, high, frame), 0.048, 0.075, UP, "a+ a-");
    if (!courtyard) {
      if (sign > 0) box("dark", width - Math.min(width / 3, 0.085), latch, face, [0.12, 0.034, 0.027]);
      continue;
    }
    const handle = width - Math.min(width / 3, 0.16), d = face + sign * 0.021;
    box("dark", handle, latch + 0.049, face, [0.075, 0.075, 0.026]);
    const ring = (i: number): Vec3 => p(handle + 0.047 * Math.cos(i * Math.PI / 5), latch + 0.047 * Math.sin(i * Math.PI / 5), d);
    for (let i = 0; i < 10; i += 1) trim.pipe("dark", ring(i), ring(i + 1), 0.0075, 5, z);
  }
}

function boardGate(draw: FenceDraw, span: Span): void {
  timberLeaves(draw, span, draw.style.pillar.width, draw.height - GATE_CLEARANCE, false);
}

function courtyardGate(draw: FenceDraw, span: Span): void {
  const { kits: { wall, trim }, style, far } = draw, { from, along, out, length, slope } = span;
  const post = 0.24, high = from[1] + Math.max(0, slope * length), lintel = high + 2.2;
  if (length <= post) return;
  const wood = style.gate.surface, base = style.wall.band || style.pillar.band || "sill";
  const p = (s: number, y: number, d = 0): Vec3 => add(add([from[0], y, from[2]], along, s), out, d);
  for (const s of [0, length]) {
    const ground = from[1] + slope * s, foot = ground + (far ? -0.1 : 0.16);
    if (!far) wall.box(base, p(s, ground + 0.02), [along, UP, out], [post, 0.28, 0.31], "b-");
    trim.box(wood, p(s, (foot + lintel) / 2), [UP, out, along], [lintel - foot, post, post], "a+ a-", far ? 0 : 0.006);
  }
  trim.box(wood, p(length / 2, lintel + 0.09), [along, UP, out], [length + 0.32, 0.18, 0.26], "", far ? 0 : 0.006);

  const verge = 0.25, reach = 0.45, eave = lintel + 0.28, rise = 0.2;
  const roof = { ...span, from: p(-verge, from[1]), length: length + 2 * verge };
  pantileRoof(wall, { span: roof, ends: [out, out], posts: [0, 0], u: 0 }, reach, eave, rise, far);
  if (far) return;
  // Short cantilevers carry the eaves; the soffit and gables close the roof above them.
  for (const s of [0, length / 2, length]) trim.box(wood, p(s, eave - 0.055), [out, UP, along], [0.84, 0.12, 0.11]);
  for (const s of [-verge, length + verge]) {
    const end = [p(s, eave, -reach), p(s, eave, reach), p(s, eave + rise)];
    trim.polygon(wood, s < 0 ? end : end.reverse(), (_, i) => [i === 2 ? reach : i * 2 * reach, i === 2 ? rise : 0]);
  }
  const soffit = [p(-verge, eave, -reach), p(length + verge, eave, -reach), p(length + verge, eave, reach), p(-verge, eave, reach)];
  trim.polygon(wood, soffit, (_, i) => [i === 0 || i === 3 ? 0 : roof.length, i < 2 ? 0 : 2 * reach]);
  timberLeaves(draw, span, post, 2.05, true);
}

export function drawGate(draw: FenceDraw, span: Span): void {
  const { kind } = draw.style.gate;
  if (kind === "none" || (draw.far && kind !== "courtyard")) return;
  ({ iron: ironGate, boards: boardGate, courtyard: courtyardGate })[kind](draw, span);
}

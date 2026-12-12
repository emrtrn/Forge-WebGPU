import { createCoastSampler } from "../terrain/coastSampler.ts";
import { MAX_GEOLOGY_FORMATIONS } from "../terrain/terrainGeology.ts";
import type { CoastSegment, TerrainGeologyCoast } from "../terrain/terrainGeologyCoast.ts";
import type { BriefTerrain } from "./briefTerrain.ts";
import { footprintEvery, formationSeat, roll, type FormationModule } from "./geologyFormationGeometry.ts";
import { DEG } from "./geologyLandformMath.ts";
import { createClearance } from "./geologyLandforms.ts";
import type { FormationProfile } from "./geologyProfile.ts";
import type { WorldPoint } from "./normalize.ts";
import { briefWorldBounds, type WorldBrief } from "./worldBrief.ts";

type Role = NonNullable<FormationModule["coastal"]>["role"];

/** Walk the shifted shoreline in strike order. Only the ocean setback is waived. */
export function planCoastFormations(
  result: FormationModule[], brief: WorldBrief, ground: BriefTerrain, coast: TerrainGeologyCoast,
  profile: FormationProfile, offset: WorldPoint,
): void {
  const { ocean, ...land } = ground;
  if (!ocean) return;
  const sea = ocean.surfaceLevel;
  const clear = createClearance(brief, land, briefWorldBounds(brief));
  const sampler = createCoastSampler(coast.shoreSeed, coast, offset);
  const { shore, frame } = sampler;
  const { cliff, platform, segments, blend } = coast;
  const numbers = { cliff: 0, ledge: 0, outcrop: 0, shelf: 0 };
  for (const part of result) numbers[part.kind] = Math.max(numbers[part.kind], Number(part.formation.split("-")[1]));
  const tangent = (s: number) => {
    const a = shore(s - 2), b = shore(s + 2);
    const dx = b[0] - a[0], dz = b[1] - a[1];
    return { yaw: Math.atan2(-dz, dx), stretch: Math.hypot(dx, dz) / 4 };
  };
  const candidate = (role: Role, s: number, d: number): FormationModule | null => {
    const kind = role === "cliff" ? "cliff" : role === "lip" || role === "slab" ? "ledge" : "outcrop";
    const { length, height, depth } = profile[kind];
    const part: FormationModule = {
      id: "", formation: "", kind, model: kind, center: shore(s, d), yaw: tangent(s).yaw, length, height, depth,
      coastal: role === "cliff" ? { role, crest: shore(s, cliff.faceWidth), toe: shore(s) } : { role, sea },
    };
    if (!footprintEvery(part, ([x, z]) => {
      if (clear(x, z) < 0) return false;
      const sample = sampler.at(frame.along(x, z));
      if (sample.kind === "cove" || (sample.cliff && sample.platform)) return false;
      // Keep the whole descent and the middle of the shelf open, including at turns.
      return Math.abs(frame.distance(x, z) - sample.shift - 15) > 4;
    })) return null;
    const seat = formationSeat(part, ground.height);
    return seat?.fits(seat.top) ? part : null;
  };
  const emit = (parts: FormationModule[]) => {
    const kind = parts[0]?.kind;
    if (!kind || (kind === "cliff" && parts.length < 2) || result.length + parts.length > MAX_GEOLOGY_FORMATIONS) return;
    const formation = `${kind}-${++numbers[kind]}`;
    for (const [i, part] of parts.entries()) {
      part.formation = formation;
      part.id = `geo-${formation}-${i + 1}`;
      if (kind === "cliff") part.model = i === 0 ? "cliffLeft" : i === parts.length - 1 ? "cliffRight" : "cliff";
      result.push(part);
    }
  };
  const single = (part: FormationModule | null) => { if (part) emit([part]); };
  for (const [index, segment] of segments.entries()) {
    const { kind, from, to } = segment;
    if (kind === "beach") continue;
    if (kind === "cove") {
      // The horn peaks halfway through the headland displacement on either side.
      for (const [edge, sign] of [[from, -1], [to, 1]] as const) {
        const s = edge + sign * blend * 0.75;
        single(candidate("horn", s, -2) ?? candidate("horn", s, -1) ?? candidate("horn", s, 0));
      }
      continue;
    }
    const margin = (other?: CoastSegment) => !other || other.kind === kind ? 5
      : other.kind === "cove" ? blend + 5 : blend / 2 + 6;
    const start = from + margin(segments[index - 1]), end = to - margin(segments[index + 1]);
    const spacing = kind === "cliff" ? profile.cliff.spacing : profile.ledge.length - 0.35;
    let run: FormationModule[] = [];
    for (let s = start, i = 0; s <= end; s += spacing / tangent(s).stretch, i++) {
      const skip = kind === "cliff" && run.length >= 4 && (run.length >= 8 || roll(brief.seed, index, i, 201) < 0.25);
      const part = skip ? null : kind === "cliff" ? candidate("cliff", s, 1.4) : candidate("lip", s, -1.5);
      if (part) run.push(part);
      else { emit(run); run = []; }
    }
    emit(run);
    if (kind !== "platform") continue;
    for (let s = start + 6, i = 0; s < end; s += 19, i++) {
      single(candidate("slab", s, 4 + 2.5 * roll(brief.seed, index, i, 202)));
    }
    const bluff = platform.width + platform.bluffWidth / 2;
    const row: FormationModule[] = [];
    for (let i = -1; i <= 1; i++) {
      const s = (start + end) / 2 + i * profile.outcrop.length;
      if (s < start || s > end) continue;
      const rise = ground.height(...shore(s, bluff + 1)) - ground.height(...shore(s, bluff - 1));
      if (rise <= 2 * Math.tan(35 * DEG)) continue;
      const part = candidate("bluff", s, bluff);
      if (part) row.push(part);
    }
    emit(row);
  }
}

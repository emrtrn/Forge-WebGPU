import { isJsonObject } from "../../core/index.ts";

export const SEA_SIDES = ["west", "east", "north", "south"] as const;
export type SeaSide = typeof SEA_SIDES[number];
export const COAST_SEGMENT_KINDS = ["cliff", "platform", "cove", "beach"] as const;
export type CoastSegmentKind = typeof COAST_SEGMENT_KINDS[number];
export const MAX_COAST_SEGMENTS = 64;

export interface CoastSegment {
  kind: CoastSegmentKind;
  from: number;
  to: number;
  indent?: number;
  horn?: number;
}

const cliffBounds = {
  face: [1, 9], faceWidth: [2, 18], crest: [0, 6], crestWidth: [6, 32], apron: [3, 16],
} as const;
const platformBounds = {
  width: [20, 42], height: [0.4, 1.5], tilt: [0, 3], lip: [0.5, 4], bluff: [1, 9], bluffWidth: [4, 14],
} as const;
const coveBounds = { indent: [15, 120], horn: [0, 30] } as const;
type ParametersFor<T> = { -readonly [K in keyof T]: number };

export interface TerrainGeologyCoast {
  seaSide: SeaSide;
  /** Original world seed for the shore waves, independent of the geology seed. */
  shoreSeed: number;
  /** Shore origin in generation-frame metres. Segment bounds are relative to this point along the shore. */
  origin: [number, number];
  segments: CoastSegment[];
  blend: number;
  cliff: ParametersFor<typeof cliffBounds>;
  platform: ParametersFor<typeof platformBounds>;
}

export interface GeologyCoastProfile extends Pick<TerrainGeologyCoast, "blend" | "cliff" | "platform"> {
  segments: Record<CoastSegmentKind, [number, number]>;
  weights: Record<CoastSegmentKind, number>;
  cove: ParametersFor<typeof coveBounds>;
}

function fields(value: unknown, path: string, keys: readonly string[]): Record<string, unknown> {
  if (!isJsonObject(value) || Object.keys(value).some((key) => !keys.includes(key))) throw new Error(`invalid ${path} fields`);
  return value;
}

function number(value: unknown, path: string, min: number, max: number): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < min || value > max) throw new Error(`invalid ${path}`);
  return value;
}

function pair(value: unknown, path: string, min: number, max: number): [number, number] {
  if (!Array.isArray(value) || value.length !== 2) throw new Error(`invalid ${path}`);
  return [number(value[0], path, min, max), number(value[1], path, min, max)];
}

function parameters<T extends Record<string, readonly [number, number]>>(value: unknown, path: string, bounds: T): ParametersFor<T> {
  const entry = fields(value, path, Object.keys(bounds));
  return Object.fromEntries(Object.entries(bounds).map(([key, [min, max]]) =>
    [key, number(entry[key], `${path}.${key}`, min, max)])) as ParametersFor<T>;
}

function crossSections(entry: Record<string, unknown>, path: string) {
  return {
    blend: number(entry.blend, `${path}.blend`, 32, 96),
    cliff: parameters(entry.cliff, `${path}.cliff`, cliffBounds),
    platform: parameters(entry.platform, `${path}.platform`, platformBounds),
  };
}

export function normalizeGeologyCoastProfile(value: unknown, path: string): GeologyCoastProfile {
  const entry = fields(value, path, ["segments", "weights", "blend", "cliff", "platform", "cove"]);
  const lengths = fields(entry.segments, `${path}.segments`, COAST_SEGMENT_KINDS);
  const weights = parameters(entry.weights, `${path}.weights`, { cliff: [0, 1], platform: [0, 1], cove: [0, 1], beach: [0, 1] });
  if (Object.values(weights).every((weight) => weight === 0)) throw new Error(`invalid ${path}.weights total`);
  const segments = Object.fromEntries(COAST_SEGMENT_KINDS.map((kind) => {
    const key = `${path}.segments.${kind}`;
    const length = pair(lengths[kind], key, 64, 512);
    if (length[0] > length[1]) throw new Error(`invalid ${key} order`);
    return [kind, length];
  })) as GeologyCoastProfile["segments"];
  return { ...crossSections(entry, path), segments, weights, cove: parameters(entry.cove, `${path}.cove`, coveBounds) };
}

export function normalizeGeologyCoast(value: unknown): TerrainGeologyCoast {
  const path = "geology.coast";
  const entry = fields(value, path, ["seaSide", "shoreSeed", "origin", "segments", "blend", "cliff", "platform"]);
  const shoreSeed = number(entry.shoreSeed, "geology.coast.shoreSeed", 0, 0xffffffff);
  if (!Number.isInteger(shoreSeed)) throw new Error("invalid geology.coast.shoreSeed");
  const seaSide = SEA_SIDES.find((side) => side === entry.seaSide);
  if (!seaSide || !Array.isArray(entry.segments) || entry.segments.length < 1 || entry.segments.length > MAX_COAST_SEGMENTS) {
    throw new Error(`invalid ${path} sea side or segment count`);
  }
  const segments: CoastSegment[] = [];
  for (const raw of entry.segments) {
    const key = `${path}.segments`;
    const segment = fields(raw, key, ["kind", "from", "to", "indent", "horn"]);
    const kind = COAST_SEGMENT_KINDS.find((candidate) => candidate === segment.kind);
    const from = number(segment.from, `${key}.from`, -1e8, 1e8);
    const to = number(segment.to, `${key}.to`, -1e8, 1e8);
    const previous = segments.at(-1);
    if (!kind || to <= from || (previous && from !== previous.to)
      || (kind === "cove" && (!previous || previous.kind === "cove"))) throw new Error(`invalid ${key} run`);
    if (kind === "cove") {
      segments.push({ kind, from, to, ...parameters({ indent: segment.indent, horn: segment.horn }, key, coveBounds) });
    } else {
      if (segment.indent !== undefined || segment.horn !== undefined) throw new Error(`invalid ${key} shore shift`);
      segments.push({ kind, from, to });
    }
  }
  if (segments.at(-1)!.kind === "cove") throw new Error(`invalid ${path} edge cove`);
  return { seaSide, shoreSeed, origin: pair(entry.origin, `${path}.origin`, -1e8, 1e8), segments, ...crossSections(entry, path) };
}

/**
 * Which homes a settlement has, and how many (buildings plan BK12). A region
 * profile's `housing` lists a settlement type's residential roles from the
 * centre outwards with their share of its homes: old houses in the middle,
 * flats round them. A type it does not list has one role for all its homes.
 *
 * Pure and deterministic.
 */
import type { RegionProfile } from "./regionProfile.ts";

/** Role for dwellings when the region profile names no residential role. */
export const DEFAULT_DWELLING_ROLE = "building.residential.dwelling";

export interface DwellingLine {
  role: string;
  count: number;
}

/** `count` residential buildings by role, from the centre outwards. Shares are rounded so that they add up to `count`. */
export function dwellingLines(profile: RegionProfile | null, type: string | undefined, count: number): DwellingLine[] {
  const mix = housingOf(profile, type);
  const total = mix.reduce((sum, { share }) => sum + share, 0);
  const lines = mix.map(({ role, share }) => ({ role, exact: (count * share) / total }))
    .map(({ role, exact }) => ({ role, count: Math.floor(exact), rest: exact - Math.floor(exact) }));
  let left = count - lines.reduce((sum, line) => sum + line.count, 0);
  for (const line of [...lines].sort((a, b) => b.rest - a.rest)) {
    if (left <= 0) break;
    line.count += 1;
    left -= 1;
  }
  return lines.filter((line) => line.count > 0).map(({ role, count: own }) => ({ role, count: own }));
}

/** The fewest residential buildings that house this many households. */
export function dwellingsFor(profile: RegionProfile | null, type: string | undefined, households: number): number {
  const mix = housingOf(profile, type);
  const housed = (role: string): number => profile?.roles[role]?.households ?? 1;
  const total = mix.reduce((sum, { share }) => sum + share, 0);
  const mean = mix.reduce((sum, { role, share }) => sum + share * housed(role), 0) / total;
  let count = Math.ceil(households / mean);
  // Rounded shares may come out a flat short.
  while (dwellingLines(profile, type, count).reduce((sum, line) => sum + line.count * housed(line.role), 0) < households) count += 1;
  return count;
}

function housingOf(profile: RegionProfile | null, type: string | undefined): ReadonlyArray<{ role: string; share: number }> {
  return (type === undefined ? undefined : profile?.housing?.[type]) ?? [{ role: residentialRole(profile, type), share: 1 }];
}

function residentialRole(profile: RegionProfile | null, type?: string): string {
  if (!profile) return DEFAULT_DWELLING_ROLE;
  const homes = Object.keys(profile.roles).filter(key => profile.roles[key]!.landUse === "residential");
  const multi = (key: string) => (profile.roles[key]!.households ?? 1) > 1;
  return homes.find(key => multi(key) === (type === "city")) ?? homes[0] ?? DEFAULT_DWELLING_ROLE;
}

/**
 * Long things on uneven ground (PRE-10): a fallen trunk, a branch or a fan of bank roots is laid on the two
 * points its type names (`contacts`) instead of on the slope at its middle, so neither end hangs in the air.
 * Everything that has to miss it, or be missed by it, uses the same trunk: a segment with a half width.
 */
import type { Vec3 } from "../../core/schema/fields.ts";
import type { FoliageSurface } from "./proceduralFoliage.ts";

/** Where a resting instance lies, world space. */
export interface FoliageRest {
  readonly y: number;
  /** The model's up axis: the pitch alone, no roll. */
  readonly normal: Vec3;
  readonly trunk: FoliageTrunk;
}

/** A trunk seen from above, world X/Z. */
export interface FoliageTrunk {
  readonly ax: number;
  readonly az: number;
  readonly bx: number;
  readonly bz: number;
  readonly radius: number;
}

/** A trunk steeper than this would have slid down (sine of 35°). */
const MAX_PITCH = 0.574;
/** Ground this share of the half width over the trunk's underside between its ends swallows it. */
const MAX_BURIED = 1;
/** Across the trunk the ground is read this far out at most, metres: one end rests on its lower side. */
const ACROSS = 0.3;

/** Model-space reach of a type's contacts from its origin, 0 without them. */
export function foliageContactReach(contacts: readonly number[] | undefined): number {
  return contacts?.length === 7 ? Math.max(Math.hypot(contacts[0]!, contacts[2]!), Math.hypot(contacts[3]!, contacts[5]!)) + contacts[6]! : 0;
}

/** Null where an end has no ground, the pitch is too steep or the ground between the ends covers the trunk. */
export function restOnEnds(
  contacts: readonly number[], surface: Pick<FoliageSurface, "heightAt">, x: number, z: number, yaw: number, scale: number,
): FoliageRest | null {
  const cos = Math.cos(yaw), sin = Math.sin(yaw);
  const turned = (mx: number, mz: number): [number, number] => [(mx * cos + mz * sin) * scale, (mz * cos - mx * sin) * scale];
  const [ox, oz] = turned(contacts[0]!, contacts[2]!), [px, pz] = turned(contacts[3]!, contacts[5]!);
  const length = Math.hypot(px - ox, pz - oz);
  if (!(length > 1e-3)) return null;
  const hx = (px - ox) / length, hz = (pz - oz) / length;
  const along = ox * hx + oz * hz, across = oz * hx - ox * hz;
  const ay = contacts[1]! * scale, rise = contacts[4]! * scale - ay, radius = contacts[6]! * scale;
  const side = Math.min(ACROSS, radius / 2);
  const groundAt = (gx: number, gz: number): number => {
    let low = Infinity;
    for (let i = -1; i <= 1; i += 1) {
      const ground = surface.heightAt(gx - hz * side * i, gz + hx * side * i);
      if (ground === null) return NaN;
      low = Math.min(low, ground);
    }
    return low;
  };
  let s = 0, c = 1, ax = 0, az = 0, bx = 0, bz = 0, ga = 0, gb = 0;
  // Pitching moves the ends a little closer together: settle where they land.
  for (let i = 0; i < 3; i += 1) {
    const a = along * c - ay * s, b = (along + length) * c - (ay + rise) * s;
    ax = x + a * hx - across * hz; az = z + a * hz + across * hx;
    bx = x + b * hx - across * hz; bz = z + b * hz + across * hx;
    ga = groundAt(ax, az); gb = groundAt(bx, bz);
    const lift = (gb - ga) / Math.hypot(length, rise);
    if (!(Math.abs(lift) <= MAX_PITCH)) return null;
    const pitch = Math.asin(lift) - Math.atan2(rise, length);
    s = Math.sin(pitch); c = Math.cos(pitch);
  }
  for (let i = 1; i < 4; i += 1) {
    const t = i / 4, ground = surface.heightAt(ax + (bx - ax) * t, az + (bz - az) * t);
    if (ground === null || ground - (ga + (gb - ga) * t) > MAX_BURIED * radius) return null;
  }
  return { y: ga - along * s - ay * c, normal: [-s * hx, c, -s * hz], trunk: { ax, az, bx, bz, radius } };
}

/** Whether any part of the trunk fails the test of a circle of its half width. */
export function someAlongTrunk(trunk: FoliageTrunk, test: (x: number, z: number, radius: number) => boolean): boolean {
  const { ax, az, bx, bz, radius } = trunk;
  const steps = Math.min(16, Math.max(2, Math.ceil(Math.hypot(bx - ax, bz - az) / Math.max(0.1, radius))));
  for (let i = 0; i <= steps; i += 1) {
    if (test(ax + (bx - ax) * i / steps, az + (bz - az) * i / steps, radius)) return true;
  }
  return false;
}

/** The trunk's axis point nearest to world X/Z. */
export function nearestOnTrunk({ ax, az, bx, bz }: FoliageTrunk, x: number, z: number): [number, number] {
  const dx = bx - ax, dz = bz - az, length2 = dx * dx + dz * dz;
  const t = length2 > 0 ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / length2)) : 0;
  return [ax + dx * t, az + dz * t];
}

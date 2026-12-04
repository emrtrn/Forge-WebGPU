// Dynamic bodies that wait for the ground under them (plan phase 8g, the K-180
// spawn). Terrain colliders stream in after the actors placed on them: a body
// simulated at once falls meanwhile and is inside the terrain when it comes,
// and the push out is a crash (the truck dented itself on every load). A
// waiting body keeps its pose: no gravity, its velocities zeroed every slice,
// and vehicle controllers skip it. It goes once static ground lies under every
// probe, however far below: a body placed in the air still falls, after the
// ground exists.

import type { Vec3 } from "../../core/index.ts";
import { add, rotate } from "../math/affine.ts";
import type { RapierRigidBody } from "./physicsTypes.ts";

/** Probes look down from this far above themselves, so a probe just under the surface still finds it. */
const PROBE_LIFT = 1;
/** How far below a probe the ground may be, metres. */
export const GROUND_PROBE_DISTANCE = 1000;

export interface GroundWaitHost {
  /** The body's Rapier body; undefined before Rapier runs or once it is gone. */
  body(id: string): RapierRigidBody | undefined;
  /** Whether a static collider lies straight down from a world point within `distance`. */
  staticBelow(point: Readonly<Vec3>, distance: number): boolean;
}

interface Wait {
  /** Body-local points that must have ground under them; empty: the body's origin. */
  probes: readonly Vec3[];
  /** The Rapier body whose gravity was taken (a rebuilt world makes a new one) and its own scale. */
  body: RapierRigidBody | null;
  gravityScale: number;
}

export class GroundWaits {
  private readonly waits = new Map<string, Wait>();

  /** Holds a body until the ground is under it; again on a waiting body: new probes. */
  wait(id: string, probes: readonly Vec3[] = []): void {
    const existing = this.waits.get(id);
    if (existing) existing.probes = probes;
    else this.waits.set(id, { probes, body: null, gravityScale: 1 });
  }

  has(id: string): boolean {
    return this.waits.has(id);
  }

  /** The body is gone: nothing to give back. */
  delete(id: string): void {
    this.waits.delete(id);
  }

  clear(): void {
    this.waits.clear();
  }

  /** After a rebuild: only the bodies that are still there wait. */
  retain(keep: (id: string) => boolean): void {
    for (const id of [...this.waits.keys()]) if (!keep(id)) this.waits.delete(id);
  }

  /** Once per slice, before vehicles and the step: releases bodies over ground and holds the rest still. */
  settle(host: GroundWaitHost): void {
    for (const [id, wait] of this.waits) {
      const body = host.body(id);
      if (!body) continue;
      if (!body.isDynamic()) {
        this.waits.delete(id);
        continue;
      }
      if (wait.body !== body) {
        wait.body = body;
        wait.gravityScale = body.gravityScale();
        body.setGravityScale(0, false);
      }
      const { x, y, z } = body.translation();
      const r = body.rotation();
      const origin: Vec3 = [x, y, z];
      const points = wait.probes.length === 0 ? [origin] : wait.probes.map((probe) => add(origin, rotate([r.x, r.y, r.z, r.w], probe)));
      if (points.every(([px, py, pz]) => host.staticBelow([px, py + PROBE_LIFT, pz], GROUND_PROBE_DISTANCE + PROBE_LIFT))) {
        body.setGravityScale(wait.gravityScale, true);
        this.waits.delete(id);
        continue;
      }
      body.setLinvel({ x: 0, y: 0, z: 0 }, false);
      body.setAngvel({ x: 0, y: 0, z: 0 }, false);
    }
  }
}

// Pure look and orbit helpers shared by the gameplay controllers (plan S11).

import type { Vec3 } from "../../core/index.ts";
import { add, rotate, scale, type Quat } from "../math/affine.ts";
import type { LookAngles } from "./cameraControl.ts";

export function lookQuaternion({ yaw, pitch }: LookAngles): Quat {
  const x = Math.sin(pitch / 2);
  const a = Math.cos(pitch / 2);
  const y = Math.sin(yaw / 2);
  const b = Math.cos(yaw / 2);
  return [x * b, a * y, -x * y, a * b];
}

export function headingYaw(q: Readonly<Quat>, localForward: Readonly<Vec3>): number | null {
  const [fx, , fz] = rotate(q, localForward);
  if (Math.hypot(fx, fz) < 0.001) return null;
  return Math.atan2(-fx, -fz);
}

export function wrapAngle(radians: number): number {
  return Math.atan2(Math.sin(radians), Math.cos(radians));
}

export function clampPitch(pitch: number, min: number, max: number): number {
  if (min > max) return (min + max) / 2;
  const finitePitch = Number.isFinite(pitch) ? pitch : 0;
  return Math.min(max, Math.max(min, finitePitch));
}

export function planarMove(yaw: number, forward: number, right: number): { x: number; z: number } {
  return {
    x: -Math.sin(yaw) * forward + Math.cos(yaw) * right,
    z: -Math.cos(yaw) * forward - Math.sin(yaw) * right,
  };
}

export function orbitPosition(pivot: Readonly<Vec3>, rotation: Readonly<Quat>, distance: number): Vec3 {
  return add(pivot, scale(rotate(rotation, [0, 0, 1]), distance));
}

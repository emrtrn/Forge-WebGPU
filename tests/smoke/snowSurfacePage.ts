import type { PhysicsSubsystem } from "../../src/engine/physics/physicsSubsystem.ts";
import type { TerrainDeformationService } from "../../src/engine/terrain/terrainDeformation.ts";

type Point = [number, number];
interface Dev {
  actor(id: string): { transform: { r: [number, number, number, number] } };
  pause(): void;
  resume(): void;
  moveCamera(x: number, y: number, z: number, look: number[], hold: boolean): void;
  environmentState(): { surface: { snowDepth: number } };
  deformation(): TerrainDeformationService | null;
  setSurface(surface: Record<string, number>): void;
  setSurfaceSettings(settings: Record<string, number>): void;
  setWeather(preset: "clear"): void;
  setWeatherDrivesSurface(on: boolean): void;
}

// Installed once after entry. Keep the original physics pose in the page across runs.
export function installSnowDrive({ vehicle, road }: { vehicle: string; road: Point[] }) {
  const win = window as unknown as {
    __forgeDev: Dev;
    snowProbe: {
      physics: PhysicsSubsystem;
      ids(id: string): Iterable<string>;
      mounted(): string | null;
      environment: { onChanged(listener: (state: { surface: { snowDepth: number } }) => void): () => void };
    };
  };
  const dev = win.__forgeDev;
  const { physics, ids, mounted } = win.snowProbe;
  if (mounted() !== vehicle) throw new Error("Failed to enter " + vehicle);
  const body = [...ids(vehicle)].find(id => physics.hasVehicle(id))!;
  const start = physics.simulatedTransform(body)!;
  const pad = { connected: true, mapping: "standard", id: "snow-drive", index: 0, timestamp: 0, buttons: [], axes: [0, 0, 0, 0] };
  Object.defineProperty(navigator, "getGamepads", { configurable: true, value: () => [pad] });
  const tick = () => new Promise<number>(resolve => requestAnimationFrame(resolve));
  const clamp = (n: number) => Math.max(-1, Math.min(1, n));
  const axis = (n: number) => Math.sign(n) * (0.12 + 0.88 * Math.abs(clamp(n)));
  const surface = (snowDepth: number) => dev.setSurface({ snowCoverage: snowDepth ? 1 : 0, wetness: 0, puddleFill: 0, snowDepth });
  const depth = () => dev.environmentState().surface.snowDepth;
  dev.setWeather("clear");
  dev.setWeatherDrivesSurface(true);
  dev.setSurfaceSettings({ snowSpread: 1 });
  // The controller caches melt rates on load. Restore the target synchronously
  // before the terrain and vehicle systems see a thinner layer.
  let heldDepth = 0;
  win.snowProbe.environment.onChanged(state => {
    if (state.surface.snowDepth !== heldDepth) surface(heldDepth);
  });

  function sample() {
    const state = physics.vehicleState(body)!;
    const pose = physics.simulatedTransform(body)!;
    const velocity = physics.velocityOf(body)!;
    const wheels = state.wheels.map((wheel, i) => {
      const { contactPoint, groundEntityId, position, worldCenter, radius, sinkDepth = 0 } = wheel;
      const kind = groundEntityId?.startsWith("road:") ? "road" : groundEntityId?.startsWith("landscape:") ? "terrain"
        : groundEntityId ? "other" : null;
      const contact = physics.vehicleWheelSurface(body, i);
      return {
        groundEntityId, kind, contactPoint, rear: position[2] < 0, snowDepth: contact?.terrain?.snowDepth ?? null,
        sinkDepth, supportY: contactPoint ? contactPoint[1] - sinkDepth : null,
        tyreBottomY: worldCenter ? worldCenter[1] - radius : null,
      };
    });
    return { p: pose.position, r: dev.actor(vehicle).transform.r, velocity, speed: state.forwardSpeed, depth: depth(), wheels };
  }

  async function drive({ target, crossing }: { target: number; crossing: boolean }) {
    dev.resume();
    // Removing the cover clears old snow tracks before the next start.
    heldDepth = 0;
    surface(heldDepth);
    physics.resetVehicle(body, start);
    for (let i = 0; i < 12; i++) await tick();
    heldDepth = target;
    surface(heldDepth);
    for (let i = 0; i < 30; i++) await tick();
    physics.resetVehicle(body, start);
    for (let i = 0; i < 12; i++) await tick();

    const frames = [];
    const speeds = [];
    const contacts: { x: number; y: number; z: number; distance: number; wheel: number; rut: number }[] = [];
    const changes = [];
    let distance = 0, maxDeltaVy = 0, maxStep = 0, peakRut = 0;
    let previous = sample();
    let outside = false, returned = false, onRoad = false;
    let firstTerrain: number | null = null;
    let at = 0, nearestStart = Infinity;
    for (const [i, [x, z]] of road.entries()) {
      const d = Math.hypot(x - start.position[0], z - start.position[2]);
      if (d < nearestStart) { nearestStart = d; at = i; }
    }
    const began = await tick();
    let now = began;
    for (;;) {
      const frame = sample();
      const seconds = (now - began) / 1000;
      const [x, , z] = frame.p;
      const [qx, qy, qz, qw] = frame.r;
      const fx = 2 * (qx * qz + qw * qy), fz = 1 - 2 * (qx * qx + qy * qy);
      distance += Math.hypot(x - previous.p[0], z - previous.p[2]);
      maxDeltaVy = Math.max(maxDeltaVy, Math.abs(frame.velocity[1] - previous.velocity[1]));
      const field = dev.deformation()?.snowField();
      for (const [i, wheel] of frame.wheels.entries()) {
        const old = previous.wheels[i]!;
        if (((old.kind === "road" && wheel.kind === "terrain") || (old.kind === "terrain" && wheel.kind === "road"))
          && old.supportY !== null && wheel.supportY !== null) {
          const step = Math.abs(wheel.supportY - old.supportY);
          changes.push({ seconds, wheel: i, from: old.kind, to: wheel.kind, step });
          maxStep = Math.max(maxStep, step);
        }
        if (wheel.rear && wheel.kind === "road" && wheel.contactPoint) {
          const [wx, y, wz] = wheel.contactPoint;
          // Read while still inside the moving snow window.
          const rut = field?.sample(wx, wz).depth ?? 0;
          contacts.push({ x: wx, y, z: wz, distance, wheel: i, rut });
          peakRut = Math.max(peakRut, rut);
        }
      }
      if (crossing) {
        if (frame.wheels.every(w => w.kind === "road")) onRoad = true;
        // Keep driving along the shoulder through brief road hits at the seam.
        if (onRoad && frame.wheels.some(w => w.kind === "terrain")) firstTerrain ??= seconds;
        if (firstTerrain !== null && (seconds - firstTerrain >= 1.2 || frame.wheels.every(w => w.kind === "terrain"))) outside = true;
        if (outside && frame.wheels.every(w => w.kind === "road")) returned = true;
      }
      if (seconds >= 3 * (speeds.length + 1)) speeds.push({ seconds, speed: frame.speed, distance });
      frames.push({ seconds, distance, ...frame });
      if (seconds >= (crossing ? 36 : 12) || returned) break;

      // Follow the L01 polyline with the same speed-dependent lookahead as measure:drive.
      let nearest = Infinity;
      for (let i = Math.max(0, at - 24); i < Math.min(road.length, at + 90); i++) {
        const d = Math.hypot(road[i]![0] - x, road[i]![1] - z);
        if (d < nearest) { nearest = d; at = i; }
      }
      let ahead = at, remaining = crossing ? 6 : Math.min(16, 9 + Math.abs(frame.speed) * 0.37);
      while (remaining > 0 && ahead + 1 < road.length) {
        const [u, v] = road[ahead++]!;
        remaining -= Math.hypot(road[ahead]![0] - u, road[ahead]![1] - v);
      }
      let dx = road[ahead]![0] - x, dz = road[ahead]![1] - z;
      if (crossing && onRoad && !outside && distance > 3 && ahead !== at) {
        const tx = road[ahead]![0] - road[at]![0], tz = road[ahead]![1] - road[at]![1];
        // Take the coastal shoulder. A wall borders the opposite pavement.
        const scale = -8.5 / Math.hypot(tx, tz);
        dx -= tz * scale;
        dz += tx * scale;
      }
      const angle = Math.atan2(fx * dz - fz * dx, fx * dx + fz * dz);
      pad.axes = [axis(1.8 * angle), crossing ? -axis(clamp((5 - frame.speed) * 0.36 + 0.08)) : -1, 0, 0];
      previous = frame;
      now = await tick();
    }
    pad.axes = [0, 0, 0, 0];
    dev.pause();
    const snow = dev.deformation()?.snowField();
    const stats = snow?.stats() ?? { activeCellCount: 0, maxDepth: 0 };
    const ruts = Array.from({ length: Math.min(5, contacts.length) }, (_, i) =>
      contacts[Math.floor((i + 1) * contacts.length / 6)]!);
    const last = frames.at(-1)!;
    const rear = last.wheels.find(w => w.rear && w.contactPoint)?.contactPoint;
    const [x, y, z] = last.p;
    const [qx, qy, qz, qw] = last.r;
    const fx = 2 * (qx * qz + qw * qy), fz = 1 - 2 * (qx * qx + qy * qy);
    const height = (rear?.[1] ?? y) + last.depth;
    if (crossing) dev.moveCamera(x - fz * 9, height + 1.6, z + fx * 9, [x, height + 0.45, z], true);
    else dev.moveCamera(x - fx * 10, height + 1.6, z - fz * 10, [x - fx * 2, height + 0.25, z - fz * 2], true);
    return { target, crossing, start, speeds, distance, maxDeltaVy, stats, peakRut, ruts, changes,
      maxStep: changes.length ? maxStep : null, outside, returned, frames };
  }
  return drive;
}

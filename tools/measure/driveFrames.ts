// What `npm run measure:drive` records of each frame, written in the page (tests/smoke/drivePage.ts)
// and read by the report (driveReport.ts).

/** Named milliseconds; the names are not fixed (an engine subsystem, a render binding, a pass). */
export type Parts = Record<string, number>;

export interface DriveFrame {
  /** Animation frame timestamp, ms. */
  at: number;
  /** From this frame's timestamp to the next one's, ms: a long interval is this frame's doing. Null on the last. */
  interval: number | null;
  /** Metres along the road since the start, and the vehicle's speed (m/s) and ground position. */
  d: number;
  speed: number;
  x: number;
  z: number;
  /** The game loop's CPU time: `total` = `engine` + `render` + the rest (cell streaming, the loop itself). */
  cpu: { total: number; engine: number; render: number };
  /** Per engine subsystem; `forge.render` is the scene sync. They add up to about `cpu.engine`. */
  systems: Parts;
  /** Per render binding, inside `forge.render`. */
  sync: Parts;
  /** The host's submission, `cpu.render` less a little: its stages in order. */
  stages: Parts;
  /** The scene draws inside the stages by pass, each without the passes nested in it. */
  passes: Parts;
  /** GPU time by pass; null when the frame's timestamps never came back. */
  gpu: Parts | null;
  /** From the end of the frame's CPU work until the GPU finished it, ms. */
  gpuDone: number | null;
  /** WebGPU queue calls: how long `submit` and the writes blocked, how much they carried. */
  queue: { submits: number; submitMs: number; writes: number; writeMs: number; writeBytes: number };
  /** What the frame made; `compileMs` is the time inside the synchronous pipeline and module calls. */
  made: { modules: number; syncPipelines: number; asyncPipelines: number; textures: number; buffers: number; compileMs: number };
  draws: number;
  triangles: number;
}

export interface LongFrameScript { at: number; ms: number; invoker: string; source: string }
/** A Long Animation Frame (over 50 ms on the main thread), times as `DriveFrame.at`. */
export interface LongFrame { at: number; ms: number; blocking: number; scripts: LongFrameScript[] }
/** A pipeline or module the page made: when, how long the call or its promise took, its label. */
export interface Compile { at: number; ms: number; kind: string; sync: boolean; label: string }

export interface DriveRecord {
  schema: 1;
  date: string;
  commit: string;
  dirty: boolean;
  /** Hash of the measured level's files: runs of different worlds are not compared. */
  world: string;
  profile: string;
  viewport: readonly [number, number];
  frames: DriveFrame[];
  longFrames: LongFrame[];
  compiles: Compile[];
  errors: string[];
}

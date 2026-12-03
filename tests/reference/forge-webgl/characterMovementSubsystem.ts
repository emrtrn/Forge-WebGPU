// Ported from Forge WebGL engine/movement/characterMovementSubsystem.ts @ forge-webgl-final (04b5fb23); docs/PORT_LOG.md §2.
// Compatibility host for the ported Entity and ActionMap checks.
import { readCharacterMovementComponent, readTransformComponent } from "./components.ts";
import type { CharacterMovementComponent, TransformComponent } from "./components.ts";
import { resolveCharacterCapsule, type CharacterCapsuleResolution } from "./capsule.ts";
import type { EngineUpdateContext, Subsystem } from "../../../src/engine/subsystem.ts";
import type { Entity, EntityId } from "./entity.ts";
import type { ActionMap } from "../../../src/engine/input/actionMap.ts";
import type { PhysicsQuery } from "../../../src/engine/physics/physicsQuery.ts";
import type { LaunchOptions, TransformSink } from "../../../src/engine/movement/movementHostTypes.ts";
import { planarMoveStep, planarMoveStepRelativeToYaw } from "../../../src/engine/movement/planarMovement.ts";
import type { Aabb3 } from "../../../src/engine/movement/characterCollision.ts";
import { CharacterMovementSolver, type SolverCharacter, type RuntimeMovementInput } from "../../../src/engine/movement/characterMovementSolver.ts";
import type { LocomotionInput } from "../../../src/engine/movement/locomotionAnimation.ts";

export const CHARACTER_MOVEMENT_SUBSYSTEM_ID = "characterMovement";

interface CharacterMovementRuntime extends SolverCharacter<EntityId> {
  movement: CharacterMovementComponent;
  capsule: CharacterCapsuleResolution;
}

export interface CharacterMoveIntent {
  /** World-space X/Z direction. It is normalized by the subsystem before use. */
  readonly direction: readonly [number, number];
  /** Units per second. When absent, the character's authored walk speed is used. */
  readonly speed?: number;
  readonly jump?: boolean;
}

export interface CharacterMovementSubsystemOptions {
  getGravityY?: () => number;
  getControlYaw?: (entityId: EntityId) => number | null | undefined;
  isPlayerControlled?: (entityId: EntityId) => boolean;
  getMoveIntent?: (
    entityId: EntityId,
    transform: Readonly<TransformComponent>,
    deltaSeconds: number,
  ) => CharacterMoveIntent | null | undefined;
  reportLocomotion?: (entityId: EntityId, report: LocomotionInput) => void;
  /** Dynamic character/kinematic AABBs that should block planar movement. */
  dynamicBlockers?: (
    entityId: EntityId,
    transform: Readonly<TransformComponent>,
  ) => readonly Aabb3[];
  /** Optional residency gate; undefined disables it. A rejected move holds the previous pose at rest. */
  canOccupy?: (position: readonly [number, number, number]) => boolean | undefined;
}

const DEFAULT_GRAVITY_Y = -9.81;

export class CharacterMovementSubsystem implements Subsystem {
  readonly id = CHARACTER_MOVEMENT_SUBSYSTEM_ID;
  private runtimes: CharacterMovementRuntime[] = [];
  /**
   * Last-frame world velocity (units/s) per character, from the applied position
   * delta. Feeds the runtime `world.velocityOf` provider (A6, Unreal GetVelocity).
   */
  private velocity = new Map<EntityId, [number, number, number]>();
  private readonly solver: CharacterMovementSolver<EntityId>;
  private readonly getGravityY: () => number;
  private readonly getControlYaw: (entityId: EntityId) => number | null | undefined;
  private readonly isPlayerControlled: (entityId: EntityId) => boolean;
  private readonly getMoveIntent:
    | ((
        entityId: EntityId,
        transform: Readonly<TransformComponent>,
        deltaSeconds: number,
      ) => CharacterMoveIntent | null | undefined)
    | undefined;
  private readonly reportLocomotion: ((entityId: EntityId, report: LocomotionInput) => void) | undefined;
  private readonly canOccupy: CharacterMovementSubsystemOptions["canOccupy"];

  // Constructor parameter properties in Forge, spelled out here (this repo
  // allows only erasable TypeScript syntax: Node type stripping).
  private readonly actions: ActionMap;
  private readonly sink: TransformSink;
  private readonly physics?: PhysicsQuery | undefined;
  constructor(
    actions: ActionMap,
    sink: TransformSink,
    physics?: PhysicsQuery,
    options: CharacterMovementSubsystemOptions = {},
  ) {
    this.actions = actions;
    this.sink = sink;
    this.physics = physics;
    this.getGravityY = options.getGravityY ?? (() => DEFAULT_GRAVITY_Y);
    this.getControlYaw = options.getControlYaw ?? (() => null);
    this.isPlayerControlled = options.isPlayerControlled ?? (() => true);
    this.getMoveIntent = options.getMoveIntent;
    this.reportLocomotion = options.reportLocomotion;
    this.solver = new CharacterMovementSolver(physics ? {
      staticBlockerAabbsNear: (_id, x, z, radius) => physics.staticBlockerAabbsNear?.(x, z, radius) ?? physics.staticBlockerAabbs(),
      staticSurfaceTrianglesNear: (_id, x, z) => physics.staticSurfaceTrianglesNear?.(x, z) ?? physics.staticSurfaceTriangles(),
      hasStaticGround: () => physics.hasStaticGround?.() ??
        (physics.staticBlockerAabbs().length > 0 || physics.staticSurfaceTriangles().length > 0),
    } : undefined, options.dynamicBlockers);
    this.canOccupy = options.canOccupy;
  }

  setEntities(entities: readonly Entity[]): void {
    this.velocity.clear();
    this.solver.clear();
    this.runtimes = [];
    for (const entity of entities) this.trackEntity(entity);
  }

  addEntity(entity: Entity): void {
    if (this.runtimes.some((runtime) => runtime.id === entity.id)) return;
    this.trackEntity(entity);
  }

  removeEntity(entityId: EntityId): void {
    this.runtimes = this.runtimes.filter((runtime) => runtime.id !== entityId);
    this.velocity.delete(entityId);
    this.solver.forget(entityId);
  }

  private trackEntity(entity: Entity): void {
    const transform = readTransformComponent(entity);
    const movement = readCharacterMovementComponent(entity);
    if (!transform || !movement) return;
    this.runtimes.push({
      id: entity.id,
      transform: cloneTransform(transform),
      movement,
      capsule: resolveCharacterCapsule(entity),
      colliderHalfExtents: null,
      fallbackFloor: true,
    });
  }

  clear(): void {
    this.runtimes = [];
    this.velocity.clear();
    this.solver.clear();
  }

  resetEntityTransform(entityId: EntityId, transform: TransformComponent): void {
    const runtime = this.runtimes.find((entry) => entry.id === entityId);
    if (!runtime) return;
    runtime.transform = cloneTransform(transform);
    this.solver.reset(entityId, transform.position[1]);
    // A teleport/respawn is not motion; drop stale velocity so a probe after the
    // jump doesn't read the warp distance as a huge one-frame speed. Any active
    // knockback is cancelled too — a respawned pawn starts at rest.
    this.velocity.delete(entityId);
  }

  update(engine: EngineUpdateContext): void {
    for (const runtime of this.runtimes) {
      const input = this.movementInput(runtime, engine);
      if (!input) continue;
      const available = this.canOccupy?.(runtime.transform.position);
      if (available === false) {
        this.resetEntityTransform(runtime.id, runtime.transform);
        this.sink(runtime.id, runtime.transform);
        continue;
      }
      const previous = available === undefined ? null : cloneTransform(runtime.transform);
      const prevX = runtime.transform.position[0];
      const prevY = runtime.transform.position[1];
      const prevZ = runtime.transform.position[2];
      runtime.colliderHalfExtents = this.physics?.colliderHalfExtents(runtime.id) ?? null;
      const { locomotion } = this.solver.advance(runtime, engine.deltaSeconds, input, this.getGravityY);
      this.reportLocomotion?.(runtime.id, locomotion);
      if (previous && this.canOccupy!(runtime.transform.position) === false) {
        this.resetEntityTransform(runtime.id, previous);
        this.reportLocomotion?.(runtime.id, { planarSpeed: 0, grounded: false, velocityY: 0 });
      }
      if (engine.deltaSeconds > 0) {
        this.velocity.set(runtime.id, [
          (runtime.transform.position[0] - prevX) / engine.deltaSeconds,
          (runtime.transform.position[1] - prevY) / engine.deltaSeconds,
          (runtime.transform.position[2] - prevZ) / engine.deltaSeconds,
        ]);
      }
      this.sink(runtime.id, runtime.transform);
    }
  }

  /**
   * Last-frame world velocity (units/s) of a character, or null if it has none yet
   * (not a character, unpossessed, or not yet ticked). Backs the runtime
   * `world.velocityOf` provider (A6).
   */
  velocityOf(entityId: EntityId): readonly [number, number, number] | null {
    return this.velocity.get(entityId) ?? null;
  }

  /** Current runtime transform of a character (including kinematic movement), or null. */
  transformOf(entityId: EntityId): TransformComponent | null {
    const runtime = this.runtimes.find((entry) => entry.id === entityId);
    return runtime ? cloneTransform(runtime.transform) : null;
  }

  /**
   * Iterates every live character's id + current transform without cloning
   * (read-only). Backs the AI separation steering's neighbor scan.
   */
  forEachCharacter(
    callback: (entityId: EntityId, transform: Readonly<TransformComponent>) => void,
  ): void {
    for (const runtime of this.runtimes) callback(runtime.id, runtime.transform);
  }

  /**
   * Launches a character (A6 LaunchCharacter / knockback): an upward launch drives
   * the vertical-motion state so it goes airborne and arcs under gravity, while the
   * horizontal launch becomes a decaying knockback applied on top of input each
   * frame. Additive by default; {@link LaunchOptions} overrides a component
   * (`xyOverride` horizontal, `zOverride` vertical). No-op for a non-character id.
   */
  launch(
    entityId: EntityId,
    velocity: readonly [number, number, number],
    options: LaunchOptions = {},
  ): void {
    const runtime = this.runtimes.find((entry) => entry.id === entityId);
    if (!runtime) return;
    this.solver.launch(entityId, runtime.transform.position[1], velocity, options);
  }

  dispose(): void {
    this.clear();
  }

  private movementInput(
    runtime: CharacterMovementRuntime,
    engine: EngineUpdateContext,
  ): RuntimeMovementInput | null {
    const playerControlled = this.isPlayerControlled(runtime.id);
    if (playerControlled) return this.playerMovementInput(runtime, engine);
    const intent = this.getMoveIntent?.(
      runtime.id,
      cloneTransform(runtime.transform),
      engine.deltaSeconds,
    );
    if (!intent) return null;
    return this.intentMovementInput(runtime, engine, intent);
  }

  private playerMovementInput(
    runtime: CharacterMovementRuntime,
    engine: EngineUpdateContext,
  ): RuntimeMovementInput {
    const movement = runtime.movement;
    const climbScale = this.solver.uphillScale(runtime);
    const speed =
      (this.actions.held("sprint")
        ? movement.maxWalkSpeed * movement.sprintMultiplier
        : movement.maxWalkSpeed) * climbScale;
    const held = {
      forward: this.actions.held("move-forward"),
      back: this.actions.held("move-back"),
      left: this.actions.held("move-left"),
      right: this.actions.held("move-right"),
    };
    const controlYaw = this.getControlYaw(runtime.id);
    const planar =
      typeof controlYaw === "number" && Number.isFinite(controlYaw)
        ? planarMoveStepRelativeToYaw(held, speed, engine.deltaSeconds, controlYaw)
        : planarMoveStep(held, speed, engine.deltaSeconds);
    return { planar, jump: this.actions.pressed("jump"), controlYaw };
  }

  private intentMovementInput(
    runtime: CharacterMovementRuntime,
    engine: EngineUpdateContext,
    intent: CharacterMoveIntent,
  ): RuntimeMovementInput {
    const [rawX, rawZ] = intent.direction;
    const magnitude = Math.hypot(rawX, rawZ);
    const speed =
      (typeof intent.speed === "number" && Number.isFinite(intent.speed)
        ? Math.max(0, intent.speed)
        : runtime.movement.maxWalkSpeed) * this.solver.uphillScale(runtime);
    const distance = speed * engine.deltaSeconds;
    const planar =
      magnitude > 0 && distance > 0
        ? { dx: (rawX / magnitude) * distance, dz: (rawZ / magnitude) * distance }
        : { dx: 0, dz: 0 };
    return { planar, jump: intent.jump === true, controlYaw: this.getControlYaw(runtime.id) };
  }
}

function cloneTransform(transform: TransformComponent): TransformComponent {
  return {
    position: [...transform.position],
    rotation: [...transform.rotation],
    scale: [...transform.scale],
  };
}

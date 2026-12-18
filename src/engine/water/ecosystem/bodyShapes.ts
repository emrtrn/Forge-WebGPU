/**
 * The shapes of one kind of water body, published by the water binding once per build, and what is derived
 * from each (a lake's field, a river's habitat): built off the frame when somebody first asks for it, once per
 * version, and shared by everyone who asks. A body nobody asks about costs nothing.
 */
import type { ActorId } from "../../../core/index.ts";

export interface BodyShape {
  /** Rises with every rebuild of the body (moved, re-levelled, terrain edited). */
  readonly version: number;
}

export interface BodyShapeStore<S extends BodyShape, F> {
  get(body: ActorId): S | null;
  all(): readonly S[];
  /** Called after any body's shape is set or removed; returns the unsubscribe. */
  subscribe(listener: () => void): () => void;
  set(shape: Omit<S, "version">): S;
  remove(body: ActorId): void;
  /** What is derived from the shape. Rejects if the shape is replaced or removed first. */
  derived(shape: S): Promise<F>;
}

export function createBodyShapeStore<S extends BodyShape, F>(
  bodyOf: (shape: Omit<S, "version">) => ActorId, build: (shape: S, signal: AbortSignal) => Promise<F>,
): BodyShapeStore<S, F> {
  const shapes = new Map<ActorId, S>();
  const listeners = new Set<() => void>();
  const built = new Map<ActorId, { version: number; result: Promise<F>; abort: AbortController }>();
  let version = 0;
  const changed = (): void => { for (const listener of [...listeners]) listener(); };
  const drop = (body: ActorId): void => {
    built.get(body)?.abort.abort();
    built.delete(body);
  };
  return {
    get: (body) => shapes.get(body) ?? null,
    all: () => [...shapes.values()],
    subscribe(listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    set(shape) {
      const body = bodyOf(shape);
      drop(body);
      const next = { ...shape, version: ++version } as S;
      shapes.set(body, next);
      changed();
      return next;
    },
    remove(body) {
      drop(body);
      if (shapes.delete(body)) changed();
    },
    derived(shape) {
      const body = bodyOf(shape);
      const cached = built.get(body);
      if (cached?.version === shape.version) return cached.result;
      if (shapes.get(body)?.version !== shape.version) return Promise.reject(new Error(`Water shape ${body} v${shape.version} is not current`));
      const abort = new AbortController();
      const result = build(shape, abort.signal);
      built.set(body, { version: shape.version, result, abort });
      // A failed build is not kept: the next ask tries again.
      result.catch(() => { if (built.get(body)?.result === result) built.delete(body); });
      return result;
    },
  };
}

// A road where it runs over a bridge (`segment.deck`): on the deck it keeps its own height, the terrain is far below.
import { smoothstep } from "../environment/surfaceResponse.ts";
import type { LandscapeSplineMeshChain } from "./landscape.ts";
import { DECK_BLEND } from "./roadGround.ts";
import { mix } from "./roadPath.ts";
import type { TerrainSplineMeshSource } from "./terrainSplineMeshes.ts";

type Ground = NonNullable<TerrainSplineMeshSource["ground"]>;
type Chain = Pick<LandscapeSplineMeshChain, "segments" | "totalLength">;

/** The rounded line leaves a deck's own by less than this where the road turns at its end, metres. */
const LINE_ROOM = 0.5;

/**
 * The ground of one road with its decks laid over it. A deck's ends are the road's own graded height; the terrain
 * there is only near it, so the approach takes up the difference on its last metres, each strip its own.
 */
export function deckGround(ground: Ground, { segments }: Chain, half: number): Ground {
  const decks = segments.flatMap(({ deck }) => {
    if (!deck) return [];
    const [a, b] = deck, [dx, dz] = [b[0] - a[0], b[2] - a[2]], length = Math.hypot(dx, dz);
    return length > 0 ? [{ a, b, length, x: dx / length, z: dz / length }] : [];
  });
  if (!decks.length) return ground;
  return {
    ...ground,
    heightAt: (px, pz) => {
      let height = ground.heightAt(px, pz);
      for (const { a, b, length, x, z } of decks) {
        const along = (px - a[0]) * x + (pz - a[2]) * z, across = (px - a[0]) * z - (pz - a[2]) * x;
        const on = Math.max(0, Math.min(length, along)), past = Math.abs(along - on);
        const hold = 1 - smoothstep(0, DECK_BLEND, Math.abs(across) - half - LINE_ROOM);
        if (past >= DECK_BLEND || hold <= 0) continue;
        const level = mix(a[1], b[1], on / length);
        if (past === 0) height = mix(height ?? level, level, hold);
        else {
          const joint = ground.heightAt(a[0] + x * on + z * across, a[2] + z * on - x * across);
          height = height === null || joint === null ? level : height + (level - joint) * hold * (1 - smoothstep(0, DECK_BLEND, past));
        }
      }
      return height;
    },
  };
}

/** Metres from a distance along a road to its nearest deck: 0 on it, Infinity without one. */
export const deckGap = ({ segments }: Chain, at: number): number =>
  segments.reduce((gap, { deck, distanceStart, distanceEnd }) => (deck ? Math.min(gap, Math.max(0, distanceStart - at, at - distanceEnd)) : gap), Infinity);

/** Whether a stretch of a road reaches one of its decks or the metres it eases into it: nothing opens the road there. */
export const meetsDeck = ({ segments }: Chain, from: number, to: number): boolean =>
  segments.some(({ deck, distanceStart, distanceEnd }) => deck && distanceStart < to + DECK_BLEND && distanceEnd > from - DECK_BLEND);

/** Metres of a road from one of its ends that another road's surface may take before its first deck. */
export const roomToDeck = (chain: Chain, end: 0 | 1): number => deckGap(chain, end ? chain.totalLength : 0) - DECK_BLEND;

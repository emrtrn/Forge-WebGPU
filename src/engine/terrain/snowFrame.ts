import { SNOW_OPENING_INSIDE, SNOW_PLOUGH } from "../environment/snowPlough.ts";
import { smoothstep } from "../environment/surfaceResponse.ts";
import { ROAD_KERB_STEP, ROAD_SNOW_BANK, ROAD_SNOW_FRAME, ROAD_SNOW_SHOULDER, roadSnowLift, type RoadSnowGround } from "./roadTops.ts";
import { emptySnowUse, type SnowUseHit } from "./snowUse.ts";

interface Surface { height: number; mask: number; lift: number; bank: number }

/** One scratch set per reader. Only the drawing grid needs the lift and the kerb. */
export function createSnowFrame() {
  const hit = { strip: false, ...emptySnowUse() };
  const edgeHit = { x: 0, z: 0, distance: 0, top: 0, ...emptySnowUse() };
  const kerbHit = { x: 0, z: 0, distance: 0, top: 0 };
  const pathHit = emptySnowUse();
  return (ground: RoadSnowGround | null, x: number, z: number, surface?: Surface, paths = ground?.paths) => {
    let use: SnowUseHit | null = null;
    if (ground) {
      const prepared = surface ? undefined : ground.mesh?.profileAt?.(x, z);
      if (prepared === 0) return null;
      const { tops, baseAt, openings } = ground;
      const top = tops.topAt(x, z, hit);
      const lift = top === null || prepared !== undefined ? null : roadSnowLift(top, surface ? surface.height : baseAt(x, z));
      const edge = top === null || hit.strip ? tops.edgeAt(x, z, ROAD_SNOW_FRAME, -Infinity, edgeHit) : null;
      const beside = edge && prepared === undefined ? roadSnowLift(edge.top, baseAt(edge.x, edge.z)) : null;
      if (surface) {
        if (edge && beside !== null && edge.distance <= ROAD_SNOW_SHOULDER) {
          surface.mask = 1 - smoothstep(0, ROAD_SNOW_SHOULDER, edge.distance);
          surface.lift = Math.max(lift ?? 0, beside * surface.mask);
        } else if (lift !== null) {
          surface.lift = lift;
          surface.mask = 1;
          const kerb = tops.edgeAt(x, z, ROAD_SNOW_BANK, top! + ROAD_KERB_STEP, kerbHit);
          const upper = kerb && roadSnowLift(kerb.top, baseAt(kerb.x, kerb.z));
          if (upper) surface.bank = Math.max(0, upper - lift) * (1 - smoothstep(0, ROAD_SNOW_BANK, kerb.distance));
        }
      }
      // A junction's curved strip has its own UVs but no lane. Continue the mouth on both sides of the strip.
      if (top !== null && hit.profile && (lift !== null || hit.strip || prepared === hit.profile) && !(hit.strip && edge && !edgeHit.framed)) {
        use = hit;
      } else if (edge && edgeHit.profile && (beside !== null || prepared === edgeHit.profile)) {
        // Outward from the inner edge of a split track is towards the centre.
        const p = tops.profiles[edgeHit.profile], a = Math.abs(edgeHit.across);
        const inner = p && p.centre > 0 && a <= p.centre / 2 + .001;
        // An end cap also has an edge. Extending it sideways would draw tyres past the road.
        if (!edgeHit.framed || !p || inner || a >= p.half - .001) {
          edgeHit.across += (edgeHit.across < 0 ? -1 : 1) * (inner ? -Math.min(a, edge.distance) : edge.distance);
          use = edgeHit;
        }
      }
      if (use) {
        use.opening = 0;
        const profile = tops.profiles[use.profile];
        if (openings && profile && use.framed && use.traffic > SNOW_PLOUGH.traffic[0] && !profile.centre
            && Math.abs(use.across) >= profile.half - SNOW_OPENING_INSIDE) {
          use.opening = openings.at(x, z, use);
        }
      }
    }
    if (paths && !paths.empty && (!use || use === edgeHit)) {
      const path = paths.useAt(x, z, ROAD_SNOW_SHOULDER, pathHit);
      if (path && (!use || path.traffic > 0)) return path;
    }
    return use;
  };
}

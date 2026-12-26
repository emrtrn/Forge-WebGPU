/**
 * The paved roads of a plan and how well each is kept (roads plan PRI.9): roads into a town are new, a dead end or a
 * road far from every settlement is neglected, the rest is weathered, and about one in five deviates by a step.
 * Decided per road, not per edge. Pure, deterministic.
 */
import type { RoadCondition } from "../procgen/road/roadSection.ts";
import { streamSeed } from "../procgen/random.ts";
import type { PlanSettlement, RoadEdge, WorldPlan } from "./recipe.ts";
import { length } from "./roadNetworkGraph.ts";
import { MinHeap } from "./routeQueue.ts";

/** A longest run of edges of one paved class, between nodes where something else meets it. */
export interface PavedRoad {
  readonly roadClass: RoadEdge["roadClass"];
  /** The first is the smallest, the road's stable key. */
  readonly edges: readonly string[];
  /** Types of the settlements each end is at, else the nearest within `SETTLEMENT_REACH_M` along the paved roads. */
  readonly settlements: readonly string[];
}

export interface RoadConditionInput {
  readonly settlements: readonly Pick<PlanSettlement, "id" | "type" | "center">[];
  readonly roadGraph: WorldPlan["roadGraph"];
  /** The world's seed. */
  readonly seed: number;
}

const SETTLEMENT_REACH_M = 700;

interface PavedEdge {
  readonly id: string;
  readonly roadClass: Exclude<RoadEdge["roadClass"], "track" | "path">;
  readonly from: number;
  readonly to: number;
  readonly metres: number;
}

/** The nearest source of each node along the roads within the reach, -1 without one. */
function nearSettlements(links: readonly PavedEdge[][], sources: readonly number[]): Int32Array {
  const near = new Int32Array(links.length).fill(-1), done = new Uint8Array(links.length);
  const distances = new Float64Array(links.length).fill(Infinity);
  const queue = new MinHeap();
  for (const node of sources) {
    distances[node] = 0;
    near[node] = node;
    queue.push(0, node);
  }
  // Only distances within the cutoff can change a condition.
  while (queue.size) {
    const node = queue.pop();
    if (done[node]) continue;
    done[node] = 1;
    for (const edge of links[node]!) {
      const next = edge.from === node ? edge.to : edge.from;
      const distance = distances[node]! + edge.metres;
      if (distance <= SETTLEMENT_REACH_M && distance < distances[next]!) {
        distances[next] = distance;
        near[next] = near[node]!;
        queue.push(distance, next);
      }
    }
  }
  return near;
}

function varyCondition(base: RoadCondition, seed: number, roadId: string): RoadCondition {
  const draw = streamSeed(seed, `road-condition:${roadId}`) / 0x100000000;
  if (draw >= 0.2) return base;
  if (base !== "weathered") return "weathered";
  return draw < 0.1 ? "new" : "neglected";
}

/** The condition of each `highway`, `arterial`, `collector` and `local` edge by id. */
export function roadConditions(input: RoadConditionInput): ReadonlyMap<string, RoadCondition> {
  return new Map(pavedRoads(input).flatMap(({ road, base, town }) => {
    const varied = varyCondition(base, input.seed, road.edges[0]!);
    const condition = town && varied === "neglected" ? "weathered" : varied;
    return road.edges.map((id) => [id, condition] as const);
  }));
}

/** The roads of a plan's paved classes, each with the condition its place gives it. */
export function pavedRoads({ settlements, roadGraph: { nodes, edges } }: Omit<RoadConditionInput, "seed">): { readonly road: PavedRoad; readonly base: RoadCondition; readonly town: boolean }[] {
  const nodeIndices = new Map(nodes.map(({ id }, index) => [id, index]));
  const settlementTypes = new Map(settlements.map(({ id, type }) => [id, type]));
  // The network names a settlement's own node after it.
  const types = nodes.map(({ id, settlement }) => settlementTypes.get(settlement ?? id));
  const sources = types.flatMap((type, index) => type === undefined ? [] : [index]);
  const links: PavedEdge[][] = nodes.map(() => []);
  const paved: PavedEdge[] = [];
  for (const { id, roadClass, from, to, guide } of edges) {
    if (roadClass === "track" || roadClass === "path") continue;
    const start = nodeIndices.get(from), end = nodeIndices.get(to);
    if (start === undefined || end === undefined) continue;
    const edge: PavedEdge = {
      id, roadClass, from: start, to: end,
      metres: length([nodes[start]!.position, ...(guide ?? []), nodes[end]!.position]),
    };
    paved.push(edge);
    // Both incidences of a self-loop count towards the paved degree.
    links[start]!.push(edge);
    links[end]!.push(edge);
  }

  const near = nearSettlements(links, sources);
  const roads: { road: PavedRoad; base: RoadCondition; town: boolean }[] = [];
  const seen = new Set<PavedEdge>();
  // The first edge reached for each road supplies its stable seed key.
  paved.sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  for (const first of paved) {
    if (seen.has(first)) continue;
    const road = [first];
    const ends = new Set<number>();
    seen.add(first);
    for (let i = 0; i < road.length; i++) {
      const edge = road[i]!;
      for (const node of [edge.from, edge.to]) {
        const incident = links[node]!;
        if (types[node] !== undefined || incident.length !== 2 || incident[0]!.roadClass !== incident[1]!.roadClass) {
          ends.add(node);
          continue;
        }
        const next = incident[incident[0] === edge ? 1 : 0]!;
        if (seen.has(next)) continue;
        seen.add(next);
        road.push(next);
      }
    }
    const endNodes = [...ends];
    const town = endNodes.some(node => types[node] === "town" || types[node] === "city");
    let base: RoadCondition = "weathered";
    if (first.roadClass !== "local") {
      if (town) base = "new";
    } else if (endNodes.some(node => links[node]!.length === 1 && types[node] === undefined)) {
      base = "neglected";
    // A circuit with no ends has no paved connection to a settlement.
    } else if (sources.length && endNodes.every(node => near[node]! < 0)) {
      base = "neglected";
    }
    roads.push({ base, town, road: {
      roadClass: first.roadClass, edges: road.map(({ id }) => id), settlements: endNodes.flatMap((node) => types[near[node]!] ?? []),
    } });
  }
  return roads;
}

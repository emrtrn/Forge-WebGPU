import { expect, test } from "vitest";
import { MAX_INSTANCE_LODS, NO_CULL_DISTANCE } from "../../engine/world/instanceCulling.ts";
import { MEMBER_VECTORS, writeMemberTable, type MemberTableEntry } from "./groupMembers.ts";

test("each member's LOD lists fit without overlap, including after counts change", () => {
  const entry = (count: number): MemberTableEntry => ({
    options: { bounds: { center: [1, 2, 3], radius: 4 }, staggeredFade: true, groundTintHeight: count * 0.125 },
    distances: { fadeStart: 80, cullEnd: 80, lodStarts: [25], shadowLodStarts: [15], fadeSpread: 5 },
    instances: { count },
  });
  const table = new Float32Array(4 * MEMBER_VECTORS * 4);
  const check = (members: readonly (MemberTableEntry | undefined)[]) => {
    const total = members.reduce((sum, member) => sum + (member?.instances.count ?? 0), 0);
    const slots = new Set<number>();
    writeMemberTable(table, members);
    members.forEach((member, id) => {
      if (!member) return;
      const base = table[id * 16 + 14]!, count = table[id * 16 + 15]!;
      expect(count).toBe(member.instances.count);
      expect(table[id * 16 + 13]).toBe(member.options.groundTintHeight);
      for (let lod = 0; lod < MAX_INSTANCE_LODS; lod += 1) {
        for (let at = base + lod * count; at < base + (lod + 1) * count; at += 1) {
          expect(at).toBeLessThan(total * MAX_INSTANCE_LODS);
          expect(slots.has(at)).toBe(false);
          slots.add(at);
        }
      }
    });
    expect(slots.size).toBe(total * MAX_INSTANCE_LODS);
  };
  check([entry(3), undefined, entry(2), entry(4)]);
  expect(table[46]).toBe(12);
  check([entry(1), entry(0), entry(4), entry(4)]);
  expect(table[46]).toBe(4);
  expect([...table.slice(0, 16)]).toEqual([
    1, 2, 3, 4,
    25, Math.fround(NO_CULL_DISTANCE), Math.fround(NO_CULL_DISTANCE), 80,
    15, Math.fround(NO_CULL_DISTANCE), Math.fround(NO_CULL_DISTANCE), 5,
    Math.fround(80 * 0.999999), 0.125, 0, 1,
  ]);
});

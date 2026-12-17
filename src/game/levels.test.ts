import RAPIER from "@dimforge/rapier3d-compat";
import { beforeAll, describe, expect, it } from "vitest";
import { LEVELS } from "../levels";
import { eulerDegrees, type Piece } from "./piece";
import { Sim, TICK_RATE } from "./sim";

beforeAll(async () => {
  await RAPIER.init();
});

function run(sim: Sim, seconds: number): void {
  for (let i = 0; i < seconds * TICK_RATE; i++) sim.step();
}

/** Teleport a piece to just above a slot, slightly off, and let it settle there. */
function dropNear(sim: Sim, piece: Piece, slotId: string): void {
  const slot = sim.slots.get(slotId)!;
  const [x, y, z] = slot.position;
  piece.body.setTranslation({ x: x + 0.1, y: y + 0.15, z: z - 0.1 }, true);
  piece.body.setRotation(eulerDegrees(slot.rotation).multiply(eulerDegrees([0, 8, 0])), true);
  piece.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
  piece.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
}

describe.each(LEVELS)("level $id", ({ data, test }) => {
  // Test levels can have spare pieces lying about to play with.
  it.skipIf(test)("has a piece for every slot, and nothing spare", () => {
    const count = (list: { kind: string }[]) => {
      const counts: Record<string, number> = {};
      for (const { kind } of list) counts[kind] = (counts[kind] ?? 0) + 1;
      return counts;
    };
    expect(count(data.pieces)).toEqual(count(data.slots));
  });

  it("starts with every piece resting loose and nothing filled", () => {
    const sim = new Sim(data);
    run(sim, 2);
    for (const piece of sim.pieces.values()) {
      expect(piece.state, `${piece.def.id} should start loose`).toBe("loose");
      const v = piece.body.linvel();
      expect(Math.hypot(v.x, v.y, v.z), `${piece.def.id} should have settled`).toBeLessThan(0.05);
    }
  });

  it("can be built all the way, and stays built", () => {
    const sim = new Sim(data);
    const used = new Set<Piece>();
    for (const slot of data.slots) {
      const piece = [...sim.pieces.values()].find((p) => p.def.kind === slot.kind && !used.has(p))!;
      used.add(piece);
      dropNear(sim, piece, slot.id);
      run(sim, 0.5);
      expect(piece.slotId, `${piece.def.id} should snap into ${slot.id}`).toBe(slot.id);
    }
    run(sim, 3);
    expect(sim.progressSummary().snapped).toBe(data.slots.length);
    // The big levels have over a hundred pieces to snap one at a time.
  }, 180000);
});

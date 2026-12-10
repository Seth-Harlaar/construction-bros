import RAPIER from "@dimforge/rapier3d-compat";
import { beforeAll, describe, expect, it } from "vitest";
import { sandbox } from "../levels";
import { eulerDegrees, type Piece } from "./piece";
import { Sim, TICK_RATE } from "./sim";

beforeAll(async () => {
  await RAPIER.init();
});

function run(sim: Sim, seconds: number): void {
  for (let i = 0; i < seconds * TICK_RATE; i++) sim.step();
}

/** Teleport a piece to just above a slot, slightly off, and let go of it there. */
function dropNear(sim: Sim, piece: Piece, slotId: string): void {
  const slot = sim.slots.get(slotId)!;
  const [x, y, z] = slot.position;
  const q = eulerDegrees(slot.rotation).multiply(eulerDegrees([0, 8, 0]));
  piece.body.setTranslation({ x: x + 0.1, y: y + 0.15, z: z - 0.1 }, true);
  piece.body.setRotation(q, true);
  piece.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
  piece.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
  piece.releasedTick = sim.tick;
}

describe("building the sandbox shed", () => {
  it("won't snap a wall before the floor is down", () => {
    const sim = new Sim(sandbox);
    dropNear(sim, sim.pieces.get("W1")!, "wall-front");
    run(sim, 1);
    expect(sim.pieces.get("W1")!.state).toBe("loose");
  });

  it("snaps every piece in build order and the shed stays standing", () => {
    const sim = new Sim(sandbox);
    const order: [string, string][] = [
      ["F1", "floor"],
      ["W1", "wall-front"],
      ["W2", "wall-back"],
      ["W3", "wall-left"],
      ["W4", "wall-right"],
      ["R1", "roof"],
    ];
    for (const [pieceId, slotId] of order) {
      dropNear(sim, sim.pieces.get(pieceId)!, slotId);
      run(sim, 0.5);
      expect(sim.pieces.get(pieceId)!.slotId, `${pieceId} should snap into ${slotId}`).toBe(slotId);
    }

    run(sim, 5);
    for (const [pieceId, slotId] of order) {
      expect(sim.pieces.get(pieceId)!.slotId, `${pieceId} should still be in ${slotId}`).toBe(slotId);
    }
    const kinds = sim.drainEvents().map((e) => e.type);
    expect(kinds.filter((k) => k === "snap")).toHaveLength(order.length);
    expect(kinds).not.toContain("unsnap");
  });
});

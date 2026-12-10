import RAPIER from "@dimforge/rapier3d-compat";
import * as THREE from "three";
import { beforeAll, describe, expect, it } from "vitest";
import { sandbox } from "../levels";
import { emptyInput } from "./input";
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
  const q = eulerDegrees(slot.rotation).multiply(eulerDegrees([0, 8, 0]));
  piece.body.setTranslation({ x: x + 0.1, y: y + 0.15, z: z - 0.1 }, true);
  piece.body.setRotation(q, true);
  piece.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
  piece.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
}

describe("snapping loose pieces", () => {
  it("snaps a piece that is pushed into place without being carried", () => {
    const sim = new Sim(sandbox);
    const floor = sim.pieces.get("F1")!;
    // Lying flat 1.5 m from its slot, then shoved towards it.
    floor.body.setTranslation({ x: -1.5, y: 0.1, z: 0 }, true);
    floor.body.setRotation({ x: 0, y: 0, z: 0, w: 1 }, true);
    run(sim, 0.5);
    expect(floor.state).toBe("loose");
    floor.body.setLinvel({ x: 4.5, y: 0, z: 0 }, true);
    run(sim, 2);
    expect(floor.slotId).toBe("floor");
  });

  it("snaps the floor while a player is pushing it in by hand, and the hands let go", () => {
    const sim = new Sim(sandbox);
    const floor = sim.pieces.get("F1")!;
    floor.body.setTranslation({ x: 0, y: 0.1, z: 2.5 }, true);
    floor.body.setRotation({ x: 0, y: 0, z: 0, w: 1 }, true);
    const player = sim.addPlayer("p", new THREE.Vector3(0, 0.2, 4.6));
    run(sim, 1);
    // Bend down to the near edge and grab it with both hands, then walk it towards the slot.
    sim.setInput("p", { ...emptyInput(), pitch: -1.2, grabLeft: true, grabRight: true });
    run(sim, 1.5);
    expect(sim.heldBy(player).map((p) => p.id)).toEqual(["F1"]);
    sim.setInput("p", { ...emptyInput(), pitch: -0.6, grabLeft: true, grabRight: true, moveZ: 1 });
    run(sim, 2);
    expect(floor.slotId).toBe("floor");
    expect(sim.heldBy(player)).toEqual([]);
  });

  it("doesn't snap a knocked-out piece straight back in", () => {
    const sim = new Sim(sandbox);
    const floor = sim.pieces.get("F1")!;
    dropNear(sim, floor, "floor");
    run(sim, 0.5);
    expect(floor.state).toBe("snapped");
    floor.body.setLinvel({ x: 3.5, y: 0, z: 0 }, true);
    run(sim, 0.4);
    expect(floor.state).toBe("loose");
  });
});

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

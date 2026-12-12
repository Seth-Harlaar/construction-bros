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
    const player = sim.addPlayer("p", new THREE.Vector3(0, 0.2, 4.3));
    run(sim, 1);
    // Bend down to the near edge and grab it with both hands, then walk it towards the slot.
    sim.setInput("p", { ...emptyInput(), pitch: -1.2, grabLeft: true, grabRight: true });
    run(sim, 1.5);
    expect(sim.heldBy(player).map((p) => p.id)).toEqual(["F1"]);
    sim.setInput("p", { ...emptyInput(), pitch: -0.6, grabLeft: true, grabRight: true, moveZ: 1 });
    run(sim, 2);
    expect(floor.slotId).toBe("floor");
    expect(sim.heldBy(player)).toEqual([]);

    // Still holding both buttons: the hands don't grab it again and pull it back out.
    run(sim, 2);
    expect(sim.heldBy(player)).toEqual([]);
    expect(floor.slotId).toBe("floor");

    // After letting go of the buttons, the hands can grab again.
    sim.setInput("p", { ...emptyInput(), pitch: -1.2 });
    run(sim, 0.2);
    sim.setInput("p", { ...emptyInput(), pitch: -1.2, grabLeft: true, grabRight: true });
    run(sim, 0.2);
    expect(player.ragdoll.hands.left.blocked).toBe(false);
    expect(player.ragdoll.hands.right.blocked).toBe(false);
  });

  it("a player can pull a snapped piece back out, and it won't snap back until moved clear", () => {
    const sim = new Sim(sandbox);
    const floor = sim.pieces.get("F1")!;
    dropNear(sim, floor, "floor");
    run(sim, 0.5);
    expect(floor.state).toBe("snapped");

    // Stand just off the near edge, bend down and grab it.
    const player = sim.addPlayer("p", new THREE.Vector3(0, 0, 1.85));
    run(sim, 1);
    sim.setInput("p", { ...emptyInput(), pitch: -1.2, grabLeft: true, grabRight: true });
    run(sim, 1.5);
    expect(sim.heldBy(player).map((p) => p.id)).toEqual(["F1"]);
    expect(floor.state).toBe("snapped");

    // Stand up and back away: the hands haul on it and it comes loose.
    sim.setInput("p", { ...emptyInput(), pitch: 0, grabLeft: true, grabRight: true, moveZ: -1 });
    run(sim, 1);
    expect(floor.state).toBe("loose");
    expect(sim.heldBy(player).map((p) => p.id)).toEqual(["F1"]);

    // Dropped close to the slot, it stays out until it has been moved clear.
    sim.setInput("p", { ...emptyInput(), pitch: 0 });
    run(sim, 2);
    expect(floor.state).toBe("loose");
  });
});

describe("any way round", () => {
  it("snaps the square floor turned a quarter and upside down, and a wall back to front and upside down", () => {
    const sim = new Sim(sandbox);
    const floor = sim.pieces.get("F1")!;
    floor.body.setTranslation({ x: 0.3, y: 0.3, z: -0.2 }, true);
    floor.body.setRotation(eulerDegrees([180, 90, 0]), true);
    run(sim, 1);
    expect(floor.slotId).toBe("floor");

    const wall = sim.pieces.get("W1")!;
    wall.body.setTranslation({ x: 0.2, y: 1.35, z: 1.3 }, true);
    wall.body.setRotation(eulerDegrees([0, 180, 180]), true);
    wall.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    run(sim, 1);
    expect(wall.slotId).toBe("wall-front");
    expect(sim.progressSummary().snapped).toBe(2);
  });

  it("won't snap a wall turned sideways across its slot", () => {
    const sim = new Sim(sandbox);
    dropNear(sim, sim.pieces.get("F1")!, "floor");
    run(sim, 0.5);
    const wall = sim.pieces.get("W1")!;
    wall.body.setTranslation({ x: 0, y: 1.3, z: 1.4 }, true);
    wall.body.setRotation(eulerDegrees([0, 90, 0]), true);
    run(sim, 0.5);
    expect(wall.state).toBe("loose");
  });
});

describe("sliding into place", () => {
  it("slides a snapping piece into its slot instead of teleporting", () => {
    const sim = new Sim(sandbox);
    const floor = sim.pieces.get("F1")!;
    floor.body.setTranslation({ x: 1, y: 0.1, z: 0 }, true);
    floor.body.setRotation({ x: 0, y: 0, z: 0, w: 1 }, true);
    let snappedAt = -1;
    for (let i = 0; i < TICK_RATE && snappedAt < 0; i++) {
      sim.step();
      if (floor.state === "snapped") snappedAt = i;
    }
    expect(snappedAt).toBeGreaterThanOrEqual(0);
    // Partway there a couple of ticks later, then exactly in place and fixed once the slide is done.
    run(sim, 0.1);
    expect(floor.position().x).toBeGreaterThan(0.01);
    expect(floor.position().x).toBeLessThan(0.99);
    run(sim, 0.5);
    expect(floor.position().x).toBeCloseTo(0, 4);
    expect(floor.body.isFixed()).toBe(true);
  });

  it("shoves the player holding a wall aside instead of trapping them in it", () => {
    const sim = new Sim(sandbox);
    dropNear(sim, sim.pieces.get("F1")!, "floor");
    run(sim, 0.5);
    // Standing right on the front wall's line, holding the wall upright just inside the shed.
    const player = sim.addPlayer("p", new THREE.Vector3(0, 0.2, 1.6));
    run(sim, 1);
    const wall = sim.pieces.get("W1")!;
    wall.body.setTranslation({ x: 0, y: 1.2, z: 0.85 }, true);
    wall.body.setRotation({ x: 0, y: 0, z: 0, w: 1 }, true);
    sim.setInput("p", { ...emptyInput(), grabLeft: true, grabRight: true });
    for (const side of ["left", "right"] as const) {
      const hand = player.ragdoll.handPosition(side);
      sim.grab(player, side, wall, new THREE.Vector3(hand.x, hand.y, 0.925));
    }
    run(sim, 1);
    expect(wall.slotId).toBe("wall-front");

    // Let go and walk back out, away from the shed: nothing is stuck through the wall.
    sim.setInput("p", { ...emptyInput(), moveZ: -1 });
    run(sim, 2);
    expect(player.ragdoll.feet().z).toBeGreaterThan(4);
    for (const part of player.ragdoll.parts.values()) {
      expect(part.body.translation().z, `${part.name} should be outside the wall`).toBeGreaterThan(1.5);
    }
  });
});

describe("snapped pieces stay put", () => {
  /** The shed floor and front wall, snapped in. */
  function floorAndWall(): Sim {
    const sim = new Sim(sandbox);
    dropNear(sim, sim.pieces.get("F1")!, "floor");
    run(sim, 0.5);
    dropNear(sim, sim.pieces.get("W1")!, "wall-front");
    run(sim, 0.5);
    expect(sim.pieces.get("W1")!.slotId).toBe("wall-front");
    return sim;
  }

  it("stays in place even when what's under it is taken away", () => {
    const sim = floorAndWall();
    const floor = sim.pieces.get("F1")!;
    const wall = sim.pieces.get("W1")!;
    // Knock the floor loose with a dropped crate, then drag it away.
    const crate = sim.pieces.get("C1")!;
    crate.body.setTranslation({ x: -0.8, y: 4, z: -0.5 }, true);
    run(sim, 1.5);
    expect(floor.state).toBe("loose");
    floor.body.setTranslation({ x: 10, y: 0.1, z: 10 }, true);
    run(sim, 3);
    expect(wall.slotId).toBe("wall-front");
    expect(wall.position().y).toBeCloseTo(1.2, 3);
  });

  it("isn't knocked out by players bumping into it", () => {
    const sim = floorAndWall();
    const wall = sim.pieces.get("W1")!;
    // Run straight into the front wall from outside.
    sim.addPlayer("p", new THREE.Vector3(0, 0, 4));
    run(sim, 0.5);
    sim.setInput("p", { ...emptyInput(), moveZ: 1, run: true });
    run(sim, 2);
    expect(wall.slotId).toBe("wall-front");
  });

  it("is knocked out by a hard hit from another piece", () => {
    const sim = floorAndWall();
    const wall = sim.pieces.get("W1")!;
    const crate = sim.pieces.get("C1")!;
    crate.body.setTranslation({ x: 0, y: 1.2, z: 4 }, true);
    crate.body.setLinvel({ x: 0, y: 0, z: -8 }, true);
    run(sim, 1);
    expect(wall.state).toBe("loose");
  });
});

describe("building the sandbox shed", () => {
  it("builds in any order: roof first, then walls, floor last", () => {
    const sim = new Sim(sandbox);
    const order: [string, string][] = [
      ["R1", "roof"],
      ["W3", "wall-left"],
      ["W1", "wall-front"],
      ["F1", "floor"],
    ];
    for (const [pieceId, slotId] of order) {
      dropNear(sim, sim.pieces.get(pieceId)!, slotId);
      run(sim, 0.5);
      expect(sim.pieces.get(pieceId)!.slotId, `${pieceId} should snap into ${slotId}`).toBe(slotId);
    }
  });

  it("snaps every piece and the shed stays standing", () => {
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

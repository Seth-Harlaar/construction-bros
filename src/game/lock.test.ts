import RAPIER from "@dimforge/rapier3d-compat";
import * as THREE from "three";
import { beforeAll, describe, expect, it } from "vitest";
import { sandbox } from "../levels";
import { emptyInput, type PlayerInput } from "./input";
import { LOCK_SECONDS, Sim, TICK_RATE, UNLOCK_SECONDS, type SimPlayer } from "./sim";

beforeAll(async () => {
  await RAPIER.init();
});

function run(sim: Sim, seconds: number): void {
  for (let i = 0; i < Math.round(seconds * TICK_RATE); i++) sim.step();
}

/** A sim with the floor already snapped in, and players standing beside it. */
function floorPlaced(playerCount: number): { sim: Sim; players: SimPlayer[] } {
  const sim = new Sim(sandbox);
  const floor = sim.pieces.get("F1")!;
  floor.body.setTranslation({ x: 0, y: 0.25, z: 0 }, true);
  floor.releasedTick = sim.tick;
  const players = Array.from({ length: playerCount }, (_, i) =>
    sim.addPlayer(`p${i}`, new THREE.Vector3(-0.6 + i * 0.75, 0, 2.6)),
  );
  run(sim, 1);
  expect(floor.state).toBe("snapped");
  return { sim, players };
}

/** Find a downward look angle that puts the floor under the crosshair, then hold E on it. */
function hammer(sim: Sim, player: SimPlayer, extra: Partial<PlayerInput> = {}): void {
  for (let pitch = 0; pitch > -1.2; pitch -= 0.02) {
    sim.setInput(player.id, { ...emptyInput(), pitch });
    sim.step();
    if (player.aim?.piece.id === "F1") {
      sim.setInput(player.id, { ...emptyInput(), pitch, interact: true, ...extra });
      return;
    }
  }
  throw new Error(`${player.id} could not aim at the floor`);
}

describe("locking", () => {
  it("takes one player about LOCK_SECONDS of hammering", () => {
    const { sim, players } = floorPlaced(1);
    const floor = sim.pieces.get("F1")!;
    hammer(sim, players[0]);
    run(sim, LOCK_SECONDS - 0.5);
    expect(floor.state).toBe("snapped");
    run(sim, 1);
    expect(floor.state).toBe("locked");
  });

  it("goes twice as fast with two players", () => {
    const { sim, players } = floorPlaced(2);
    const floor = sim.pieces.get("F1")!;
    for (const player of players) hammer(sim, player);
    run(sim, LOCK_SECONDS / 2 + 0.3);
    expect(floor.state).toBe("locked");
  });

  it("keeps a locked piece fixed in place", () => {
    const { sim, players } = floorPlaced(1);
    const floor = sim.pieces.get("F1")!;
    hammer(sim, players[0]);
    run(sim, LOCK_SECONDS + 0.5);
    floor.body.applyImpulse({ x: 500, y: 0, z: 0 }, true);
    run(sim, 1);
    expect(floor.state).toBe("locked");
    expect(floor.position().x).toBeCloseTo(0, 3);
  });

  it("pries a locked piece back to snapped after UNLOCK_SECONDS", () => {
    const { sim, players } = floorPlaced(1);
    const floor = sim.pieces.get("F1")!;
    hammer(sim, players[0]);
    run(sim, LOCK_SECONDS + 0.5);
    expect(floor.state).toBe("locked");
    // Still holding E: nothing more happens until it is released and pressed again.
    run(sim, UNLOCK_SECONDS + 0.5);
    expect(floor.state).toBe("locked");
    sim.setInput(players[0].id, { ...players[0].input, interact: false });
    sim.step();
    sim.setInput(players[0].id, { ...players[0].input, interact: true });
    run(sim, UNLOCK_SECONDS + 0.5);
    expect(floor.state).toBe("snapped");
    expect(floor.body.isDynamic()).toBe(true);
  });

  it("scores locked pieces fully and snapped ones half", () => {
    const { sim, players } = floorPlaced(1);
    expect(sim.progressSummary().completion).toBeCloseTo(0.5 / 6);
    hammer(sim, players[0]);
    run(sim, LOCK_SECONDS + 0.5);
    expect(sim.progressSummary().completion).toBeCloseTo(1 / 6);
  });
});

import RAPIER from "@dimforge/rapier3d-compat";
import * as THREE from "three";
import { beforeAll, describe, expect, it } from "vitest";
import { smallHouse, twoStoreyHouse, watchtower } from "../levels";
import { emptyInput } from "./input";
import type { LevelData } from "./level";
import { Sim, TICK_RATE } from "./sim";

beforeAll(async () => {
  await RAPIER.init();
});

/** Stand a player at a spot facing a way, walk forward for a while, and say how high their feet got. */
function climb(level: LevelData, start: [number, number, number], yaw: number, seconds: number): number {
  const sim = new Sim(level);
  const player = sim.addPlayer("p", new THREE.Vector3(...start), yaw);
  for (let i = 0; i < TICK_RATE * 0.5; i++) sim.step();
  sim.setInput("p", { ...emptyInput(), moveZ: 1, yaw });
  let best = -Infinity;
  for (let i = 0; i < seconds * TICK_RATE; i++) {
    sim.step();
    best = Math.max(best, player.ragdoll.feet().y);
  }
  return best;
}

// Scaffold stairs climb towards -z (yaw 0) from the ground, then switch back along further lanes.
describe("scaffold stairs", () => {
  it("can be walked up from the ground to the first walkway", () => {
    expect(climb(smallHouse, [-4.05, 0, 8], 0, 8)).toBeGreaterThan(2.6 - 0.2);
  });

  it("can be walked up a switchback flight to the next level", () => {
    // Two-Storey House: the second flight runs +z (yaw π) in the second lane, from 3.05 m to 5.45 m.
    expect(climb(twoStoreyHouse, [-5.25, 3.3, -2.7], Math.PI, 8)).toBeGreaterThan(5.45 - 0.2);
  });

  it("goes all the way up the watchtower's last flight", () => {
    // Third flight: third lane, running -z from 5.6 m to 8.2 m.
    expect(climb(watchtower, [-5.2, 5.85, 1.8], 0, 8)).toBeGreaterThan(8.2 - 0.2);
  });
});

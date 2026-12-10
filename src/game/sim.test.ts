import RAPIER from "@dimforge/rapier3d-compat";
import * as THREE from "three";
import { beforeAll, describe, expect, it } from "vitest";
import { emptyInput } from "./input";
import type { LevelData } from "./level";
import { Sim, TICK_RATE } from "./sim";

const EMPTY_LEVEL: LevelData = { name: "empty", ghosts: false, kinds: {}, pieces: [], slots: [] };

beforeAll(async () => {
  await RAPIER.init();
});

function run(sim: Sim, seconds: number): void {
  for (let i = 0; i < seconds * TICK_RATE; i++) sim.step();
}

describe("player movement", () => {
  it("falls onto the ground and stays there", () => {
    const sim = new Sim(EMPTY_LEVEL);
    const player = sim.addPlayer("p", new THREE.Vector3(0, 3, 0));
    run(sim, 2);
    expect(player.body.feet().y).toBeCloseTo(0, 1);
    expect(player.body.grounded).toBe(true);
  });

  it("walks in the direction it is facing", () => {
    const sim = new Sim(EMPTY_LEVEL);
    const player = sim.addPlayer("p", new THREE.Vector3(0, 0, 0));
    run(sim, 0.5);
    // Yaw 0 faces -Z.
    sim.setInput("p", { ...emptyInput(), moveZ: 1 });
    run(sim, 1);
    const feet = player.body.feet();
    expect(feet.z).toBeLessThan(-3);
    expect(Math.abs(feet.x)).toBeLessThan(0.01);
  });

  it("jumps and lands", () => {
    const sim = new Sim(EMPTY_LEVEL);
    const player = sim.addPlayer("p", new THREE.Vector3(0, 0, 0));
    run(sim, 0.5);
    sim.setInput("p", { ...emptyInput(), jump: true });
    run(sim, 0.2);
    expect(player.body.feet().y).toBeGreaterThan(0.5);
    sim.setInput("p", emptyInput());
    run(sim, 1.5);
    expect(player.body.feet().y).toBeCloseTo(0, 1);
  });
});

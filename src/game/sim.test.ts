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

/** Angle (radians) between a body's up axis and world up. */
function tilt(body: RAPIER.RigidBody): number {
  const r = body.rotation();
  const up = new THREE.Vector3(0, 1, 0).applyQuaternion(new THREE.Quaternion(r.x, r.y, r.z, r.w));
  return up.angleTo(new THREE.Vector3(0, 1, 0));
}

describe("ragdoll player", () => {
  it("lands and stands upright", () => {
    const sim = new Sim(EMPTY_LEVEL);
    const player = sim.addPlayer("p", new THREE.Vector3(0, 0.5, 0));
    run(sim, 3);
    const { ragdoll } = player;
    expect(ragdoll.grounded).toBe(true);
    expect(ragdoll.feet().y).toBeCloseTo(0, 1);
    expect(tilt(ragdoll.part("chest").body)).toBeLessThan(0.15);
    expect(ragdoll.part("head").body.translation().y).toBeGreaterThan(1.25);
  });

  it("walks in the direction it is facing", () => {
    const sim = new Sim(EMPTY_LEVEL);
    const player = sim.addPlayer("p", new THREE.Vector3(0, 0, 0));
    run(sim, 1);
    // Yaw 0 faces -Z.
    sim.setInput("p", { ...emptyInput(), moveZ: 1 });
    run(sim, 2);
    const feet = player.ragdoll.feet();
    expect(feet.z).toBeLessThan(-5);
    expect(Math.abs(feet.x)).toBeLessThan(0.3);
    expect(tilt(player.ragdoll.part("chest").body)).toBeLessThan(0.4);
  });

  it("turns to face where the camera looks", () => {
    const sim = new Sim(EMPTY_LEVEL);
    const player = sim.addPlayer("p", new THREE.Vector3(0, 0, 0));
    run(sim, 1);
    sim.setInput("p", { ...emptyInput(), yaw: Math.PI / 2 });
    run(sim, 1.5);
    const r = player.ragdoll.part("chest").body.rotation();
    const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(new THREE.Quaternion(r.x, r.y, r.z, r.w));
    // Yaw +90° faces -X.
    expect(forward.x).toBeLessThan(-0.9);
  });

  it("jumps and lands", () => {
    const sim = new Sim(EMPTY_LEVEL);
    const player = sim.addPlayer("p", new THREE.Vector3(0, 0, 0));
    run(sim, 1);
    sim.setInput("p", { ...emptyInput(), jump: true });
    run(sim, 0.25);
    expect(player.ragdoll.feet().y).toBeGreaterThan(0.4);
    sim.setInput("p", emptyInput());
    run(sim, 2);
    expect(player.ragdoll.grounded).toBe(true);
    expect(player.ragdoll.feet().y).toBeCloseTo(0, 1);
  });

  it("running jumps are steep and short", () => {
    const sim = new Sim(EMPTY_LEVEL);
    const player = sim.addPlayer("p", new THREE.Vector3(0, 0, 0));
    const { ragdoll } = player;
    run(sim, 1);
    sim.setInput("p", { ...emptyInput(), moveZ: 1, run: true });
    run(sim, 1.5);
    const takeoff = ragdoll.feet();
    sim.setInput("p", { ...emptyInput(), moveZ: 1, run: true, jump: true });
    sim.step();
    sim.setInput("p", { ...emptyInput(), moveZ: 1, run: true });

    let peak = takeoff.y;
    let ticks = 1;
    while (ragdoll.jumping && ticks < 3 * TICK_RATE) {
      sim.step();
      peak = Math.max(peak, ragdoll.feet().y);
      ticks++;
    }
    const landing = ragdoll.feet();
    const distance = Math.hypot(landing.x - takeoff.x, landing.z - takeoff.z);
    expect(peak - takeoff.y).toBeGreaterThan(0.8);
    expect(ticks / TICK_RATE).toBeLessThan(0.9);
    expect(distance).toBeLessThan(2.5);
  });

  it("bends over and reaches near the ground when looking down", () => {
    const sim = new Sim(EMPTY_LEVEL);
    const player = sim.addPlayer("p", new THREE.Vector3(0, 0, 0));
    run(sim, 1);
    sim.setInput("p", { ...emptyInput(), pitch: -1.2, grabLeft: true, grabRight: true });
    run(sim, 1.5);
    expect(player.ragdoll.handPosition("left").y).toBeLessThan(0.35);
    expect(player.ragdoll.handPosition("right").y).toBeLessThan(0.35);

    // And stands back up.
    sim.setInput("p", { ...emptyInput(), pitch: 0 });
    run(sim, 1.5);
    expect(tilt(player.ragdoll.part("chest").body)).toBeLessThan(0.2);
    expect(player.ragdoll.part("head").body.translation().y).toBeGreaterThan(1.25);
  });

  it("raises an arm towards where it aims while that button is held", () => {
    const sim = new Sim(EMPTY_LEVEL);
    const player = sim.addPlayer("p", new THREE.Vector3(0, 0, 0));
    run(sim, 1);
    sim.setInput("p", { ...emptyInput(), pitch: 0.3, grabRight: true });
    run(sim, 1);
    const right = player.ragdoll.handPosition("right");
    const left = player.ragdoll.handPosition("left");
    expect(right.y).toBeGreaterThan(1.1);
    expect(right.z).toBeLessThan(-0.35);
    // The other arm still hangs.
    expect(left.y).toBeLessThan(0.8);
  });
});

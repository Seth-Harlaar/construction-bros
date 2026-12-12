import RAPIER from "@dimforge/rapier3d-compat";
import * as THREE from "three";
import { beforeAll, describe, expect, it } from "vitest";
import { emptyInput } from "./input";
import type { LevelData } from "./level";
import { Sim, TICK_RATE, type SimPlayer } from "./sim";

const EMPTY_LEVEL: LevelData = { name: "empty", ghosts: false, kinds: {}, pieces: [], slots: [] };

beforeAll(async () => {
  await RAPIER.init();
});

function run(sim: Sim, seconds: number): void {
  for (let i = 0; i < Math.round(seconds * TICK_RATE); i++) sim.step();
}

/** Angle (radians) between the chest's up axis and world up. */
function tilt(player: SimPlayer): number {
  const r = player.ragdoll.part("chest").body.rotation();
  return new THREE.Vector3(0, 1, 0).applyQuaternion(new THREE.Quaternion(r.x, r.y, r.z, r.w)).angleTo(new THREE.Vector3(0, 1, 0));
}

/** Stand still, jump, let go of jump, and step until the feet are this high (rising). */
function jumpTo(height: number): { sim: Sim; player: SimPlayer; start: THREE.Vector3 } {
  const sim = new Sim(EMPTY_LEVEL);
  const player = sim.addPlayer("p", new THREE.Vector3(0, 0, 0));
  run(sim, 1);
  const start = player.ragdoll.feet();
  sim.setInput("p", { ...emptyInput(), jump: true });
  sim.step();
  sim.setInput("p", emptyInput());
  for (let i = 0; i < TICK_RATE && player.ragdoll.feet().y < height; i++) sim.step();
  return { sim, player, start };
}

/** Press jump for one tick. */
function press(sim: Sim): void {
  sim.setInput("p", { ...emptyInput(), jump: true });
  sim.step();
  sim.setInput("p", emptyInput());
}

describe("diving", () => {
  it("launches forward from mid-air, tips the body flat, lies there a moment, then gets back up", () => {
    const { sim, player, start } = jumpTo(0.7);
    press(sim);
    expect(player.ragdoll.diving).toBe(true);

    let maxTilt = 0;
    for (let i = 0; i < TICK_RATE * 3 && player.ragdoll.diving; i++) {
      sim.step();
      maxTilt = Math.max(maxTilt, tilt(player));
    }
    expect(player.ragdoll.diving).toBe(false);
    expect(maxTilt).toBeGreaterThan(1);
    // Yaw 0 faces -Z: the dive carried the player well forward.
    expect(player.ragdoll.feet().z).toBeLessThan(start.z - 1);
    // ...but not too far.
    expect(player.ragdoll.feet().z).toBeGreaterThan(start.z - 3);

    // Lies on the floor for a moment...
    run(sim, 0.6);
    expect(tilt(player)).toBeGreaterThan(0.8);
    // ...then gets back up.
    run(sim, 2);
    expect(player.ragdoll.grounded).toBe(true);
    expect(tilt(player)).toBeLessThan(0.3);
  });

  it("can't dive too close to the ground", () => {
    const { sim, player } = jumpTo(0.25);
    press(sim);
    expect(player.ragdoll.diving).toBe(false);
  });

  it("can't dive while standing", () => {
    const sim = new Sim(EMPTY_LEVEL);
    const player = sim.addPlayer("p", new THREE.Vector3(0, 0, 0));
    run(sim, 1);
    press(sim);
    expect(player.ragdoll.diving).toBe(false);
  });

  it("only dives once per jump", () => {
    const { sim, player } = jumpTo(0.7);
    press(sim);
    run(sim, 0.1);
    const before = player.ragdoll.part("pelvis").body.linvel();
    press(sim);
    const after = player.ragdoll.part("pelvis").body.linvel();
    // No second launch: forward speed doesn't jump up again.
    expect(Math.abs(after.z)).toBeLessThan(Math.abs(before.z) + 0.5);
  });
});

import RAPIER from "@dimforge/rapier3d-compat";
import * as THREE from "three";
import { beforeAll, describe, expect, it } from "vitest";
import { jointAngles, type PartName } from "../physics/ragdoll";
import { emptyInput } from "./input";
import type { LevelData } from "./level";
import { Sim, TICK_RATE, type SimPlayer } from "./sim";

const EMPTY_LEVEL: LevelData = { name: "empty", ghosts: false, kinds: {}, pieces: [], slots: [] };
/** How far past a limit a joint may be pushed for a moment before it's brought back. */
const SLACK = 0.25;

beforeAll(async () => {
  await RAPIER.init();
});

function standing(): { sim: Sim; player: SimPlayer } {
  const sim = new Sim(EMPTY_LEVEL);
  const player = sim.addPlayer("p", new THREE.Vector3());
  for (let i = 0; i < TICK_RATE; i++) sim.step();
  return { sim, player };
}

function angles(player: SimPlayer, parent: PartName, child: PartName) {
  const q = (n: PartName) => {
    const r = player.ragdoll.part(n).body.rotation();
    return new THREE.Quaternion(r.x, r.y, r.z, r.w);
  };
  return jointAngles(q(parent), q(child));
}

/** Spin a part (world angular velocity) every tick for a while, as if something were wrenching it. */
function wrench(sim: Sim, player: SimPlayer, part: PartName, spin: THREE.Vector3, seconds: number, track: () => void): void {
  for (let i = 0; i < seconds * TICK_RATE; i++) {
    player.ragdoll.part(part).body.setAngvel(spin, true);
    sim.step();
    track();
  }
}

describe("joint limits", () => {
  it("won't let the spine twist round", () => {
    const { sim, player } = standing();
    let worst = 0;
    wrench(sim, player, "chest", new THREE.Vector3(0, 8, 0), 0.5, () => {
      worst = Math.max(worst, Math.abs(angles(player, "pelvis", "chest").twist));
    });
    expect(worst).toBeLessThan(0.6 + SLACK);
  });

  it("won't let the body fold in half", () => {
    const { sim, player } = standing();
    let worst = 0;
    // Yaw 0 faces -Z: spinning about -X tips the chest forward.
    wrench(sim, player, "chest", new THREE.Vector3(-8, 0, 0), 0.5, () => {
      worst = Math.min(worst, angles(player, "pelvis", "chest").pitch);
    });
    expect(worst).toBeGreaterThan(-1.45 - SLACK);
  });

  it("won't let a knee bend forwards", () => {
    const { sim, player } = standing();
    let worst = -Infinity;
    // Swinging the shin's foot forward is a positive pitch: the wrong way for a knee.
    wrench(sim, player, "shinL", new THREE.Vector3(10, 0, 0), 0.3, () => {
      worst = Math.max(worst, angles(player, "thighL", "shinL").pitch);
    });
    expect(worst).toBeLessThan(0.1 + SLACK);
  });

  it("won't let the head spin round", () => {
    const { sim, player } = standing();
    let worst = 0;
    wrench(sim, player, "head", new THREE.Vector3(0, 10, 0), 0.5, () => {
      worst = Math.max(worst, Math.abs(angles(player, "chest", "head").twist));
    });
    expect(worst).toBeLessThan(1.1 + SLACK);
  });

  it("keeps elbows from bending backwards through a dive", () => {
    const { sim, player } = standing();
    sim.setInput("p", { ...emptyInput(), jump: true });
    sim.step();
    sim.setInput("p", emptyInput());
    for (let i = 0; i < TICK_RATE && player.ragdoll.feet().y < 0.7; i++) sim.step();
    sim.setInput("p", { ...emptyInput(), jump: true });
    sim.step();
    sim.setInput("p", emptyInput());
    let worst = 0;
    for (let i = 0; i < TICK_RATE * 2.5; i++) {
      sim.step();
      for (const [upper, fore] of [
        ["upperArmL", "forearmL"],
        ["upperArmR", "forearmR"],
      ] as const) {
        worst = Math.min(worst, angles(player, upper, fore).pitch);
      }
    }
    expect(worst).toBeGreaterThan(-0.1 - SLACK);
  });
});

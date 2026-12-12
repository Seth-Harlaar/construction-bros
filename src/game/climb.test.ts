import RAPIER from "@dimforge/rapier3d-compat";
import * as THREE from "three";
import { beforeAll, describe, expect, it } from "vitest";
import { sandbox } from "../levels";
import { emptyInput, type PlayerInput } from "./input";
import type { LevelData } from "./level";
import { Sim, TICK_RATE, type SimPlayer } from "./sim";

beforeAll(async () => {
  await RAPIER.init();
});

function run(sim: Sim, seconds: number): void {
  for (let i = 0; i < Math.round(seconds * TICK_RATE); i++) sim.step();
}

/** A solid block 3 m wide with its near face at z = -0.5, and a player facing it. */
function ledge(height: number, playerZ = 0): { sim: Sim; player: SimPlayer } {
  const level: LevelData = {
    name: "ledge",
    ghosts: false,
    kinds: {},
    pieces: [],
    slots: [],
    terrain: [{ size: [3, height, 3], position: [0, height / 2, -2] }],
  };
  const sim = new Sim(level);
  const player = sim.addPlayer("p", new THREE.Vector3(0, 0, playerZ));
  run(sim, 1);
  return { sim, player };
}

const reach = (extra: Partial<PlayerInput> = {}): PlayerInput => ({
  ...emptyInput(),
  grabLeft: true,
  grabRight: true,
  ...extra,
});

/** Angle (radians) between the chest's up axis and world up. */
function chestTilt(player: SimPlayer): number {
  const r = player.ragdoll.part("chest").body.rotation();
  return new THREE.Vector3(0, 1, 0).applyQuaternion(new THREE.Quaternion(r.x, r.y, r.z, r.w)).angleTo(new THREE.Vector3(0, 1, 0));
}

/** Standing on top of a block of this height, some way past its edge (allowing for a crouch). */
function onTop(player: SimPlayer, height: number): boolean {
  const feet = player.ragdoll.feet();
  return player.ragdoll.grounded && feet.y > height - 0.4 && feet.z < -0.9;
}

describe("climbing", () => {
  for (const height of [1, 1.5]) {
    it(`pulls up onto a ${height} m ledge: arms up, walk in, look down and keep walking`, () => {
      const { sim, player } = ledge(height);
      sim.setInput("p", reach({ pitch: 1.1, moveZ: 1 }));
      run(sim, 1.5);
      sim.setInput("p", reach({ pitch: -1, moveZ: 1 }));
      run(sim, 4);
      expect(onTop(player, height)).toBe(true);
    });
  }

  it("stays hunched for a moment after climbing up, then straightens", () => {
    const { sim, player } = ledge(1);
    sim.setInput("p", reach({ pitch: 1.1, moveZ: 1 }));
    run(sim, 1.5);
    sim.setInput("p", reach({ pitch: -1, moveZ: 1 }));
    run(sim, 4);
    expect(onTop(player, 1)).toBe(true);
    // Let go and look ahead.
    sim.setInput("p", { ...emptyInput() });
    run(sim, 0.2);
    expect(player.ragdoll.balance).toBeLessThan(0.7);
    const hunched = chestTilt(player);
    run(sim, 1.5);
    expect(player.ragdoll.balance).toBe(1);
    expect(chestTilt(player)).toBeLessThan(Math.min(0.3, hunched));
  });

  it("needs a jump to get onto a 2 m wall", () => {
    // Without jumping, the hands catch the face below the top and the player just hangs.
    const stuck = ledge(2);
    stuck.sim.setInput("p", reach({ pitch: 1.1, moveZ: 1 }));
    run(stuck.sim, 1.5);
    stuck.sim.setInput("p", reach({ pitch: -1, moveZ: 1 }));
    run(stuck.sim, 2.5);
    expect(onTop(stuck.player, 2)).toBe(false);

    // Arms up, jump, sweep the arms down onto the top as you rise, then pull.
    const { sim, player } = ledge(2, 0.1);
    sim.setInput("p", reach({ pitch: 1.1 }));
    run(sim, 0.5);
    sim.setInput("p", reach({ pitch: 1.1, jump: true, moveZ: 1 }));
    sim.step();
    for (let i = 0; i < TICK_RATE / 2; i++) {
      sim.setInput("p", reach({ pitch: 1.1 - i * 0.07, moveZ: 1 }));
      sim.step();
    }
    sim.setInput("p", reach({ pitch: -1, moveZ: 1 }));
    run(sim, 4);
    expect(onTop(player, 2)).toBe(true);
  });

  it("can't get onto a 2.5 m wall alone", () => {
    const { sim, player } = ledge(2.5, 0.1);
    sim.setInput("p", reach({ pitch: 1.1 }));
    run(sim, 0.5);
    sim.setInput("p", reach({ pitch: 1.1, jump: true, moveZ: 1 }));
    sim.step();
    for (let i = 0; i < TICK_RATE / 2; i++) {
      sim.setInput("p", reach({ pitch: 1.1 - i * 0.07, moveZ: 1 }));
      sim.step();
    }
    sim.setInput("p", reach({ pitch: -1, moveZ: 1 }));
    run(sim, 2.5);
    expect(onTop(player, 2.5)).toBe(false);
  });

  it("holding a wall while looking level or up doesn't lift you", () => {
    for (const pitch of [0.9, 0.3, 0]) {
      const { sim, player } = ledge(2.5, -0.1);
      // Reach up the wall and grab it.
      sim.setInput("p", reach({ pitch: 0.9 }));
      run(sim, 1);
      expect(Object.values(player.ragdoll.hands).some((h) => h.hold?.climbing)).toBe(true);
      // Keep holding while looking around above the horizon.
      sim.setInput("p", reach({ pitch }));
      run(sim, 2);
      expect(player.ragdoll.feet().y, `looking at pitch ${pitch}`).toBeLessThan(0.15);
      expect(player.ragdoll.grounded).toBe(true);
    }
  });

  it("doesn't haul you up off the flat ground", () => {
    const { sim, player } = ledge(1, 3);
    // Bend down with both hands on the floor, then look up while still holding.
    sim.setInput("p", reach({ pitch: -1.2 }));
    run(sim, 1.5);
    sim.setInput("p", reach({ pitch: 0.5 }));
    run(sim, 1);
    expect(player.ragdoll.climbing()).toBe(false);
    expect(player.ragdoll.feet().y).toBeLessThan(0.2);
  });
});

describe("reaching", () => {
  it("grabs a wall where the arm points, even standing right up against it", () => {
    for (const pitch of [0.1, 0.35]) {
      const { sim, player } = ledge(2.5, -0.15);
      // Point at the wall just in front and reach with the right hand.
      sim.setInput("p", reach({ pitch, grabLeft: false }));
      run(sim, 1);
      expect(player.ragdoll.hands.right.hold, `pitch ${pitch}`).not.toBeNull();
      // It grabs up where it's pointing, not low down where the arm swings up from.
      const tip = player.ragdoll.handPosition("right");
      expect(tip.y, `pitch ${pitch}`).toBeGreaterThan(0.95);
      expect(tip.distanceTo(player.ragdoll.hands.right.target!), `pitch ${pitch}`).toBeLessThan(0.3);
    }
  });

  it("holds a raised arm steady when there's nothing to grab", () => {
    const { sim, player } = ledge(1, 6);
    sim.setInput("p", reach({ pitch: 0.3 }));
    run(sim, 1);
    // Over the next second the hands barely move relative to the body.
    let peak = 0;
    for (let i = 0; i < TICK_RATE; i++) {
      sim.step();
      const hv = player.ragdoll.hands.left.forearm.linvel();
      const cv = player.ragdoll.part("chest").body.linvel();
      peak = Math.max(peak, Math.hypot(hv.x - cv.x, hv.y - cv.y, hv.z - cv.z));
    }
    expect(peak).toBeLessThan(0.3);
  });
});

describe("sandbox terrain", () => {
  /** Walk straight towards -z from a start point for a while; returns the feet position. */
  function walk(start: THREE.Vector3, seconds: number): THREE.Vector3 {
    const sim = new Sim(sandbox);
    const player = sim.addPlayer("p", start);
    run(sim, 0.5);
    sim.setInput("p", { ...emptyInput(), moveZ: 1 });
    run(sim, seconds);
    return player.ragdoll.feet();
  }

  it("walks up the stairs onto the platform", () => {
    const feet = walk(new THREE.Vector3(-11, 0, 0), 5);
    expect(feet.z).toBeLessThan(-6.2);
    expect(feet.y).toBeGreaterThan(0.85);
  });

  it("walks up the ramp onto the platform", () => {
    const feet = walk(new THREE.Vector3(-8, 0, 0.5), 5);
    expect(feet.z).toBeLessThan(-6.2);
    expect(feet.y).toBeGreaterThan(0.85);
  });
});

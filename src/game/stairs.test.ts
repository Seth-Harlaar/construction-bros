import RAPIER from "@dimforge/rapier3d-compat";
import * as THREE from "three";
import { beforeAll, describe, expect, it } from "vitest";
import { officeBlock, twoStoreyHouse, watchtower } from "../levels";
import { emptyInput } from "./input";
import type { LevelData } from "./level";
import { eulerDegrees, type Piece } from "./piece";
import { Sim, TICK_RATE } from "./sim";

beforeAll(async () => {
  await RAPIER.init();
});

const STAIR_KINDS = new Set(["step", "walkway", "landing"]);

/** Put every stair piece straight into its slot and let it snap. */
function buildStairs(sim: Sim, level: LevelData): void {
  const used = new Set<Piece>();
  for (const slot of level.slots) {
    if (!STAIR_KINDS.has(slot.kind)) continue;
    const piece = [...sim.pieces.values()].find((p) => p.def.kind === slot.kind && !used.has(p))!;
    used.add(piece);
    const [x, y, z] = slot.position;
    piece.body.setTranslation({ x, y, z }, true);
    piece.body.setRotation(eulerDegrees(slot.rotation), true);
    for (let i = 0; i < 30 && piece.state === "loose"; i++) sim.step();
    expect(piece.slotId, `${piece.def.id} should snap into ${slot.id}`).toBe(slot.id);
  }
  for (let i = 0; i < TICK_RATE; i++) sim.step();
}

/** Stand a player at a spot facing a way, walk forward for a while, and say how high their feet got. */
function climb(sim: Sim, start: [number, number, number], yaw: number, seconds: number): number {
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

function built(level: LevelData): Sim {
  const sim = new Sim(level);
  buildStairs(sim, level);
  return sim;
}

describe("stairs", () => {
  it("Two-Storey House: the built staircase goes up the front to the upper floor", () => {
    // Climbs towards -x (yaw π/2), at z 3.1, from x 5.8 to the landing in front of the upstairs door.
    expect(climb(built(twoStoreyHouse), [6.6, 0, 3.1], Math.PI / 2, 8)).toBeGreaterThan(3.05 - 0.2);
  });

  it("Watchtower: the first built flight goes up from the ground to the first walkway", () => {
    expect(climb(built(watchtower), [-2.8, 0, 7.6], 0, 8)).toBeGreaterThan(3.0 - 0.2);
  });

  it("Watchtower: the top built flight goes from the second landing to the lookout", () => {
    // Third flight: third lane, running -z from 5.6 m to 8.2 m, starting on the landing it shares.
    expect(climb(built(watchtower), [-5.2, 5.85, 2.6], 0, 8)).toBeGreaterThan(8.2 - 0.2);
  });

  it("Office Block: the scaffold goes from the ground to the roof", () => {
    const sim = new Sim(officeBlock);
    expect(climb(sim, [-5.55, 0, 10], 0, 8)).toBeGreaterThan(3.4 - 0.2);
    // Second flight: second lane, running +z (yaw π) from 3.4 m to 6.5 m.
    const up = new Sim(officeBlock);
    expect(climb(up, [-6.75, 3.65, -2.7], Math.PI, 8)).toBeGreaterThan(6.5 - 0.2);
  });
});

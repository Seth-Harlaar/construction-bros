import RAPIER from "@dimforge/rapier3d-compat";
import * as THREE from "three";
import { beforeAll, describe, expect, it } from "vitest";
import { emptyInput } from "./input";
import type { LevelData, WeightClass } from "./level";
import { Sim, TICK_RATE, type SimPlayer } from "./sim";

beforeAll(async () => {
  await RAPIER.init();
});

/** The bar's lowest point counts as carried clear of the ground above this (m)... */
const CLEAR = 0.08;
/** ...and as still resting or dragging below this. */
const RESTING = 0.04;

function run(sim: Sim, seconds: number): void {
  for (let i = 0; i < Math.round(seconds * TICK_RATE); i++) sim.step();
}

/** A long bar lying on the ground, out of the way until the players are ready. */
function barLevel(weight: WeightClass): LevelData {
  return {
    name: "bar",
    ghosts: false,
    kinds: { bar: { size: [2.6, 0.3, 0.3], weight, color: "#888" } },
    pieces: [{ id: "bar", label: "B", kind: "bar", position: [0, 0.15, 20] }],
    slots: [],
  };
}

/** Players bend down side by side, the bar is put under their hands, they grab it with both hands. */
function bendAndGrab(weight: WeightClass, carriers: number): { sim: Sim; players: SimPlayer[] } {
  const sim = new Sim(barLevel(weight));
  const bar = sim.pieces.get("bar")!;
  const xs = [[0], [-0.55, 0.55], [-0.9, 0, 0.9]][carriers - 1];
  const players = xs.map((x, i) => sim.addPlayer(`p${i}`, new THREE.Vector3(x, 0, 0)));
  run(sim, 1);

  const reach = { ...emptyInput(), pitch: -1.2, grabLeft: true, grabRight: true };
  for (const player of players) sim.setInput(player.id, reach);
  run(sim, 1.5);

  const hands = players.flatMap((p) => [p.ragdoll.handPosition("left"), p.ragdoll.handPosition("right")]);
  const z = hands.reduce((sum, h) => sum + h.z, 0) / hands.length;
  bar.body.setTranslation({ x: 0, y: 0.15, z }, true);
  for (const player of players) {
    for (const side of ["left", "right"] as const) {
      const hand = player.ragdoll.handPosition(side);
      sim.grab(player, side, bar, new THREE.Vector3(hand.x, 0.3, z));
    }
  }
  return { sim, players };
}

/** Lowest point of the bar: its lower end, accounting for tilt. */
function barBottom(sim: Sim): number {
  const bar = sim.pieces.get("bar")!;
  const r = bar.body.rotation();
  const q = new THREE.Quaternion(r.x, r.y, r.z, r.w);
  let lowest = Infinity;
  for (const x of [-1.3, 1.3]) for (const y of [-0.15, 0.15]) for (const z of [-0.15, 0.15]) {
    lowest = Math.min(lowest, new THREE.Vector3(x, y, z).applyQuaternion(q).add(bar.position()).y);
  }
  return lowest;
}

/**
 * How far the bar's lowest point is off the ground once the carriers have stood up holding it, averaged
 * over two seconds since wobbling carriers make it bob.
 */
function liftHeight(weight: WeightClass, carriers: number): number {
  const { sim, players } = bendAndGrab(weight, carriers);
  const lift = { ...emptyInput(), pitch: 0, grabLeft: true, grabRight: true };
  for (const player of players) sim.setInput(player.id, lift);
  run(sim, 2);
  let total = 0;
  const ticks = 2 * TICK_RATE;
  for (let i = 0; i < ticks; i++) {
    sim.step();
    total += barBottom(sim);
  }
  return total / ticks;
}

describe("carrying with hands", () => {
  it("hands stay stuck to the grabbed point while carrying", () => {
    const { sim, players } = bendAndGrab("light", 1);
    const [player] = players;
    sim.setInput(player.id, { ...emptyInput(), pitch: 0, grabLeft: true, grabRight: true, moveZ: 1 });
    run(sim, 4);
    expect(sim.heldBy(player).map((p) => p.id)).toEqual(["bar"]);
    expect(sim.carriers().get(sim.pieces.get("bar")!)).toBe(2);
    expect(sim.pieces.get("bar")!.position().z).toBeLessThan(-3);
  });

  it("one player can lift a light piece", () => {
    expect(liftHeight("light", 1)).toBeGreaterThan(CLEAR);
  });

  it("a medium piece needs two players", () => {
    expect(liftHeight("medium", 1)).toBeLessThan(RESTING);
    expect(liftHeight("medium", 2)).toBeGreaterThan(CLEAR);
  });

  it("a heavy piece needs three players", () => {
    expect(liftHeight("heavy", 2)).toBeLessThan(RESTING);
    expect(liftHeight("heavy", 3)).toBeGreaterThan(CLEAR);
  });

  it("lets go when the buttons are released", () => {
    const { sim, players } = bendAndGrab("light", 1);
    const [player] = players;
    sim.setInput(player.id, { ...emptyInput(), pitch: 0, grabLeft: true, grabRight: true });
    run(sim, 1.5);
    sim.setInput(player.id, { ...emptyInput(), pitch: 0 });
    run(sim, 2);
    expect(sim.heldBy(player)).toEqual([]);
    expect(sim.pieces.get("bar")!.position().y).toBeLessThan(0.26);
  });
});

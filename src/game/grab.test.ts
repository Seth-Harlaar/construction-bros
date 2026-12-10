import RAPIER from "@dimforge/rapier3d-compat";
import * as THREE from "three";
import { beforeAll, describe, expect, it } from "vitest";
import { emptyInput } from "./input";
import type { LevelData, WeightClass } from "./level";
import { Sim, TICK_RATE } from "./sim";

beforeAll(async () => {
  await RAPIER.init();
});

/** A long bar in front of up to three players standing side by side. */
function barLevel(weight: WeightClass): LevelData {
  return {
    name: "bar",
    ghosts: false,
    kinds: { bar: { size: [2.4, 0.3, 0.3], weight, color: "#888" } },
    pieces: [{ id: "bar", label: "B", kind: "bar", position: [0, 0.15, -1.5] }],
    slots: [],
  };
}

/** Height the bar reaches after `carriers` players grab it and hold it up for three seconds. */
function liftHeight(weight: WeightClass, carriers: number): number {
  const sim = new Sim(barLevel(weight));
  const bar = sim.pieces.get("bar")!;
  // Grip points spread evenly so the bar hangs level.
  const xs = [[0], [-0.8, 0.8], [-0.8, 0, 0.8]][carriers - 1];
  const players = xs.map((x, i) => sim.addPlayer(`p${i}`, new THREE.Vector3(x, 0, 0)));
  for (let i = 0; i < TICK_RATE / 2; i++) sim.step();

  players.forEach((player, i) => {
    sim.setInput(player.id, { ...emptyInput(), grab: true });
    sim.grab(player, bar, new THREE.Vector3(xs[i], 0.3, -1.5));
  });
  for (let i = 0; i < TICK_RATE * 3; i++) sim.step();
  return bar.position().y;
}

describe("carrying", () => {
  it("one player can lift a light piece", () => {
    expect(liftHeight("light", 1)).toBeGreaterThan(0.9);
  });

  it("a medium piece needs two players", () => {
    expect(liftHeight("medium", 1)).toBeLessThan(0.6);
    expect(liftHeight("medium", 2)).toBeGreaterThan(0.9);
  });

  it("a heavy piece needs three players", () => {
    expect(liftHeight("heavy", 2)).toBeLessThan(0.6);
    expect(liftHeight("heavy", 3)).toBeGreaterThan(0.9);
  });

  it("drops the piece when the player lets go", () => {
    const sim = new Sim(barLevel("light"));
    const bar = sim.pieces.get("bar")!;
    const player = sim.addPlayer("p", new THREE.Vector3(0, 0, 0));
    sim.setInput("p", { ...emptyInput(), grab: true });
    sim.grab(player, bar, new THREE.Vector3(0, 0.3, -1.5));
    for (let i = 0; i < TICK_RATE; i++) sim.step();
    sim.setInput("p", emptyInput());
    for (let i = 0; i < TICK_RATE * 2; i++) sim.step();
    expect(player.grip).toBeNull();
    expect(bar.position().y).toBeLessThan(0.3);
  });
});

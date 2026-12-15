import RAPIER from "@dimforge/rapier3d-compat";
import { beforeAll, describe, expect, it } from "vitest";
import type { LevelData } from "./level";
import { formatClock } from "../ui/hud";
import { Sim, TICK_RATE } from "./sim";

const EMPTY_LEVEL: LevelData = { name: "empty", ghosts: false, kinds: {}, pieces: [], slots: [] };

beforeAll(async () => {
  await RAPIER.init();
});

describe("round timer", () => {
  it("has no clock without a time limit", () => {
    const sim = new Sim(EMPTY_LEVEL);
    for (let i = 0; i < TICK_RATE; i++) sim.step();
    expect(sim.timeLeft()).toBeNull();
    expect(sim.timeUp).toBe(false);
  });

  it("counts down and then stops the round", () => {
    const sim = new Sim(EMPTY_LEVEL, { timeLimit: 2 });
    expect(sim.timeLeft()).toBe(2);
    for (let i = 0; i < TICK_RATE; i++) sim.step();
    expect(sim.timeLeft()).toBeCloseTo(1, 5);
    expect(sim.timeUp).toBe(false);
    for (let i = 0; i < TICK_RATE * 2; i++) sim.step();
    expect(sim.timeLeft()).toBe(0);
    expect(sim.timeUp).toBe(true);
    expect(sim.tick).toBe(TICK_RATE * 2);
  });
});

describe("clock", () => {
  it("reads minutes and seconds, rounding up", () => {
    expect(formatClock(900)).toBe("15:00");
    expect(formatClock(61.2)).toBe("1:02");
    expect(formatClock(0.01)).toBe("0:01");
    expect(formatClock(0)).toBe("0:00");
  });
});

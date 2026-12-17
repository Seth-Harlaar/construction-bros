import RAPIER from "@dimforge/rapier3d-compat";
import * as THREE from "three";
import { beforeAll, describe, expect, it } from "vitest";
import { emptyInput, type PlayerInput } from "../game/input";
import type { LevelData } from "../game/level";
import { Sim, TICK_RATE } from "../game/sim";
import { Predictor } from "./prediction";
import { SNAPSHOT_EVERY_TICKS, takeSnapshot, type Snapshot } from "./snapshot";

beforeAll(async () => {
  await RAPIER.init();
});

/** 100 ms each way. */
const DELAY_TICKS = 6;
const JOINER = "p1";

const LEVEL: LevelData = {
  name: "bar",
  ghosts: false,
  kinds: { bar: { size: [1.4, 0.2, 0.2], weight: "light", color: "#888" } },
  pieces: [{ id: "bar", label: "B", kind: "bar", position: [6, 0.1, 6] }],
  slots: [],
};

/** A host and a joiner, each with their own Sim, talking through a delayed pipe. */
function pair() {
  const host = new Sim(LEVEL);
  const joiner = new Sim(LEVEL);
  for (const sim of [host, joiner]) {
    sim.addPlayer("p0", new THREE.Vector3(-3, 0, 0));
    sim.addPlayer(JOINER, new THREE.Vector3(0, 0, 0));
  }
  const predictor = new Predictor(joiner, JOINER);
  const toHost: { at: number; input: PlayerInput; pose: number[] }[] = [];
  const toJoiner: { at: number; snapshot: Snapshot }[] = [];
  let tick = 0;
  let input = emptyInput();

  const step = () => {
    // Joiner: newest snapshot that has arrived, then their own tick.
    while (toJoiner.length && toJoiner[0].at <= tick) {
      const { snapshot } = toJoiner.shift()!;
      predictor.setSnapshots(snapshot, snapshot, 1);
    }
    joiner.setInput(JOINER, input);
    predictor.tick();
    toHost.push({ at: tick + DELAY_TICKS, input, pose: joiner.players.get(JOINER)!.ragdoll.readPose() });

    // Host: apply what has arrived, step, and send a snapshot every few ticks.
    while (toHost.length && toHost[0].at <= tick) {
      const message = toHost.shift()!;
      host.setInput(JOINER, message.input);
      host.players.get(JOINER)!.remotePose = message.pose;
    }
    host.step();
    if (tick % SNAPSHOT_EVERY_TICKS === 0) {
      toJoiner.push({ at: tick + DELAY_TICKS, snapshot: JSON.parse(JSON.stringify(takeSnapshot(host, 1))) });
    }
    tick++;
  };
  const run = (seconds: number) => {
    for (let i = 0; i < seconds * TICK_RATE; i++) step();
  };
  const setInput = (next: Partial<PlayerInput>) => (input = { ...emptyInput(), ...next });
  const pelvis = (sim: Sim) => {
    const p = sim.players.get(JOINER)!.ragdoll.part("pelvis").body.translation();
    return new THREE.Vector3(p.x, p.y, p.z);
  };
  return { host, joiner, run, setInput, pelvis };
}

describe("client-side prediction", () => {
  it("moves the joiner's own body straight away, before the host has heard about it", () => {
    const { joiner, run, setInput, pelvis } = pair();
    run(1);
    const start = pelvis(joiner);
    setInput({ moveZ: 1 });
    // Less than the round trip (200 ms): nothing from the host could have moved it yet.
    run(0.15);
    // Yaw 0 faces -Z.
    expect(start.z - pelvis(joiner).z).toBeGreaterThan(0.03);
  });

  it("has the host's copy follow the joiner, upright, a little behind", () => {
    const { host, joiner, run, setInput, pelvis } = pair();
    run(1);
    setInput({ moveZ: 1, run: true });
    run(3);
    const ours = pelvis(joiner);
    const theirs = pelvis(host);
    expect(ours.z).toBeLessThan(-4);
    // About 100 ms behind at running speed, plus the time to catch up.
    expect(ours.distanceTo(theirs)).toBeLessThan(0.8);
    expect(theirs.y).toBeGreaterThan(0.45);

    setInput({});
    run(1.5);
    expect(pelvis(joiner).distanceTo(pelvis(host))).toBeLessThan(0.15);
  });

  it("keeps other players where the host has them", () => {
    const { host, joiner, run } = pair();
    host.players.get("p0")!.input = { ...emptyInput(), moveX: 1 };
    run(2);
    const p = (sim: Sim) => sim.players.get("p0")!.ragdoll.feet();
    expect(p(host).x).toBeGreaterThan(-2.5);
    // The joiner sees them a snapshot or so behind.
    expect(p(joiner).distanceTo(p(host))).toBeLessThan(0.4);
  });

  it("lets the joiner carry a piece without it lagging behind their hands", () => {
    const { host, joiner, run, setInput, pelvis } = pair();
    run(1);
    setInput({ pitch: -1.2, grabLeft: true, grabRight: true });
    run(1.5);

    // Put the bar under the joiner's hands (on the host; it reaches the joiner in a snapshot), and grab.
    const ragdoll = (sim: Sim) => sim.players.get(JOINER)!.ragdoll;
    const hands = ["left", "right"].map((side) => ragdoll(host).handPosition(side as "left" | "right"));
    const z = (hands[0].z + hands[1].z) / 2;
    host.pieces.get("bar")!.body.setTranslation({ x: pelvis(host).x, y: 0.1, z }, true);
    run(0.5);
    for (const sim of [host, joiner]) {
      const player = sim.players.get(JOINER)!;
      for (const side of ["left", "right"] as const) {
        const hand = player.ragdoll.handPosition(side);
        sim.grab(player, side, sim.pieces.get("bar")!, new THREE.Vector3(hand.x, 0.2, hand.z));
      }
    }

    // Stand up and walk off with it.
    setInput({ pitch: 0, moveZ: 1, grabLeft: true, grabRight: true });
    run(3);
    const bar = (sim: Sim) => sim.pieces.get("bar")!.position();
    expect(bar(host).distanceTo(new THREE.Vector3(pelvis(host).x, 0.1, z))).toBeGreaterThan(1.5);
    expect(bar(joiner).distanceTo(bar(host))).toBeLessThan(0.6);
    // Locally the bar is at the joiner's hands, not trailing behind them.
    const hand = ragdoll(joiner).handPosition("left");
    expect(bar(joiner).distanceTo(hand)).toBeLessThan(0.8);
    expect(host.heldBy(host.players.get(JOINER)!)).toHaveLength(1);
  });
});

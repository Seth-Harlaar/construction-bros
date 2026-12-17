import RAPIER from "@dimforge/rapier3d-compat";
import * as THREE from "three";
import { beforeAll, describe, expect, it } from "vitest";
import { emptyInput } from "../game/input";
import { Sim, TICK_RATE } from "../game/sim";
import { sandbox } from "../levels";
import { ClientSession } from "./client";
import { HOST_PLAYER_ID, HostSession } from "./host";
import { LoopbackRoom } from "./loopback";
import { normalizeRoomCode, randomRoomCode, type ClientMessage, type HostMessage, type RoomSettings } from "./protocol";
import { applySnapshot, SnapshotBuffer, takeSnapshot, type Snapshot } from "./snapshot";

beforeAll(async () => {
  await RAPIER.init();
});

const SETTINGS: RoomSettings = { levelId: "sandbox", timeLimit: 600, drawingSets: 1, maxCrew: 3 };

function room() {
  const loopback = new LoopbackRoom<HostMessage, ClientMessage>();
  const host = new HostSession(loopback, { name: "Hosty", character: "Worker_Male" }, { ...SETTINGS });
  const join = (name: string) => ClientSession.join(loopback.connect(), loopback.code, { name, character: "Chef_Hat" });
  return { loopback, host, join };
}

describe("room codes", () => {
  it("makes codes that read back the same", () => {
    for (let i = 0; i < 50; i++) {
      const code = randomRoomCode();
      expect(normalizeRoomCode(code)).toBe(code);
    }
  });

  it("tidies up typed codes and refuses junk", () => {
    expect(normalizeRoomCode(" k7qx ")).toBe("K7QX");
    expect(normalizeRoomCode("k7-qx")).toBe("K7QX");
    expect(normalizeRoomCode("K7Q")).toBeNull();
    expect(normalizeRoomCode("K0QX")).toBeNull();
  });
});

describe("lobby", () => {
  it("lets players in and tells everyone who's there", async () => {
    const { host, join } = room();
    const alice = await join("Alice");
    const bob = await join("Bob");
    expect(alice.id).not.toBe(bob.id);
    expect(host.players.map((p) => p.name)).toEqual(["Hosty", "Alice", "Bob"]);
    expect(alice.players.map((p) => p.name)).toEqual(["Hosty", "Alice", "Bob"]);
    expect(alice.settings).toEqual(SETTINGS);
  });

  it("turns people away when the crew is full", async () => {
    const { join } = room();
    await join("Alice");
    await join("Bob");
    await expect(join("Carol")).rejects.toThrow(/full/);
  });

  it("turns people away once the game has started", async () => {
    const { host, join } = room();
    host.start();
    await expect(join("Late")).rejects.toThrow(/started/);
  });

  it("drops players who leave and tells the rest", async () => {
    const { host, join } = room();
    const alice = await join("Alice");
    const bob = await join("Bob");
    alice.leave();
    expect(host.players.map((p) => p.name)).toEqual(["Hosty", "Bob"]);
    expect(bob.players.map((p) => p.name)).toEqual(["Hosty", "Bob"]);
  });

  it("tells joiners when the host goes", async () => {
    const { host, join } = room();
    const alice = await join("Alice");
    let closed = false;
    alice.onClosed = () => (closed = true);
    host.close();
    expect(closed).toBe(true);
  });

  it("passes on settings changes", async () => {
    const { host, join } = room();
    const alice = await join("Alice");
    host.updateSettings({ ...SETTINGS, timeLimit: null });
    expect(alice.settings?.timeLimit).toBeNull();
  });

  it("starts rounds for everyone, takes their inputs, and goes back to the lobby", async () => {
    const { host, join } = room();
    const alice = await join("Alice");
    let started = 0;
    alice.onStart = (start) => (started = start.round);
    const round = host.start();
    expect(started).toBe(round);
    expect(alice.phase).toBe("playing");

    alice.sendInput({ ...emptyInput(), moveZ: 1 }, []);
    expect(host.inputs.get(alice.id)?.moveZ).toBe(1);

    host.backToLobby();
    expect(alice.phase).toBe("lobby");
  });
});

describe("snapshots", () => {
  it("copies the host's world onto a joiner's", () => {
    const host = new Sim(sandbox);
    const client = new Sim(sandbox);
    for (const sim of [host, client]) {
      sim.addPlayer(HOST_PLAYER_ID, new THREE.Vector3(0, 0, 6));
      sim.addPlayer("p1", new THREE.Vector3(2, 0, 6));
    }
    host.setInput("p1", { ...emptyInput(), moveZ: 1 });
    // Knock a piece about so it isn't where it started.
    host.pieces.get("C1")!.body.setLinvel({ x: 3, y: 4, z: 0 }, true);
    for (let i = 0; i < TICK_RATE; i++) host.step();

    const snapshot = JSON.parse(JSON.stringify(takeSnapshot(host, 1))) as Snapshot;
    applySnapshot(client, snapshot, snapshot, 1);

    expect(client.tick).toBe(host.tick);
    const crate = (sim: Sim) => sim.pieces.get("C1")!.position();
    expect(crate(client).distanceTo(crate(host))).toBeLessThan(0.01);
    const feet = (sim: Sim) => sim.players.get("p1")!.ragdoll.feet();
    expect(feet(client).distanceTo(feet(host))).toBeLessThan(0.01);
  });

  it("brings piece states across and flashes when they change", () => {
    const host = new Sim(sandbox);
    const client = new Sim(sandbox);
    const slot = host.slots.get("floor")!;
    const floor = host.pieces.get("F1")!;
    floor.body.setTranslation({ x: slot.position[0], y: slot.position[1] + 0.05, z: slot.position[2] }, true);
    for (let i = 0; i < TICK_RATE; i++) host.step();
    expect(floor.state).toBe("snapped");

    const snapshot = takeSnapshot(host, 1);
    applySnapshot(client, snapshot, snapshot, 1);
    expect(client.pieces.get("F1")!.state).toBe("snapped");
    expect(client.pieceInSlot("floor")?.id).toBe("F1");
    expect(client.drainEvents()).toEqual([{ type: "snap", pieceId: "F1", slotId: "floor" }]);
  });

  it("removes players who are no longer in the host's game", () => {
    const host = new Sim(sandbox);
    const client = new Sim(sandbox);
    host.addPlayer(HOST_PLAYER_ID, new THREE.Vector3(0, 0, 6));
    client.addPlayer(HOST_PLAYER_ID, new THREE.Vector3(0, 0, 6));
    client.addPlayer("p1", new THREE.Vector3(2, 0, 6));
    const snapshot = takeSnapshot(host, 1);
    applySnapshot(client, snapshot, snapshot, 1);
    expect([...client.players.keys()]).toEqual([HOST_PLAYER_ID]);
  });

  it("blends between the snapshots either side of a moment just in the past", () => {
    const buffer = new SnapshotBuffer();
    const snap = (tick: number) => ({ type: "snapshot", round: 1, tick, players: [], pieces: [] }) as Snapshot;
    expect(buffer.sample(0)).toBeNull();
    // Snapshots 3 ticks (50 ms) apart, arriving on time.
    for (let i = 0; i <= 10; i++) buffer.push(snap(i * 3), 1000 + i * 50);
    // 100 ms behind the newest (tick 30, at 1500 ms) is tick 24.
    const at = buffer.sample(1500)!;
    expect(at.b.tick).toBe(24);
    expect(at.t).toBeCloseTo(1, 5);
    const between = buffer.sample(1525)!;
    expect(between.a.tick).toBe(24);
    expect(between.b.tick).toBe(27);
    expect(between.t).toBeCloseTo(0.5, 5);
    // Out-of-order arrivals are ignored.
    buffer.push(snap(6), 1530);
    expect(buffer.sample(1525)!.a.tick).toBe(24);
  });
});

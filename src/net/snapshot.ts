import type RAPIER from "@dimforge/rapier3d-compat";
import * as THREE from "three";
import type { PieceState } from "../game/piece";
import { DT, type Sim, type SimEvent } from "../game/sim";

/*
 * The host sends a snapshot of everything that moves about 20 times a second. Joiners never step their
 * own physics: they keep a copy of the Sim and pose its bodies between the two snapshots either side of
 * a moment slightly in the past, so motion stays smooth even though snapshots arrive in lumps.
 */

/** Host ticks between snapshots: 60 Hz / 3 = 20 snapshots a second. */
export const SNAPSHOT_EVERY_TICKS = 3;
/** Joiners draw this far behind the newest snapshot, so there's nearly always one either side to blend. */
const INTERPOLATION_DELAY = 0.1;
/** If the clock estimate is off by more than this, jump to the new one instead of easing towards it. */
const CLOCK_RESYNC = 0.25;
/** How quickly the clock estimate follows each new snapshot. */
const CLOCK_SMOOTHING = 0.05;
/** Snapshots kept for blending, in seconds of game time. */
const BUFFER_SECONDS = 1;

/** Position xyz then rotation xyzw. */
type Pose = number[];

const STATE_CODES: PieceState[] = ["loose", "snapped", "locked"];

export interface PlayerSnapshot {
  id: string;
  /** Index of the piece under the player's crosshair (within reach), or -1. */
  aim: number;
  /** Indices of pieces the player is holding. */
  held: number[];
  /** One pose per ragdoll part, in the ragdoll's part order, flattened. */
  parts: number[];
}

export interface PieceSnapshot {
  /** Index into STATE_CODES. */
  state: number;
  /** Index of the slot it's in, or -1. */
  slot: number;
  progress: number;
  pose: Pose;
}

export interface Snapshot {
  type: "snapshot";
  /** Which round this belongs to, so a late snapshot from before a restart is ignored. */
  round: number;
  tick: number;
  players: PlayerSnapshot[];
  /** Every piece, in level order. */
  pieces: PieceSnapshot[];
}

const round3 = (n: number) => Math.round(n * 1000) / 1000;
const round4 = (n: number) => Math.round(n * 10000) / 10000;

function readPose(body: RAPIER.RigidBody, out: number[]): void {
  const p = body.translation();
  const q = body.rotation();
  out.push(round3(p.x), round3(p.y), round3(p.z), round4(q.x), round4(q.y), round4(q.z), round4(q.w));
}

/** Capture the host's Sim. */
export function takeSnapshot(sim: Sim, round: number): Snapshot {
  const pieces = [...sim.pieces.values()];
  const slotIds = [...sim.slots.keys()];
  return {
    type: "snapshot",
    round,
    tick: sim.tick,
    players: [...sim.players.values()].map((player) => {
      const parts: number[] = [];
      for (const part of player.ragdoll.parts.values()) readPose(part.body, parts);
      return {
        id: player.id,
        aim: player.aim ? pieces.indexOf(player.aim.piece) : -1,
        held: sim.heldBy(player).map((piece) => pieces.indexOf(piece)),
        parts,
      };
    }),
    pieces: pieces.map((piece) => {
      const pose: number[] = [];
      readPose(piece.body, pose);
      return {
        state: STATE_CODES.indexOf(piece.state),
        slot: piece.slotId ? slotIds.indexOf(piece.slotId) : -1,
        progress: round3(piece.progress),
        pose,
      };
    }),
  };
}

const posA = new THREE.Vector3();
const posB = new THREE.Vector3();
const rotA = new THREE.Quaternion();
const rotB = new THREE.Quaternion();

/** The pose t of the way from a to b, read from flattened arrays at an offset. */
export function blendPose(
  a: number[],
  b: number[],
  offset: number,
  t: number,
  out = { position: new THREE.Vector3(), rotation: new THREE.Quaternion() },
): { position: THREE.Vector3; rotation: THREE.Quaternion } {
  out.position.copy(posA.fromArray(a, offset).lerp(posB.fromArray(b, offset), t));
  out.rotation.copy(rotA.fromArray(a, offset + 3).slerp(rotB.fromArray(b, offset + 3), t));
  return out;
}

const blended = { position: new THREE.Vector3(), rotation: new THREE.Quaternion() };

function placeBody(body: RAPIER.RigidBody, a: number[], b: number[], offset: number, t: number): void {
  blendPose(a, b, offset, t, blended);
  body.setTranslation(blended.position, false);
  body.setRotation(blended.rotation, false);
}

/**
 * Copy everything that isn't motion from a snapshot into a joiner's Sim: who holds and aims at what,
 * piece states and the clock. Changes to piece states are recorded as Sim events, so snaps and locks
 * flash just like on the host. Players the host no longer has are removed.
 */
export function applySnapshotState(sim: Sim, b: Snapshot): void {
  const pieces = [...sim.pieces.values()];
  const slotIds = [...sim.slots.keys()];
  sim.tick = b.tick;

  b.pieces.forEach((snap, i) => {
    const piece = pieces[i];
    if (!piece) return;
    const state = STATE_CODES[snap.state];
    const slotId = snap.slot >= 0 ? slotIds[snap.slot] : null;
    const event = stateChange(piece.id, piece.state, state, piece.slotId ?? slotId);
    if (event) sim.pushEvent(event);
    piece.state = state;
    piece.slotId = slotId;
    piece.progress = snap.progress;
  });

  const present = new Set<string>();
  for (const snap of b.players) {
    const player = sim.players.get(snap.id);
    if (!player) continue;
    present.add(snap.id);
    const aimed = snap.aim >= 0 ? pieces[snap.aim] : undefined;
    player.aim = aimed ? { piece: aimed, point: aimed.position() } : null;
    player.mirroredHeld = snap.held.map((i) => pieces[i]).filter((p) => p !== undefined);
  }
  for (const id of [...sim.players.keys()]) if (!present.has(id)) sim.removePlayer(id);
}

/** A player's part poses in a snapshot pair (falling back to b if they weren't in a). */
export function playerParts(a: Snapshot, b: Snapshot, id: string): { from: number[]; to: number[] } | null {
  const to = b.players.find((p) => p.id === id)?.parts;
  if (!to) return null;
  return { from: a.players.find((p) => p.id === id)?.parts ?? to, to };
}

/**
 * Pose a Sim exactly as the host had it, t of the way from snapshot a to b (the same snapshot twice is
 * fine), state included. Joiners use Predictor instead, which leaves their own body to their own physics.
 */
export function applySnapshot(sim: Sim, a: Snapshot, b: Snapshot, t: number): void {
  const pieces = [...sim.pieces.values()];
  b.pieces.forEach((snap, i) => {
    if (pieces[i]) placeBody(pieces[i].body, a.pieces[i]?.pose ?? snap.pose, snap.pose, 0, t);
  });
  for (const player of sim.players.values()) {
    const parts = playerParts(a, b, player.id);
    if (!parts) continue;
    let offset = 0;
    for (const part of player.ragdoll.parts.values()) {
      placeBody(part.body, parts.from, parts.to, offset, t);
      offset += 7;
    }
  }
  applySnapshotState(sim, b);
}

function stateChange(pieceId: string, before: PieceState, after: PieceState, slotId: string | null): SimEvent | null {
  if (before === after || !slotId) return null;
  if (before === "loose") return { type: "snap", pieceId, slotId };
  if (after === "loose") return { type: "unsnap", pieceId, slotId };
  return { type: after === "locked" ? "lock" : "unlock", pieceId, slotId };
}

interface Buffered {
  snapshot: Snapshot;
  /** Host game time of the snapshot, in seconds. */
  time: number;
}

/**
 * Snapshots as they arrive, and which two to blend between right now. Works out how the host's clock
 * lines up with ours from the snapshots themselves, smoothing over network jitter.
 */
export class SnapshotBuffer {
  private readonly snapshots: Buffered[] = [];
  /** Our clock minus the host's game clock, in seconds. */
  private offset: number | null = null;

  /** Add a snapshot received at nowMs (performance.now()). Out-of-date ones are dropped. */
  push(snapshot: Snapshot, nowMs: number): void {
    const time = snapshot.tick * DT;
    const latest = this.snapshots[this.snapshots.length - 1];
    if (latest && time <= latest.time) return;
    this.snapshots.push({ snapshot, time });
    while (this.snapshots.length > 2 && this.snapshots[0].time < time - BUFFER_SECONDS) this.snapshots.shift();

    const offset = nowMs / 1000 - time;
    if (this.offset === null || Math.abs(offset - this.offset) > CLOCK_RESYNC) this.offset = offset;
    else this.offset += (offset - this.offset) * CLOCK_SMOOTHING;
  }

  /** The two snapshots to blend at nowMs and how far between them, or null before the first arrives. */
  sample(nowMs: number): { a: Snapshot; b: Snapshot; t: number } | null {
    if (this.offset === null || !this.snapshots.length) return null;
    const time = nowMs / 1000 - this.offset - INTERPOLATION_DELAY;
    const list = this.snapshots;
    if (time <= list[0].time) return { a: list[0].snapshot, b: list[0].snapshot, t: 1 };
    for (let i = 1; i < list.length; i++) {
      const a = list[i - 1];
      const b = list[i];
      if (time <= b.time) return { a: a.snapshot, b: b.snapshot, t: (time - a.time) / (b.time - a.time) };
    }
    // Ran past the newest one (a late or lost snapshot): hold there until more arrive.
    const last = list[list.length - 1].snapshot;
    return { a: last, b: last, t: 1 };
  }
}

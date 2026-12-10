import RAPIER from "@dimforge/rapier3d-compat";
import * as THREE from "three";
import { GRIP_REACH, Grip, HELD_ANGULAR_DAMPING } from "../physics/grab";
import { PlayerBody } from "../physics/player";
import { cameraPose, lookDirection } from "./camera";
import { emptyInput, type PlayerInput } from "./input";
import type { LevelData, SlotDef } from "./level";
import { LOOSE_ANGULAR_DAMPING, Piece } from "./piece";
import { findSnapSlot, knockedOut, slotTransform } from "./snapping";

export const TICK_RATE = 60;
export const DT = 1 / TICK_RATE;

const CHEST_HEIGHT = 1.2;
/** How far the aim ray looks from the camera. Hits still have to be within GRIP_REACH of the player. */
const AIM_RAY_LENGTH = 15;
/** Seconds of hammering for one player to lock a snapped piece. More players hammer faster. */
export const LOCK_SECONDS = 5;
/** Seconds of prying for one player to unlock a locked piece. */
export const UNLOCK_SECONDS = 8;
/** After the last carrier lets go, a piece keeps checking for a slot while it settles. */
const SNAP_WINDOW_TICKS = TICK_RATE;

/** Things that happened during a tick, for sounds and effects (and later, for sending to clients). */
export interface SimEvent {
  type: "snap" | "unsnap" | "lock" | "unlock";
  pieceId: string;
  slotId: string;
}

export interface Aim {
  piece: Piece;
  point: THREE.Vector3;
}

export interface SimPlayer {
  id: string;
  body: PlayerBody;
  input: PlayerInput;
  /** The piece under the crosshair, if it is within reach. */
  aim: Aim | null;
  grip: Grip | null;
  wasGrabbing: boolean;
  /** Set when this player finishes locking or unlocking, so holding E doesn't immediately undo it. */
  interactSpent: boolean;
}

/**
 * The authoritative game state. Only the host runs this; clients will render snapshots of it.
 * Keep rendering out of here so it could later run headless.
 */
export class Sim {
  readonly world: RAPIER.World;
  readonly players = new Map<string, SimPlayer>();
  readonly pieces = new Map<string, Piece>();
  readonly slots = new Map<string, SlotDef>();
  private readonly pieceByCollider = new Map<number, Piece>();
  private events: SimEvent[] = [];
  tick = 0;

  constructor(readonly level: LevelData) {
    this.world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
    this.world.timestep = DT;

    // Ground: a big flat slab with its top surface at y = 0.
    const ground = this.world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(0, -0.5, 0));
    this.world.createCollider(RAPIER.ColliderDesc.cuboid(50, 0.5, 50).setFriction(0.9), ground);

    for (const def of level.pieces) {
      const kind = level.kinds[def.kind];
      if (!kind) throw new Error(`Piece ${def.id} has unknown kind "${def.kind}"`);
      const piece = new Piece(this.world, def, kind);
      this.pieces.set(piece.id, piece);
      this.pieceByCollider.set(piece.collider.handle, piece);
    }
    for (const slot of level.slots) this.slots.set(slot.id, slot);
  }

  addPlayer(id: string, spawn: THREE.Vector3): SimPlayer {
    const player: SimPlayer = {
      id,
      body: new PlayerBody(this.world, spawn),
      input: emptyInput(),
      aim: null,
      grip: null,
      wasGrabbing: false,
      interactSpent: false,
    };
    this.players.set(id, player);
    return player;
  }

  setInput(id: string, input: PlayerInput): void {
    const player = this.players.get(id);
    if (player) player.input = input;
  }

  pieceForCollider(collider: RAPIER.Collider): Piece | undefined {
    return this.pieceByCollider.get(collider.handle);
  }

  /** The piece filling a slot, if any. */
  pieceInSlot(slotId: string): Piece | undefined {
    for (const piece of this.pieces.values()) if (piece.slotId === slotId) return piece;
    return undefined;
  }

  /** Number of players holding each piece. */
  carriers(): Map<Piece, number> {
    const counts = new Map<Piece, number>();
    for (const player of this.players.values()) {
      if (player.grip) counts.set(player.grip.piece, (counts.get(player.grip.piece) ?? 0) + 1);
    }
    return counts;
  }

  step(): void {
    for (const player of this.players.values()) {
      const { input } = player;
      player.aim = this.aimFor(player);

      if (input.grab && !player.wasGrabbing && !player.grip) this.tryGrab(player);
      else if (!input.grab && player.grip) this.release(player);
      player.wasGrabbing = input.grab;

      const held = player.grip?.piece.collider;
      player.body.move(input, DT, held && ((c) => c.handle === held.handle));
    }

    const carriers = this.carriers();
    for (const player of this.players.values()) {
      const grip = player.grip;
      if (!grip) continue;
      const target = chest(player).addScaledVector(lookDirection(player.input.yaw, player.input.pitch), grip.holdDistance);
      if (!grip.apply(target, carriers.get(grip.piece)!, player.input.rotate, DT)) this.release(player);
    }

    this.updateLocking();
    this.world.step();
    this.updateSnapping(carriers);
    this.tick++;
  }

  /** Slots filled, and the completion score: locked pieces count fully, snapped ones half. */
  progressSummary(): { total: number; snapped: number; locked: number; completion: number } {
    let snapped = 0;
    let locked = 0;
    for (const piece of this.pieces.values()) {
      if (piece.state === "snapped") snapped++;
      else if (piece.state === "locked") locked++;
    }
    const total = this.slots.size;
    return { total, snapped, locked, completion: total ? (locked + snapped / 2) / total : 0 };
  }

  /** Events since the last call. */
  drainEvents(): SimEvent[] {
    const events = this.events;
    this.events = [];
    return events;
  }

  /** Players holding E on a snapped piece hammer it locked; on a locked piece they pry it loose. */
  private updateLocking(): void {
    const workers = new Map<Piece, SimPlayer[]>();
    for (const player of this.players.values()) {
      if (!player.input.interact) player.interactSpent = false;
      const piece = player.aim?.piece;
      if (!player.input.interact || player.interactSpent || !piece || piece.state === "loose") continue;
      workers.set(piece, [...(workers.get(piece) ?? []), player]);
    }
    for (const [piece, players] of workers) {
      const seconds = piece.state === "snapped" ? LOCK_SECONDS : UNLOCK_SECONDS;
      piece.progress += (players.length * DT) / seconds;
      if (piece.progress < 1) continue;
      if (piece.state === "snapped") this.lock(piece);
      else this.unlock(piece);
      for (const player of players) player.interactSpent = true;
    }
  }

  private lock(piece: Piece): void {
    const slot = this.slots.get(piece.slotId!)!;
    // Release anyone carrying it; locked pieces can't be held.
    for (const player of this.players.values()) if (player.grip?.piece === piece) player.grip = null;
    this.placeInSlot(piece, slot);
    piece.body.setBodyType(RAPIER.RigidBodyType.Fixed, true);
    piece.body.setAngularDamping(LOOSE_ANGULAR_DAMPING);
    piece.state = "locked";
    piece.progress = 0;
    this.events.push({ type: "lock", pieceId: piece.id, slotId: slot.id });
  }

  private unlock(piece: Piece): void {
    piece.body.setBodyType(RAPIER.RigidBodyType.Dynamic, true);
    piece.state = "snapped";
    piece.progress = 0;
    this.events.push({ type: "unlock", pieceId: piece.id, slotId: piece.slotId! });
  }

  private updateSnapping(carriers: Map<Piece, number>): void {
    const isFilled = (slotId: string) => !!this.pieceInSlot(slotId);
    for (const piece of this.pieces.values()) {
      const position = piece.position();
      const rotation = piece.rotation();

      if (piece.state === "snapped") {
        const slot = this.slots.get(piece.slotId!)!;
        if (knockedOut(position, rotation, slot)) {
          piece.state = "loose";
          piece.slotId = null;
          piece.progress = 0;
          this.events.push({ type: "unsnap", pieceId: piece.id, slotId: slot.id });
        }
        continue;
      }

      const settling = piece.releasedTick !== null && this.tick - piece.releasedTick <= SNAP_WINDOW_TICKS;
      if (piece.state !== "loose" || carriers.has(piece) || !settling) continue;
      const slot = findSnapSlot(piece.def.kind, position, rotation, this.slots.values(), isFilled);
      if (slot) this.snapInto(piece, slot);
    }
  }

  private placeInSlot(piece: Piece, slot: SlotDef): void {
    const { position, quaternion } = slotTransform(slot);
    const body = piece.body;
    body.setTranslation(position, true);
    body.setRotation(quaternion, true);
    body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    body.setAngvel({ x: 0, y: 0, z: 0 }, true);
  }

  private snapInto(piece: Piece, slot: SlotDef): void {
    this.placeInSlot(piece, slot);
    piece.state = "snapped";
    piece.progress = 0;
    piece.slotId = slot.id;
    piece.releasedTick = null;
    this.events.push({ type: "snap", pieceId: piece.id, slotId: slot.id });
  }

  private aimFor(player: SimPlayer): Aim | null {
    const { input } = player;
    const pose = cameraPose(player.body.feet(), input.yaw, input.pitch);
    const ray = new RAPIER.Ray(pose.position, pose.direction);
    const hit = this.world.castRay(ray, AIM_RAY_LENGTH, true, undefined, undefined, undefined, player.body.body);
    if (!hit) return null;
    const piece = this.pieceForCollider(hit.collider);
    if (!piece) return null;
    const point = pose.position.addScaledVector(pose.direction, hit.timeOfImpact);
    if (point.distanceTo(chest(player)) > GRIP_REACH) return null;
    return { piece, point };
  }

  private tryGrab(player: SimPlayer): void {
    if (player.aim) this.grab(player, player.aim.piece, player.aim.point);
  }

  /** Grab a piece at a world point. Normally driven by the aim ray; public so tests can grab directly. */
  grab(player: SimPlayer, piece: Piece, point: THREE.Vector3): void {
    if (piece.state === "locked") return;
    player.grip = new Grip(piece, point, chest(player));
    player.wasGrabbing = true;
    piece.body.setAngularDamping(HELD_ANGULAR_DAMPING);
  }

  private release(player: SimPlayer): void {
    const piece = player.grip?.piece;
    player.grip = null;
    if (piece && !this.carriers().has(piece)) {
      piece.body.setAngularDamping(LOOSE_ANGULAR_DAMPING);
      piece.releasedTick = this.tick;
    }
  }
}

function chest(player: SimPlayer): THREE.Vector3 {
  const feet = player.body.feet();
  return feet.setY(feet.y + CHEST_HEIGHT);
}

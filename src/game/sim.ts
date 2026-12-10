import RAPIER from "@dimforge/rapier3d-compat";
import * as THREE from "three";
import { CHEST_Y, Ragdoll, type HandSide } from "../physics/ragdoll";
import { cameraPose } from "./camera";
import { emptyInput, type PlayerInput } from "./input";
import type { LevelData, SlotDef } from "./level";
import { Piece } from "./piece";
import { findSnapSlot, knockedOut, slotTransform, snapDistance } from "./snapping";

export const TICK_RATE = 60;
export const DT = 1 / TICK_RATE;

/** How far from the player's chest a piece can be to lock or unlock it. */
export const INTERACT_REACH = 3;
/** How far the aim ray looks from the camera. Hits still have to be within INTERACT_REACH. */
const AIM_RAY_LENGTH = 15;
/** Seconds of hammering for one player to lock a snapped piece. More players hammer faster. */
export const LOCK_SECONDS = 5;
/** Seconds of prying for one player to unlock a locked piece. */
export const UNLOCK_SECONDS = 8;
/** Loose pieces only snap while moving slower than this (m/s), so things flying past don't get caught. */
const SNAP_MAX_SPEED = 2;
/** A piece knocked out of a slot can't snap again for this long. */
const RESNAP_DELAY_TICKS = TICK_RATE;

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
  ragdoll: Ragdoll;
  input: PlayerInput;
  /** The piece under the crosshair, if it is within reach. */
  aim: Aim | null;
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
  private readonly pieceByBody = new Map<number, Piece>();
  /** Which player each ragdoll collider belongs to, so a player's own parts don't collide. */
  private readonly ownerByCollider = new Map<number, string>();
  private readonly hooks: RAPIER.PhysicsHooks;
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
      this.pieceByBody.set(piece.body.handle, piece);
    }
    for (const slot of level.slots) this.slots.set(slot.id, slot);

    const owners = this.ownerByCollider;
    this.hooks = {
      filterContactPair(c1, c2) {
        const owner = owners.get(c1);
        return owner !== undefined && owner === owners.get(c2) ? null : RAPIER.SolverFlags.COMPUTE_IMPULSE;
      },
      filterIntersectionPair: () => true,
    };
  }

  addPlayer(id: string, spawn: THREE.Vector3, yaw = 0): SimPlayer {
    const ragdoll = new Ragdoll(this.world, spawn, yaw);
    for (const part of ragdoll.parts.values()) this.ownerByCollider.set(part.collider.handle, id);
    const player: SimPlayer = { id, ragdoll, input: { ...emptyInput(), yaw }, aim: null, interactSpent: false };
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

  /** Pieces a player is holding, with how many of their hands are on each. */
  heldBy(player: SimPlayer): Piece[] {
    const held = new Set<Piece>();
    for (const hand of Object.values(player.ragdoll.hands)) {
      const piece = hand.hold && this.pieceByBody.get(hand.hold.body.handle);
      if (piece) held.add(piece);
    }
    return [...held];
  }

  /** Number of hands holding each piece. */
  carriers(): Map<Piece, number> {
    const counts = new Map<Piece, number>();
    for (const player of this.players.values()) {
      for (const hand of Object.values(player.ragdoll.hands)) {
        const piece = hand.hold && this.pieceByBody.get(hand.hold.body.handle);
        if (piece) counts.set(piece, (counts.get(piece) ?? 0) + 1);
      }
    }
    return counts;
  }

  /** Stick a player's hand to a piece. Normally hands grab what they touch; public so tests can grab directly. */
  grab(player: SimPlayer, side: HandSide, piece: Piece, point: THREE.Vector3): void {
    player.ragdoll.attach(player.ragdoll.hands[side], piece.collider, piece.body, point);
  }

  step(): void {
    for (const player of this.players.values()) {
      player.aim = this.aimFor(player);
      player.ragdoll.control(player.input, DT);
    }
    this.updateLocking();

    this.world.step(undefined, this.hooks);

    for (const player of this.players.values()) player.ragdoll.updateGrips(() => true);
    this.updateSnapping(this.carriers());
    this.tick++;
  }

  /** Whether a slot can take a piece now: empty, and everything it rests on is placed. */
  slotReady(slotId: string): boolean {
    const slot = this.slots.get(slotId)!;
    return !this.pieceInSlot(slotId) && (slot.restsOn ?? []).every((id) => !!this.pieceInSlot(id));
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
    this.placeInSlot(piece, slot);
    piece.body.setBodyType(RAPIER.RigidBodyType.Fixed, true);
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
          piece.unsnappedTick = this.tick;
          this.events.push({ type: "unsnap", pieceId: piece.id, slotId: slot.id });
        }
        continue;
      }

      // Any loose piece snaps once it is in place: carried, dropped, pushed or slid there.
      if (piece.state !== "loose") continue;
      if (this.tick - piece.unsnappedTick < RESNAP_DELAY_TICKS) continue;
      const v = piece.body.linvel();
      if (Math.hypot(v.x, v.y, v.z) > SNAP_MAX_SPEED) continue;
      const slot = findSnapSlot(piece.def.kind, snapDistance(piece.kind.size), position, rotation, this.slots.values(), isFilled);
      if (!slot) continue;
      // Hands holding it let go as it clicks in, or they'd drag it straight back out.
      if (carriers.has(piece)) this.releaseHandsOn(piece);
      this.snapInto(piece, slot);
    }
  }

  private releaseHandsOn(piece: Piece): void {
    for (const player of this.players.values()) {
      for (const hand of Object.values(player.ragdoll.hands)) {
        if (hand.hold?.body.handle === piece.body.handle) player.ragdoll.release(hand.side);
      }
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
    piece.slotId = slot.id;
    piece.progress = 0;
    this.events.push({ type: "snap", pieceId: piece.id, slotId: slot.id });
  }

  private aimFor(player: SimPlayer): Aim | null {
    const { input, ragdoll } = player;
    const pose = cameraPose(ragdoll.feet(), input.yaw, input.pitch);
    const ray = new RAPIER.Ray(pose.position, pose.direction);
    const hit = this.world.castRay(ray, AIM_RAY_LENGTH, true, undefined, undefined, undefined, undefined, (c) => !ragdoll.owns(c));
    if (!hit) return null;
    const piece = this.pieceForCollider(hit.collider);
    if (!piece) return null;
    const point = pose.position.addScaledVector(pose.direction, hit.timeOfImpact);
    const chest = ragdoll.feet();
    chest.y += CHEST_Y;
    if (point.distanceTo(chest) > INTERACT_REACH) return null;
    return { piece, point };
  }
}

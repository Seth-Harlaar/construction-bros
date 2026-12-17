import RAPIER from "@dimforge/rapier3d-compat";
import * as THREE from "three";
import { CHEST_Y, Ragdoll, type HandSide } from "../physics/ragdoll";
import { cameraPose } from "./camera";
import { emptyInput, type PlayerInput } from "./input";
import type { LevelData, SlotDef } from "./level";
import { eulerDegrees, Piece } from "./piece";
import { findSnapSlot, slotTransform, snapDistance } from "./snapping";

export const TICK_RATE = 60;
export const DT = 1 / TICK_RATE;

/** How far from the player's chest a piece can be to lock or unlock it. */
export const INTERACT_REACH = 3;
/** How far the aim ray looks from the camera. Hits still have to be within INTERACT_REACH. */
const AIM_RAY_LENGTH = 15;
/** Seconds of hammering for one player to lock a snapped piece. More players hammer faster. */
export const LOCK_SECONDS = 3.75;
/** Seconds of prying for one player to unlock a locked piece. */
export const UNLOCK_SECONDS = 6;
/**
 * Pieces nobody is holding only snap while moving slower than this (m/s), so things flying past don't get
 * caught. Held pieces snap at any speed: walking a piece into place is the point.
 */
const SNAP_MAX_SPEED = 2;
/**
 * A hand hauling a snapped piece towards the player (more sideways than down, so climbing on it doesn't
 * count) at this share of its strength or more is trying to pull it out...
 */
const PULL_STRAIN = 0.9;
/** ...and pulls it out after keeping that up for this long. */
const PULL_TICKS = Math.round(TICK_RATE * 0.3);
/**
 * A snapping piece slides into its slot over this long rather than teleporting, so it shoves anyone in the
 * way aside instead of appearing inside them.
 */
export const SNAP_SLIDE_TICKS = Math.round(TICK_RATE * 0.3);
/** A piece knocked out of a slot can't snap again for this long. */
const RESNAP_DELAY_TICKS = TICK_RATE;

export interface SimOptions {
  /** Length of the round in seconds; null or missing for no limit. */
  timeLimit?: number | null;
}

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
  /** Whatever is under the crosshair (or a point far along the camera ray). */
  aimPoint: THREE.Vector3;
  /** Set when this player finishes locking or unlocking, so holding E doesn't immediately undo it. */
  interactSpent: boolean;
  /**
   * On the host, a joiner's own pose (from Ragdoll.readPose) that their body here follows; their browser
   * simulates their body itself so it reacts without lag. Null for the host's own player.
   */
  remotePose: number[] | null;
  /**
   * On a client, which pieces the host says this player is holding. Clients don't simulate, so their
   * ragdolls have no real grips; null on the host.
   */
  mirroredHeld: Piece[] | null;
}

/**
 * The authoritative game state. Only the host steps this; clients keep a copy that never steps and copy
 * the host's snapshots into it (see net/snapshot.ts), so the same view and HUD draw both.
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
  private readonly ground: RAPIER.RigidBody;
  private readonly eventQueue = new RAPIER.EventQueue(true);
  /** How many ticks in a row each snapped piece has been pulled hard. */
  private readonly pulling = new Map<Piece, number>();
  private events: SimEvent[] = [];
  tick = 0;

  constructor(
    readonly level: LevelData,
    readonly options: SimOptions = {},
  ) {
    this.world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
    this.world.timestep = DT;

    // Ground: a big flat slab with its top surface at y = 0.
    this.ground = this.world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(0, -0.5, 0));
    this.world.createCollider(RAPIER.ColliderDesc.cuboid(50, 0.5, 50).setFriction(0.9), this.ground);

    for (const block of level.terrain ?? []) {
      const [x, y, z] = block.position;
      const q = eulerDegrees(block.rotation);
      const body = this.world.createRigidBody(
        RAPIER.RigidBodyDesc.fixed().setTranslation(x, y, z).setRotation({ x: q.x, y: q.y, z: q.z, w: q.w }),
      );
      const [sx, sy, sz] = block.size;
      this.world.createCollider(RAPIER.ColliderDesc.cuboid(sx / 2, sy / 2, sz / 2).setFriction(0.9), body);
    }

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
    // Neither the flat ground nor a loose piece is a climbing hold. (On a joiner's copy, loose pieces are
    // moved by the host rather than by physics, so they'd otherwise look solid.)
    const climbable = (body: RAPIER.RigidBody) =>
      body.handle !== this.ground.handle && this.pieceByBody.get(body.handle)?.state !== "loose";
    const ragdoll = new Ragdoll(this.world, spawn, yaw, climbable);
    for (const part of ragdoll.parts.values()) this.ownerByCollider.set(part.collider.handle, id);
    const player: SimPlayer = {
      id,
      ragdoll,
      input: { ...emptyInput(), yaw },
      aim: null,
      aimPoint: new THREE.Vector3(),
      interactSpent: false,
      remotePose: null,
      mirroredHeld: null,
    };
    this.players.set(id, player);
    return player;
  }

  /** Take a player out of the game, letting go of whatever they held. */
  removePlayer(id: string): void {
    const player = this.players.get(id);
    if (!player) return;
    for (const part of player.ragdoll.parts.values()) this.ownerByCollider.delete(part.collider.handle);
    player.ragdoll.dispose();
    this.players.delete(id);
  }

  /** Free the physics world. The Sim can't be used afterwards. */
  dispose(): void {
    this.eventQueue.free();
    this.world.free();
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
    if (player.mirroredHeld) return player.mirroredHeld;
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

  /** Seconds left on the clock, or null if the round has no time limit. */
  timeLeft(): number | null {
    const limit = this.options.timeLimit;
    return limit == null ? null : Math.max(0, limit - this.tick * DT);
  }

  /** Out of time: the building is judged as it stands and nothing moves any more. */
  get timeUp(): boolean {
    return this.timeLeft() === 0;
  }

  step(): void {
    if (this.timeUp) return;
    for (const player of this.players.values()) {
      this.updateAim(player);
      player.ragdoll.control(player.input, DT);
      if (player.remotePose) player.ragdoll.followPose(player.remotePose);
    }
    this.updateLocking();
    this.updateSlides();

    this.world.step(this.eventQueue, this.hooks);

    this.finishSlides();
    this.updateKnocks();
    this.updatePulls();
    for (const player of this.players.values()) player.ragdoll.updateGrips(() => true);
    this.updateSnapping(this.carriers());
    this.tick++;
  }

  /**
   * A joiner's step: only their own body moves by physics (everything else is placed from the host's
   * snapshots, see net/prediction.ts), and no game rules run, since the host decides those.
   */
  stepPredicted(localId: string): void {
    if (this.timeUp) return;
    const player = this.players.get(localId);
    if (player) player.ragdoll.control(player.input, DT);
    this.world.step(this.eventQueue, this.hooks);
    this.eventQueue.drainContactForceEvents(() => {});
    player?.ragdoll.updateGrips(() => true);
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

  /** Record something that happened; clients use this for changes they see in snapshots. */
  pushEvent(event: SimEvent): void {
    this.events.push(event);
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
    // Already held exactly in its slot since it snapped.
    const slot = this.slots.get(piece.slotId!)!;
    piece.state = "locked";
    piece.progress = 0;
    this.events.push({ type: "lock", pieceId: piece.id, slotId: slot.id });
  }

  private unlock(piece: Piece): void {
    // Back to snapped: still held in place, but can be pulled or knocked out again.
    piece.state = "snapped";
    piece.progress = 0;
    this.events.push({ type: "unlock", pieceId: piece.id, slotId: piece.slotId! });
  }

  /**
   * Snapped pieces are held in place (fixed bodies) so they stay put even without support. Something other
   * than a player hitting one hard enough knocks it loose.
   */
  private updateKnocks(): void {
    const knocked = new Set<Piece>();
    this.eventQueue.drainContactForceEvents((event) => {
      const a = event.collider1();
      const b = event.collider2();
      for (const [mine, other] of [
        [a, b],
        [b, a],
      ]) {
        const piece = this.pieceByCollider.get(mine);
        if (piece?.state === "snapped" && !piece.slide && !this.ownerByCollider.has(other)) knocked.add(piece);
      }
    });
    for (const piece of knocked) this.unsnap(piece, false);
  }

  /** A player pulls a snapped piece out by hauling on it hard for a moment. */
  private updatePulls(): void {
    const pulled = new Set<Piece>();
    for (const player of this.players.values()) {
      for (const hand of Object.values(player.ragdoll.hands)) {
        const piece = hand.hold && this.pieceByBody.get(hand.hold.body.handle);
        if (piece?.state !== "snapped" || piece.slide || hand.strain < PULL_STRAIN) continue;
        const sideways = Math.hypot(hand.force.x, hand.force.z);
        if (sideways > -hand.force.y) pulled.add(piece);
      }
    }
    for (const piece of [...this.pulling.keys()]) if (!pulled.has(piece)) this.pulling.delete(piece);
    for (const piece of pulled) {
      const ticks = (this.pulling.get(piece) ?? 0) + 1;
      this.pulling.set(piece, ticks);
      if (ticks >= PULL_TICKS) this.unsnap(piece, true);
    }
  }

  private unsnap(piece: Piece, pulled: boolean): void {
    const slotId = piece.slotId!;
    piece.body.setBodyType(RAPIER.RigidBodyType.Dynamic, true);
    piece.state = "loose";
    piece.slotId = null;
    piece.progress = 0;
    piece.unsnappedTick = this.tick;
    piece.leaveSlotId = pulled ? slotId : null;
    this.pulling.delete(piece);
    this.events.push({ type: "unsnap", pieceId: piece.id, slotId });
  }

  private updateSnapping(carriers: Map<Piece, number>): void {
    const isFilled = (slotId: string) => !!this.pieceInSlot(slotId);
    for (const piece of this.pieces.values()) {
      // Any loose piece snaps once it is in place: carried, dropped, pushed or slid there.
      if (piece.state !== "loose") continue;
      const position = piece.position();
      const rotation = piece.rotation();
      const reach = snapDistance(piece.kind.size);

      // A piece pulled out of a slot has to be moved clear of it before it will go back in.
      if (piece.leaveSlotId) {
        const left = this.slots.get(piece.leaveSlotId)!;
        if (position.distanceTo(new THREE.Vector3(...left.position)) > reach) piece.leaveSlotId = null;
      }
      if (this.tick - piece.unsnappedTick < RESNAP_DELAY_TICKS) continue;
      const v = piece.body.linvel();
      if (!carriers.has(piece) && Math.hypot(v.x, v.y, v.z) > SNAP_MAX_SPEED) continue;
      const candidates = [...this.slots.values()].filter((s) => s.id !== piece.leaveSlotId);
      const target = findSnapSlot(piece.def.kind, piece.kind.size, position, rotation, candidates, isFilled);
      if (!target) continue;
      // Hands holding it let go as it clicks in, or they'd drag it straight back out.
      if (carriers.has(piece)) this.releaseHandsOn(piece);
      this.snapInto(piece, target.slot, target.rotation);
    }
  }

  private releaseHandsOn(piece: Piece): void {
    for (const player of this.players.values()) {
      for (const hand of Object.values(player.ragdoll.hands)) {
        if (hand.hold?.body.handle === piece.body.handle) player.ragdoll.release(hand.side, true);
      }
    }
  }

  /**
   * Start sliding the piece into its slot. It moves as a kinematic body, which pushes players and loose
   * pieces out of the way; finishSlides then fixes it in place.
   */
  private snapInto(piece: Piece, slot: SlotDef, rotation: THREE.Quaternion): void {
    const body = piece.body;
    piece.slide = {
      from: piece.position(),
      fromRotation: piece.rotation(),
      to: slotTransform(slot).position,
      toRotation: rotation,
      startTick: this.tick,
    };
    body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    body.setBodyType(RAPIER.RigidBodyType.KinematicPositionBased, true);
    piece.state = "snapped";
    piece.slotId = slot.id;
    piece.progress = 0;
    this.events.push({ type: "snap", pieceId: piece.id, slotId: slot.id });
  }

  /** Move sliding pieces along their way into their slots for this tick. */
  private updateSlides(): void {
    for (const piece of this.pieces.values()) {
      const slide = piece.slide;
      if (!slide) continue;
      const t = Math.min(1, (this.tick + 1 - slide.startTick) / SNAP_SLIDE_TICKS);
      // Ease out: quick to start, settling gently into place.
      const eased = 1 - (1 - t) * (1 - t);
      piece.body.setNextKinematicTranslation(slide.from.clone().lerp(slide.to, eased));
      piece.body.setNextKinematicRotation(slide.fromRotation.clone().slerp(slide.toRotation, eased));
    }
  }

  /** Pieces that have arrived are held in place until pulled or knocked out (see updatePulls, updateKnocks). */
  private finishSlides(): void {
    for (const piece of this.pieces.values()) {
      const slide = piece.slide;
      if (!slide || this.tick + 1 - slide.startTick < SNAP_SLIDE_TICKS) continue;
      const body = piece.body;
      body.setBodyType(RAPIER.RigidBodyType.Fixed, true);
      body.setTranslation(slide.to, true);
      body.setRotation(slide.toRotation, true);
      piece.slide = null;
    }
  }

  /** How far a ray goes before hitting anything solid (other than this player's own body), or null. */
  rayDistance(origin: THREE.Vector3, direction: THREE.Vector3, maxDistance: number, playerId: string): number | null {
    const ragdoll = this.players.get(playerId)?.ragdoll;
    const ray = new RAPIER.Ray(origin, direction);
    const hit = this.world.castRay(ray, maxDistance, true, undefined, undefined, undefined, undefined, (c) => !ragdoll?.owns(c));
    return hit ? hit.timeOfImpact : null;
  }

  /** Cast the player's camera ray: what's under the crosshair, and the piece there if it's within reach. */
  private updateAim(player: SimPlayer): void {
    const { input, ragdoll } = player;
    const pose = cameraPose(ragdoll.feet(), input.yaw, input.pitch);
    const ray = new RAPIER.Ray(pose.position, pose.direction);
    const hit = this.world.castRay(ray, AIM_RAY_LENGTH, true, undefined, undefined, undefined, undefined, (c) => !ragdoll.owns(c));
    player.aimPoint = pose.position.clone().addScaledVector(pose.direction, hit ? hit.timeOfImpact : AIM_RAY_LENGTH);
    player.aim = null;
    const piece = hit && this.pieceForCollider(hit.collider);
    if (!piece) return;
    const chest = ragdoll.feet();
    chest.y += CHEST_Y;
    if (player.aimPoint.distanceTo(chest) <= INTERACT_REACH) player.aim = { piece, point: player.aimPoint.clone() };
  }
}

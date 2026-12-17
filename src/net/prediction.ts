import RAPIER from "@dimforge/rapier3d-compat";
import * as THREE from "three";
import type { Piece } from "../game/piece";
import { TICK_RATE, type Sim } from "../game/sim";
import { applySnapshotState, blendPose, playerParts, type Snapshot } from "./snapshot";

/*
 * Client-side prediction for a joiner. Their own body is simulated right here, so moving, jumping,
 * climbing and grabbing respond instantly; its pose goes to the host, whose copy follows it (see
 * Ragdoll.followPose). Everything else comes from the host's snapshots: other players and pieces are
 * kinematic bodies placed where the host had them, so the local body bumps into them, stands on them and
 * climbs them, but can't shove them.
 *
 * A piece this player is carrying is the exception: it's simulated locally too, so it swings from their
 * hands without lag. If someone else is holding it as well, the host's version wins (it's pulled towards
 * the snapshot), since only the host knows what the other hands are doing.
 */

/** How strongly a locally simulated piece is pulled towards the host's version when others hold it too. */
const SHARED_PULL = 8;
/** A piece carried alone is only pulled back to the host's version if it gets this far apart (m). */
const SOLO_DRIFT = 1;
/** After letting go, a piece eases from where it was here to the host's version over this long (s). */
const RELEASE_BLEND = 0.3;
/** Our hand on something the host says we aren't holding, for this long, lets go (s). */
const HOLD_DISAGREE = 0.5;
/** If our body and the host's copy of it are this far apart (m)... */
const BODY_DRIFT = 3;
/** ...for this long (s), ours jumps to where the host has it. */
const BODY_DRIFT_TIME = 1;

interface Blend {
  from: { position: THREE.Vector3; rotation: THREE.Quaternion };
  /** Seconds left. */
  left: number;
}

export class Predictor {
  private a: Snapshot | null = null;
  private b: Snapshot | null = null;
  private t = 1;
  /** Pieces simulated here because our hands are on them. */
  private readonly local = new Set<Piece>();
  private readonly releasing = new Map<Piece, Blend>();
  /** Per hand: seconds our grip has disagreed with the host. */
  private readonly disagree = { left: 0, right: 0 };
  private drift = 0;
  private readonly pose = { position: new THREE.Vector3(), rotation: new THREE.Quaternion() };

  constructor(
    private readonly sim: Sim,
    private readonly localId: string,
  ) {
    for (const piece of sim.pieces.values()) piece.body.setBodyType(RAPIER.RigidBodyType.KinematicPositionBased, true);
    for (const player of sim.players.values()) {
      if (player.id === localId) continue;
      for (const part of player.ragdoll.parts.values()) part.body.setBodyType(RAPIER.RigidBodyType.KinematicPositionBased, true);
    }
  }

  /** The snapshots to blend between this frame (from SnapshotBuffer.sample). */
  setSnapshots(a: Snapshot, b: Snapshot, t: number): void {
    if (b !== this.b) applySnapshotState(this.sim, b);
    this.a = a;
    this.b = b;
    this.t = t;
  }

  /** One fixed tick: place everything the host owns, then step our own body. */
  tick(): void {
    const dt = 1 / TICK_RATE;
    if (this.a && this.b) {
      this.placeOthers();
      this.placePieces(dt);
      this.checkBody(dt);
    }
    this.sim.stepPredicted(this.localId);
    this.checkGrips(dt);
  }

  private placeOthers(): void {
    for (const player of this.sim.players.values()) {
      if (player.id === this.localId) continue;
      const parts = playerParts(this.a!, this.b!, player.id);
      if (!parts) continue;
      let offset = 0;
      for (const part of player.ragdoll.parts.values()) {
        blendPose(parts.from, parts.to, offset, this.t, this.pose);
        part.body.setNextKinematicTranslation(this.pose.position);
        part.body.setNextKinematicRotation(this.pose.rotation);
        offset += 7;
      }
    }
  }

  private placePieces(dt: number): void {
    const pieces = [...this.sim.pieces.values()];
    const held = this.heldHere();
    pieces.forEach((piece, i) => {
      const to = this.b!.pieces[i]?.pose;
      if (!to) return;
      blendPose(this.a!.pieces[i]?.pose ?? to, to, 0, this.t, this.pose);
      const simulate = held.has(piece) && piece.state === "loose";

      if (simulate && !this.local.has(piece)) {
        this.local.add(piece);
        this.releasing.delete(piece);
        piece.body.setBodyType(RAPIER.RigidBodyType.Dynamic, true);
      } else if (!simulate && this.local.has(piece)) {
        this.local.delete(piece);
        this.releasing.set(piece, { from: { position: piece.position(), rotation: piece.rotation() }, left: RELEASE_BLEND });
        piece.body.setBodyType(RAPIER.RigidBodyType.KinematicPositionBased, true);
      }

      if (simulate) {
        this.pullTowards(piece, this.heldByOthers(piece) ? SHARED_PULL : 0);
        return;
      }
      const blend = this.releasing.get(piece);
      if (blend) {
        blend.left -= dt;
        const k = Math.max(0, blend.left / RELEASE_BLEND);
        this.pose.position.lerp(blend.from.position, k);
        this.pose.rotation.slerp(blend.from.rotation, k);
        if (blend.left <= 0) this.releasing.delete(piece);
      }
      piece.body.setNextKinematicTranslation(this.pose.position);
      piece.body.setNextKinematicRotation(this.pose.rotation);
    });
  }

  /** Steer a locally simulated piece towards the host's version (this.pose); with no pull, only if it's far off. */
  private pullTowards(piece: Piece, pull: number): void {
    const gap = this.pose.position.clone().sub(piece.position());
    if (pull === 0) {
      if (gap.length() < SOLO_DRIFT) return;
      pull = SHARED_PULL;
    }
    const v = piece.body.linvel();
    const want = gap.multiplyScalar(pull);
    piece.body.setLinvel({ x: (v.x + want.x) / 2, y: (v.y + want.y) / 2, z: (v.z + want.z) / 2 }, true);
    const turn = this.pose.rotation.clone().multiply(piece.rotation().invert());
    if (turn.w < 0) turn.set(-turn.x, -turn.y, -turn.z, -turn.w);
    const w = Math.min(1, turn.w);
    const s = Math.sqrt(Math.max(0, 1 - w * w));
    if (s > 1e-4) {
      const spin = new THREE.Vector3(turn.x, turn.y, turn.z).multiplyScalar((2 * Math.acos(w) * pull) / s);
      const av = piece.body.angvel();
      piece.body.setAngvel({ x: (av.x + spin.x) / 2, y: (av.y + spin.y) / 2, z: (av.z + spin.z) / 2 }, true);
    }
  }

  /** If our body has wandered far from where the host has it for a while, jump there. */
  private checkBody(dt: number): void {
    const local = this.sim.players.get(this.localId);
    const parts = playerParts(this.a!, this.b!, this.localId);
    if (!local || !parts) return;
    // The pelvis is the first part.
    const host = new THREE.Vector3().fromArray(parts.to, 0);
    const ours = local.ragdoll.part("pelvis").body.translation();
    const gap = host.clone().sub(new THREE.Vector3(ours.x, ours.y, ours.z));
    this.drift = gap.length() > BODY_DRIFT ? this.drift + dt : 0;
    if (this.drift >= BODY_DRIFT_TIME) {
      local.ragdoll.teleport(gap);
      this.drift = 0;
    }
  }

  /** Let go of things the host says we aren't holding (e.g. it snapped into place and the host let go). */
  private checkGrips(dt: number): void {
    const local = this.sim.players.get(this.localId);
    if (!local) return;
    const hostHeld = new Set(local.mirroredHeld ?? []);
    for (const hand of Object.values(local.ragdoll.hands)) {
      const piece = hand.hold ? this.pieceFor(hand.hold.body) : undefined;
      const disagrees = !!piece && !!this.b && !hostHeld.has(piece);
      this.disagree[hand.side] = disagrees ? this.disagree[hand.side] + dt : 0;
      if (this.disagree[hand.side] >= HOLD_DISAGREE) {
        local.ragdoll.release(hand.side, true);
        this.disagree[hand.side] = 0;
      }
    }
  }

  /** Pieces our own hands are on. */
  private heldHere(): Set<Piece> {
    const held = new Set<Piece>();
    const local = this.sim.players.get(this.localId);
    if (!local) return held;
    for (const hand of Object.values(local.ragdoll.hands)) {
      const piece = hand.hold ? this.pieceFor(hand.hold.body) : undefined;
      if (piece) held.add(piece);
    }
    return held;
  }

  private heldByOthers(piece: Piece): boolean {
    for (const player of this.sim.players.values()) {
      if (player.id !== this.localId && player.mirroredHeld?.includes(piece)) return true;
    }
    return false;
  }

  private pieceFor(body: RAPIER.RigidBody): Piece | undefined {
    for (const piece of this.sim.pieces.values()) if (piece.body.handle === body.handle) return piece;
    return undefined;
  }
}

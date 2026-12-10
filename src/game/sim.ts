import RAPIER from "@dimforge/rapier3d-compat";
import * as THREE from "three";
import { PlayerBody } from "../physics/player";
import { emptyInput, type PlayerInput } from "./input";
import type { LevelData, SlotDef } from "./level";
import { Piece } from "./piece";

export const TICK_RATE = 60;
export const DT = 1 / TICK_RATE;

export interface SimPlayer {
  id: string;
  body: PlayerBody;
  input: PlayerInput;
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
    const player = { id, body: new PlayerBody(this.world, spawn), input: emptyInput() };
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

  step(): void {
    for (const player of this.players.values()) player.body.move(player.input, DT);
    this.world.step();
  }
}

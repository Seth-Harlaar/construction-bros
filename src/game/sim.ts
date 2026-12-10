import RAPIER from "@dimforge/rapier3d-compat";
import * as THREE from "three";
import { PlayerBody } from "../physics/player";
import { emptyInput, type PlayerInput } from "./input";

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

  constructor() {
    this.world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
    this.world.timestep = DT;

    // Ground: a big flat slab with its top surface at y = 0.
    const ground = this.world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(0, -0.5, 0));
    this.world.createCollider(RAPIER.ColliderDesc.cuboid(50, 0.5, 50).setFriction(0.9), ground);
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

  step(): void {
    for (const player of this.players.values()) player.body.move(player.input, DT);
    this.world.step();
  }
}

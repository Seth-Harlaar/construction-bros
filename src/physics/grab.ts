import * as THREE from "three";
import type { Piece } from "../game/piece";

/** Strongest pull one player can apply (N). With WEIGHT_MASS this sets how many carriers each class needs. */
export const GRIP_MAX_FORCE = 500;
/** How far from the player's chest a grab can reach (m). */
export const GRIP_REACH = 3.2;
/** A grip breaks if the piece ends up this far from where the player is trying to hold it. */
const GRIP_BREAK_DISTANCE = 3.5;
const MIN_HOLD_DISTANCE = 1.1;
const MAX_HOLD_DISTANCE = 2.6;

/** Spring and damping per kg, so every piece responds alike until the force cap kicks in. */
const STIFFNESS = 60;
const DAMPING = 11;
const GRAVITY = 9.81;

export const HELD_ANGULAR_DAMPING = 4;
/** Spin added per scroll notch (rad/s). */
const SPIN_PER_NOTCH = 1.2;

/** One player's hand on one piece. The grabbed point stays fixed on the piece wherever it moves. */
export class Grip {
  readonly localPoint: THREE.Vector3;
  readonly holdDistance: number;

  constructor(
    readonly piece: Piece,
    worldPoint: THREE.Vector3,
    chest: THREE.Vector3,
  ) {
    const inverse = piece.rotation().invert();
    this.localPoint = worldPoint.clone().sub(piece.position()).applyQuaternion(inverse);
    this.holdDistance = THREE.MathUtils.clamp(worldPoint.distanceTo(chest), MIN_HOLD_DISTANCE, MAX_HOLD_DISTANCE);
  }

  worldPoint(out = new THREE.Vector3()): THREE.Vector3 {
    return out.copy(this.localPoint).applyQuaternion(this.piece.rotation()).add(this.piece.position());
  }

  /**
   * Hold up a share of the piece's weight, and pull the grabbed point towards the target with a damped spring.
   * The total is capped at GRIP_MAX_FORCE, so a piece too heavy for its carriers sags and drags.
   * @returns false if the grip should break.
   */
  apply(target: THREE.Vector3, carriers: number, spin: number, dt: number): boolean {
    const body = this.piece.body;
    const point = this.worldPoint();
    if (point.distanceTo(target) > GRIP_BREAK_DISTANCE) return false;

    const com = body.worldCom();
    const lin = body.linvel();
    const ang = body.angvel();
    const arm = new THREE.Vector3(point.x - com.x, point.y - com.y, point.z - com.z);
    const pointVelocity = new THREE.Vector3(ang.x, ang.y, ang.z).cross(arm).add(new THREE.Vector3(lin.x, lin.y, lin.z));

    // Holding up this carrier's share of the weight comes first; the spring gets whatever strength is left.
    const mass = body.mass();
    const support = Math.min((mass * GRAVITY) / carriers, GRIP_MAX_FORCE);
    const force = target
      .clone()
      .sub(point)
      .multiplyScalar(STIFFNESS)
      .addScaledVector(pointVelocity, -DAMPING)
      .multiplyScalar(mass);
    const springBudget = GRIP_MAX_FORCE - support;
    if (force.length() > springBudget) force.setLength(springBudget);
    force.y += support;

    body.applyImpulseAtPoint(force.multiplyScalar(dt), point, true);
    if (spin !== 0) body.setAngvel({ x: ang.x, y: ang.y + spin * SPIN_PER_NOTCH, z: ang.z }, true);
    return true;
  }
}

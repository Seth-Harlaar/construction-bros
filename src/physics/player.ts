import RAPIER from "@dimforge/rapier3d-compat";
import * as THREE from "three";
import type { PlayerInput } from "../game/input";

const CAPSULE_HALF_HEIGHT = 0.5;
const CAPSULE_RADIUS = 0.35;
/** Distance from the feet to the capsule's centre. */
const CENTER_HEIGHT = CAPSULE_HALF_HEIGHT + CAPSULE_RADIUS;

const WALK_SPEED = 4;
const RUN_SPEED = 7;
const JUMP_SPEED = 6;
const GRAVITY = 20;

/** A kinematic capsule moved by Rapier's character controller. */
export class PlayerBody {
  readonly body: RAPIER.RigidBody;
  readonly collider: RAPIER.Collider;
  private readonly controller: RAPIER.KinematicCharacterController;
  private verticalSpeed = 0;
  grounded = false;
  /** Horizontal speed this tick, for animation. */
  speed = 0;

  constructor(private readonly world: RAPIER.World, spawn: THREE.Vector3) {
    this.body = world.createRigidBody(
      RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(spawn.x, spawn.y + CENTER_HEIGHT, spawn.z),
    );
    this.collider = world.createCollider(RAPIER.ColliderDesc.capsule(CAPSULE_HALF_HEIGHT, CAPSULE_RADIUS), this.body);

    this.controller = world.createCharacterController(0.02);
    this.controller.enableSnapToGround(0.3);
    this.controller.enableAutostep(0.35, 0.2, true);
    this.controller.setMaxSlopeClimbAngle((50 * Math.PI) / 180);
    this.controller.setApplyImpulsesToDynamicBodies(true);
    this.controller.setCharacterMass(70);
  }

  /** Feet position (bottom of the capsule). */
  feet(out = new THREE.Vector3()): THREE.Vector3 {
    const t = this.body.translation();
    return out.set(t.x, t.y - CENTER_HEIGHT, t.z);
  }

  /** @param ignore colliders to walk through, such as the piece this player is carrying. */
  move(input: PlayerInput, dt: number, ignore?: (collider: RAPIER.Collider) => boolean): void {
    const forward = new THREE.Vector3(-Math.sin(input.yaw), 0, -Math.cos(input.yaw));
    const right = new THREE.Vector3(-forward.z, 0, forward.x);
    const wish = forward.multiplyScalar(input.moveZ).addScaledVector(right, input.moveX);
    if (wish.lengthSq() > 1) wish.normalize();
    wish.multiplyScalar(input.run ? RUN_SPEED : WALK_SPEED);

    if (this.grounded && input.jump) this.verticalSpeed = JUMP_SPEED;
    this.verticalSpeed -= GRAVITY * dt;

    const desired = { x: wish.x * dt, y: this.verticalSpeed * dt, z: wish.z * dt };
    this.controller.computeColliderMovement(
      this.collider,
      desired,
      RAPIER.QueryFilterFlags.EXCLUDE_SENSORS,
      undefined,
      ignore ? (c) => !ignore(c) : undefined,
    );
    const moved = this.controller.computedMovement();
    this.grounded = this.controller.computedGrounded();
    if (this.grounded && this.verticalSpeed < 0) this.verticalSpeed = 0;
    // Bumped our head on something.
    if (this.verticalSpeed > 0 && moved.y < desired.y * 0.5) this.verticalSpeed = 0;

    const t = this.body.translation();
    this.body.setNextKinematicTranslation({ x: t.x + moved.x, y: t.y + moved.y, z: t.z + moved.z });
    this.speed = Math.hypot(moved.x, moved.z) / dt;
  }

  dispose(): void {
    this.world.removeCharacterController(this.controller);
    this.world.removeRigidBody(this.body);
  }
}

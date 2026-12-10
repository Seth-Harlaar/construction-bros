import RAPIER from "@dimforge/rapier3d-compat";
import * as THREE from "three";
import { WEIGHT_MASS, type PieceDef, type PieceKind, type Vec3 } from "./level";

export type PieceState = "loose" | "snapped" | "locked";

/** A snapping piece moving from where it was into its slot. */
export interface Slide {
  from: THREE.Vector3;
  fromRotation: THREE.Quaternion;
  to: THREE.Vector3;
  toRotation: THREE.Quaternion;
  startTick: number;
}

export const LOOSE_ANGULAR_DAMPING = 0.3;
/** Contact force (N) from something hitting a snapped piece that knocks it loose. */
export const KNOCK_FORCE = 2500;

export function eulerDegrees(rotation: Vec3 | undefined): THREE.Quaternion {
  const [x, y, z] = (rotation ?? [0, 0, 0]).map(THREE.MathUtils.degToRad);
  return new THREE.Quaternion().setFromEuler(new THREE.Euler(x, y, z, "XYZ"));
}

/** A building piece: a dynamic box until it is locked into the building. */
export class Piece {
  readonly body: RAPIER.RigidBody;
  readonly collider: RAPIER.Collider;
  state: PieceState = "loose";
  /** Slot this piece is snapped or locked into. */
  slotId: string | null = null;
  /** Tick when this piece last came out of a slot, so it doesn't snap straight back in. */
  unsnappedTick = -Infinity;
  /** A slot this piece was pulled out of; it won't snap back into it until it has been moved clear. */
  leaveSlotId: string | null = null;
  /** Set while the piece slides into its slot after snapping. */
  slide: Slide | null = null;
  /** 0 to 1 towards locking (if snapped) or unlocking (if locked). Resets whenever the state changes. */
  progress = 0;

  constructor(
    world: RAPIER.World,
    readonly def: PieceDef,
    readonly kind: PieceKind,
  ) {
    const [x, y, z] = def.position;
    const q = eulerDegrees(def.rotation);
    this.body = world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(x, y, z)
        .setRotation({ x: q.x, y: q.y, z: q.z, w: q.w })
        .setAngularDamping(LOOSE_ANGULAR_DAMPING),
    );
    const [sx, sy, sz] = kind.size;
    const desc = RAPIER.ColliderDesc.cuboid(sx / 2, sy / 2, sz / 2)
      .setMass(WEIGHT_MASS[kind.weight])
      .setFriction(0.8)
      // Report hard hits, so a snapped piece can be knocked out.
      .setActiveEvents(RAPIER.ActiveEvents.CONTACT_FORCE_EVENTS)
      .setContactForceEventThreshold(KNOCK_FORCE);
    this.collider = world.createCollider(desc, this.body);
  }

  get id(): string {
    return this.def.id;
  }

  position(out = new THREE.Vector3()): THREE.Vector3 {
    const t = this.body.translation();
    return out.set(t.x, t.y, t.z);
  }

  rotation(out = new THREE.Quaternion()): THREE.Quaternion {
    const r = this.body.rotation();
    return out.set(r.x, r.y, r.z, r.w);
  }
}

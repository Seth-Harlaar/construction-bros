import RAPIER from "@dimforge/rapier3d-compat";
import * as THREE from "three";
import { lookDirection } from "../game/camera";
import type { PlayerInput } from "../game/input";

/*
 * An active ragdoll: a physics body made of jointed parts that holds itself up with forces.
 *
 * - A spring under the pelvis keeps it at standing height while there is ground below.
 * - Torso, head and legs are steered towards target poses (facing the camera, bending when looking down,
 *   swinging legs while walking) by blending their angular velocity, so knocks still make them wobble.
 * - Arms are only driven while their mouse button is held. Each arm pulls its hand towards where the
 *   player aims with a capped force, and pulls the chest the other way, so heavy loads drag you down
 *   and a hand stuck to something solid lets you haul yourself up.
 * - A raised hand sticks to whatever it touches with a ball joint until the button is released.
 */

export type PartName =
  | "pelvis"
  | "chest"
  | "head"
  | "upperArmL"
  | "forearmL"
  | "upperArmR"
  | "forearmR"
  | "thighL"
  | "shinL"
  | "thighR"
  | "shinR";

export type PartShape = { type: "ball"; radius: number } | { type: "capsule"; radius: number; halfHeight: number };

interface PartSpec {
  shape: PartShape;
  /** Centre position relative to the feet when standing. */
  offset: [number, number, number];
  mass: number;
  /** Legs are visual only; they don't collide, the pelvis spring holds the body up. */
  solid: boolean;
}

/*
 * Proportions: a short, round body with stubby legs and long arms (0.6 m, reaching down to the knees).
 * Stands about 1.5 m to the top of the head.
 */

/** Height of the pelvis centre above the feet when standing straight. */
export const STAND_HEIGHT = 0.55;
/** Height of the chest centre above the feet when standing straight. */
export const CHEST_Y = 0.88;
const SHOULDER_X = 0.29;
const SHOULDER_Y = 1.05;
const ARM_LENGTH = 0.6;

const PARTS: Record<PartName, PartSpec> = {
  pelvis: { shape: { type: "capsule", radius: 0.17, halfHeight: 0.03 }, offset: [0, STAND_HEIGHT, 0], mass: 14, solid: true },
  chest: { shape: { type: "capsule", radius: 0.22, halfHeight: 0.08 }, offset: [0, CHEST_Y, 0], mass: 22, solid: true },
  head: { shape: { type: "ball", radius: 0.18 }, offset: [0, 1.33, 0], mass: 5, solid: true },
  upperArmL: { shape: { type: "capsule", radius: 0.07, halfHeight: 0.08 }, offset: [-SHOULDER_X, 0.9, 0], mass: 3, solid: true },
  forearmL: { shape: { type: "capsule", radius: 0.065, halfHeight: 0.085 }, offset: [-SHOULDER_X, 0.6, 0], mass: 2, solid: true },
  upperArmR: { shape: { type: "capsule", radius: 0.07, halfHeight: 0.08 }, offset: [SHOULDER_X, 0.9, 0], mass: 3, solid: true },
  forearmR: { shape: { type: "capsule", radius: 0.065, halfHeight: 0.085 }, offset: [SHOULDER_X, 0.6, 0], mass: 2, solid: true },
  thighL: { shape: { type: "capsule", radius: 0.09, halfHeight: 0.04 }, offset: [-0.1, 0.38, 0], mass: 5, solid: false },
  shinL: { shape: { type: "capsule", radius: 0.08, halfHeight: 0.05 }, offset: [-0.1, 0.14, 0], mass: 3, solid: false },
  thighR: { shape: { type: "capsule", radius: 0.09, halfHeight: 0.04 }, offset: [0.1, 0.38, 0], mass: 5, solid: false },
  shinR: { shape: { type: "capsule", radius: 0.08, halfHeight: 0.05 }, offset: [0.1, 0.14, 0], mass: 3, solid: false },
};

/** [parent, child, joint position relative to the feet when standing]. */
const JOINTS: [PartName, PartName, [number, number, number]][] = [
  ["pelvis", "chest", [0, 0.67, 0]],
  ["chest", "head", [0, 1.17, 0]],
  ["chest", "upperArmL", [-SHOULDER_X, SHOULDER_Y, 0]],
  ["upperArmL", "forearmL", [-SHOULDER_X, 0.75, 0]],
  ["chest", "upperArmR", [SHOULDER_X, SHOULDER_Y, 0]],
  ["upperArmR", "forearmR", [SHOULDER_X, 0.75, 0]],
  ["pelvis", "thighL", [-0.1, 0.5, 0]],
  ["thighL", "shinL", [-0.1, 0.26, 0]],
  ["pelvis", "thighR", [0.1, 0.5, 0]],
  ["thighR", "shinR", [0.1, 0.26, 0]],
];

/** Hand tip in the forearm's local frame. */
const HAND_LOCAL = new THREE.Vector3(0, -0.16, 0);
const HAND_GRAB_RADIUS = 0.12;

/** Most force one arm can pull with (N). Sets how many carriers each weight class needs. */
export const HAND_STRENGTH = 450;
/**
 * Arms pull harder on things that don't move (terrain, snapped and locked pieces), so players can haul
 * themselves up. Two hands comfortably beat body weight (~660 N); one hand just about holds it.
 */
export const CLIMB_STRENGTH = 900;
/** Movement push while hanging off something, so players can get over the top. */
const CLIMB_ACCEL = 8;
/** Speed the body pushes towards while climbing, independent of walking speed so slow walking doesn't make climbing harder. */
const CLIMB_SPEED = 3.5;
/**
 * A climbing arm is a stiff lever pointing where the player looks: look up to hang, look down to lever the
 * body up over the hand. Looking down it pushes past arm's length (up to this far), so the hips come up
 * over the edge, like mantling onto a ledge.
 */
const MANTLE_REACH = 1.1;
/** Looking straight down, the lever keeps this much of the look direction's forward lean. */
const MANTLE_LEAN = 0.35;
/**
 * Arms alone can only lift the hips level with the hands, which leaves them caught on the lip. So while
 * climbing and moving, the body also looks for a surface this far ahead of the hips, up to this high
 * above them, and stands up onto it.
 */
const MANTLE_PROBE_AHEAD = 0.45;
const MANTLE_PROBE_ABOVE = 0.35;
/** A reaching hand grabs what it touches only once it's this close to where it's reaching for... */
const GRAB_ARRIVED = 0.1;
/**
 * ...or once it has been pressed still against something (slower than this, m/s relative to the chest)
 * for this long. Arms slide along surfaces, so a hand swinging up a wall slides to where it's pointing
 * instead of grabbing the first spot it touches.
 */
const GRAB_SETTLED_SPEED = 0.8;
const GRAB_SETTLED_TICKS = 15;
/** Arms are slippery so reaching hands slide along walls rather than catching on them. */
const ARM_FRICTION = 0.1;
/**
 * Arms move the hand towards its target by asking for a velocity (distance × ARM_GAIN, relative to the
 * chest) and closing ARM_BLEND of the gap each tick, rather than a stiff spring with heavy damping, which
 * overshot every tick and made empty-handed reaching twitch. Still capped at the arm's strength, so heavy
 * loads sag and drag as before.
 */
const ARM_GAIN = 30;
const ARM_BLEND = 0.3;
/** Mass the arm force works on: upper arm and forearm. */
const ARM_MASS = 5;
/** Muscle stiffness of an arm that's just hanging (gain, blend): firm enough not to flop about when walking. */
const HANG_GAIN = 8;
/**
 * Most torque (N·m) the muscles that aim an arm can apply. Without a cap they could hold a load up through
 * the elbow hinge and bypass HAND_STRENGTH, so weight classes wouldn't mean anything.
 */
const ARM_AIM_TORQUE = 25;
const HANG_BLEND = 0.25;

const WALK_SPEED = 1.75;
const RUN_SPEED = 3;
const GROUND_ACCEL = 12;
const AIR_ACCEL = 2;
const JUMP_SPEED = 5;
const JUMP_COOLDOWN = 0.4;
/** Must be back on the ground this long before jumping again, so holding jump doesn't bunny hop. */
const JUMP_LAND_DELAY = 0.2;
/**
 * Dive: press jump again in mid-air (once per jump, with the feet at least DIVE_MIN_HEIGHT off the
 * ground) to launch forward and belly-flop, then get straight back up (gradually, see BALANCE_RECOVER).
 */
const DIVE_MIN_HEIGHT = 0.5;
const DIVE_SPEED = 2;
/** A dive never sends the body forward faster than this (m/s), however fast the player was going. */
const DIVE_MAX_SPEED = 2.8;
const DIVE_LIFT = 1;
/** Share of horizontal speed lost each tick while sprawled on the ground after a dive, so it doesn't slide far. */
const DOWN_FRICTION = 0.15;
/** Below this balance, a body on the ground counts as sprawled (just landed a dive). */
const SPRAWLED_BALANCE = 0.3;
/** How far the body tips forward towards lying flat (radians). */
const DIVE_TILT = 1.35;
/**
 * Balance (0 to 1) scales how hard the body rights itself and holds itself up. It drops after a dive or a
 * climb and comes back over this many seconds, so the player gets up gradually instead of snapping upright.
 */
const BALANCE_RECOVER = 0.8;
/** Balance right after hauling up onto something, so the player stays hunched over for a moment. */
const CLIMB_BALANCE = 0.35;
/** Need at least this much balance back to jump. */
const JUMP_BALANCE = 0.8;
/** The pelvis this close to the ground counts as having landed from a dive. */
const DIVE_LANDED_HEIGHT = 0.35;
/** Arms stretch out ahead (in the body's frame) while diving. */
const DIVE_ARMS = new THREE.Vector3(0, -0.15, -1).normalize();
/** The pelvis spring only works if ground is within this distance below it. */
const GROUND_REACH = STAND_HEIGHT + 0.25;
const HOVER_STIFFNESS = 120;
const HOVER_DAMPING = 14;
/** How far the body crouches and bends forward when looking straight down. */
const MAX_CROUCH = 0.25;
/** Hip joint to sole, standing straight. */
const LEG_LENGTH = 0.5;
/** Hip joints sit this far below the pelvis centre. */
const HIP_BELOW_PELVIS = 0.05;
const MAX_BEND = 1.2;
/** Legs shuffle: short, quick steps with the feet barely leaving the ground. */
const STRIDE_PER_METRE = 9;
/** How far (radians) a leg swings forward and back at full walking speed... */
const SHUFFLE_SWING = 0.28;
/** ...and how much the knee lifts on the back swing, relative to that. */
const SHUFFLE_KNEE = 0.5;
const GRAVITY = 9.81;

const ARM_PARTS = new Set<PartName>(["upperArmL", "forearmL", "upperArmR", "forearmR"]);

/**
 * A joiner's own browser simulates their body so it reacts instantly, and the host makes its copy follow
 * these parts. The arms stay with the host: its arm strength limits decide what can be lifted.
 */
export const FOLLOWED_PARTS: PartName[] = ["pelvis", "chest", "head", "thighL", "shinL", "thighR", "shinR"];
/** Numbers per part in a pose: position xyz, rotation xyzw, velocity xyz, angular velocity xyz. */
const POSE_STRIDE = 13;
/** How quickly a followed part closes the gap to where it should be (per second). */
const FOLLOW_GAIN = 12;
/** Further apart than this (m), the copy jumps straight there instead of catching up. */
const FOLLOW_SNAP_DISTANCE = 2;
const UP = new THREE.Vector3(0, 1, 0);
const DOWN = new THREE.Vector3(0, -1, 0);
const X_AXIS = new THREE.Vector3(1, 0, 0);

export type HandSide = "left" | "right";

export interface HandHold {
  joint: RAPIER.ImpulseJoint;
  body: RAPIER.RigidBody;
  collider: RAPIER.Collider;
  /**
   * Decided when grabbing: something solid grabbed above the shoulder, or while off the ground, is a
   * climbing hold, and the arm hauls the body up towards it until let go. Anything else is a normal grip
   * that aims where the player looks (e.g. standing and hauling a snapped wall out).
   */
  climbing: boolean;
}

export interface Hand {
  side: HandSide;
  forearm: RAPIER.RigidBody;
  hold: HandHold | null;
  /** Let go by the game (e.g. a piece snapped in): won't grab again until the button is released. */
  blocked: boolean;
  /** Ticks the reaching hand has been pressed still against something without arriving. */
  settledTicks: number;
  /** How hard the arm pulled last tick, 0 (relaxed) to 1 (full strength). */
  strain: number;
  /** The force the arm pulled the hand with last tick (N). */
  force: THREE.Vector3;
  /** Where the arm is reaching for this tick, while its button is held. */
  target: THREE.Vector3 | null;
  /** Button held this tick. */
  reaching: boolean;
}

export interface Part {
  name: PartName;
  body: RAPIER.RigidBody;
  collider: RAPIER.Collider;
  shape: PartShape;
}

function quatFromAxisAngle(axis: THREE.Vector3, angle: number): THREE.Quaternion {
  return new THREE.Quaternion().setFromAxisAngle(axis, angle);
}

function bodyQuat(body: RAPIER.RigidBody): THREE.Quaternion {
  const r = body.rotation();
  return new THREE.Quaternion(r.x, r.y, r.z, r.w);
}

function bodyPos(body: RAPIER.RigidBody): THREE.Vector3 {
  const t = body.translation();
  return new THREE.Vector3(t.x, t.y, t.z);
}

/** Change in angular velocity that turns a body towards a target: blend × (gain × rotation still needed − current). */
function steerDelta(body: RAPIER.RigidBody, target: THREE.Quaternion, gain: number, blend: number): THREE.Vector3 {
  const error = target.clone().multiply(bodyQuat(body).invert());
  if (error.w < 0) error.set(-error.x, -error.y, -error.z, -error.w);
  const w = Math.min(1, error.w);
  const angle = 2 * Math.acos(w);
  // Clamped: rounding can push w a hair past 1, and sqrt of a negative is NaN.
  const s = Math.sqrt(Math.max(0, 1 - w * w));
  const desired = s < 1e-4 ? new THREE.Vector3() : new THREE.Vector3(error.x, error.y, error.z).multiplyScalar((angle * gain) / s);
  const current = body.angvel();
  return desired.sub(new THREE.Vector3(current.x, current.y, current.z)).multiplyScalar(blend);
}

/**
 * Balance: turn a body towards a target orientation by nudging its angular velocity directly.
 * Nothing pushes back, as if the player were bracing against the ground. Used for the torso and head.
 */
function steer(body: RAPIER.RigidBody, target: THREE.Quaternion, gain: number, blend: number): void {
  const delta = steerDelta(body, target, gain, blend);
  const w = body.angvel();
  body.setAngvel({ x: w.x + delta.x, y: w.y + delta.y, z: w.z + delta.z }, true);
}

/**
 * Muscle: turn a limb towards a target orientation with a torque, pushing its parent the other way.
 * Unlike steer, this can't move the body as a whole, so limbs can't twist the pelvis or chest around.
 */
/**
 * How far the ball joints (spine, neck, hips) may bend, relative to the parent part (radians). Pitch is
 * about the parent's left-right axis: for limbs hanging down, positive swings forward; for the spine and
 * neck, positive tips backward. Roll is sideways and twist is about the part's own length. Ball joints
 * have no built-in limits, so these are enforced each tick by muscles pushing anything past a limit back.
 * Knees are real hinges instead (see HINGES).
 */
interface JointLimit {
  parent: PartName;
  pitch: [min: number, max: number];
  roll: number;
  twist: number;
  /** Most torque (N·m) holding the joint inside its limits while that hand holds something; unlimited if not set. */
  maxTorqueHolding?: number;
}

// Shoulders are left free: an arm raised overhead has no well-defined twist, and a limit there fights the
// arm instead of helping.
const JOINT_LIMITS: Partial<Record<PartName, JointLimit>> = {
  chest: { parent: "pelvis", pitch: [-1.45, 0.45], roll: 0.5, twist: 0.6 },
  head: { parent: "chest", pitch: [-0.9, 0.7], roll: 0.5, twist: 1.1 },
  thighL: { parent: "pelvis", pitch: [-0.6, 1.9], roll: 0.6, twist: 0.6 },
  thighR: { parent: "pelvis", pitch: [-0.6, 1.9], roll: 0.6, twist: 0.6 },
  // Elbows only fold forward. They stay ball joints, and while the hand is holding something the limit's
  // torque is capped: a stiffer elbow let the arms hold far more than HAND_STRENGTH, so heavy pieces got
  // light. Under too much load they give.
  forearmL: { parent: "upperArmL", pitch: [-0.1, 2.6], roll: Math.PI, twist: Math.PI, maxTorqueHolding: 25 },
  forearmR: { parent: "upperArmR", pitch: [-0.1, 2.6], roll: Math.PI, twist: Math.PI, maxTorqueHolding: 25 },
};
const LIMIT_GAIN = 40;
const LIMIT_BLEND = 1;

/**
 * Knees are hinges about the left-right axis with hard limits, so they physically can't bend the wrong way
 * (only fold back) or sideways. Same sign as JOINT_LIMITS pitch.
 */
const HINGES: Partial<Record<PartName, [min: number, max: number]>> = {
  shinL: [-2.5, 0.1],
  shinR: [-2.5, 0.1],
};
/** Knees never bend further than this to keep the feet on the ground (radians each way at hip and knee). */
const KNEE_BEND_MAX = 1.1;

export interface JointAngles {
  pitch: number;
  roll: number;
  twist: number;
}

/** Split a child's rotation relative to its parent into pitch, roll (swing) and twist about the child's length. */
export function jointAngles(parent: THREE.Quaternion, child: THREE.Quaternion): JointAngles {
  const rel = parent.clone().invert().multiply(child);
  if (rel.w < 0) rel.set(-rel.x, -rel.y, -rel.z, -rel.w);
  // Twist: the part of the rotation about local Y. Swing: what's left.
  const twistLength = Math.hypot(rel.y, rel.w);
  const twistQ = twistLength < 1e-6 ? new THREE.Quaternion() : new THREE.Quaternion(0, rel.y / twistLength, 0, rel.w / twistLength);
  const swing = rel.clone().multiply(twistQ.clone().invert());
  const twist = 2 * Math.atan2(twistQ.y, twistQ.w);
  const swingW = THREE.MathUtils.clamp(swing.w, -1, 1);
  const swingAngle = 2 * Math.acos(Math.abs(swingW));
  const s = Math.sqrt(Math.max(0, 1 - swingW * swingW));
  const sign = swingW < 0 ? -1 : 1;
  const pitch = s < 1e-6 ? 0 : ((sign * swing.x) / s) * swingAngle;
  const roll = s < 1e-6 ? 0 : ((sign * swing.z) / s) * swingAngle;
  return { pitch, roll, twist: Math.atan2(Math.sin(twist), Math.cos(twist)) };
}

/** The child rotation for these angles relative to the parent: the inverse of jointAngles. */
function fromJointAngles(parent: THREE.Quaternion, { pitch, roll, twist }: JointAngles): THREE.Quaternion {
  const swingVector = new THREE.Vector3(pitch, 0, roll);
  const swingAngle = swingVector.length();
  const swing = swingAngle < 1e-9 ? new THREE.Quaternion() : new THREE.Quaternion().setFromAxisAngle(swingVector.normalize(), swingAngle);
  const twistQ = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), twist);
  return parent.clone().multiply(swing).multiply(twistQ);
}

function flex(
  limb: RAPIER.RigidBody,
  parent: RAPIER.RigidBody,
  target: THREE.Quaternion,
  gain: number,
  blend: number,
  maxImpulse = Infinity,
): void {
  const delta = steerDelta(limb, target, gain, blend);
  const I = limb.effectiveAngularInertia();
  const torque = new THREE.Vector3(
    I.m11 * delta.x + I.m12 * delta.y + I.m13 * delta.z,
    I.m12 * delta.x + I.m22 * delta.y + I.m23 * delta.z,
    I.m13 * delta.x + I.m23 * delta.y + I.m33 * delta.z,
  );
  if (torque.length() > maxImpulse) torque.setLength(maxImpulse);
  limb.applyTorqueImpulse(torque, true);
  parent.applyTorqueImpulse(torque.negate(), true);
}

export class Ragdoll {
  readonly parts = new Map<PartName, Part>();
  readonly hands: Record<HandSide, Hand>;
  readonly totalMass: number;
  grounded = false;
  /** Horizontal speed of the pelvis. */
  speed = 0;
  private stride = 0;
  private jumpCooldown = 0;
  /** Seconds on the ground since last landing. */
  private groundedFor = 0;
  /** From launching a dive until getting back up after landing. */
  diving = false;
  /** Already dived during this jump. */
  private diveUsed = false;
  /** 0 (limp) to 1 (fully upright); see BALANCE_RECOVER. */
  balance = 1;
  /** Jump was held last tick, so a dive needs a fresh press. */
  private jumpHeld = false;
  /** Whether an arm was climbing last tick (see control); stops crouching and allows climbing moves. */
  private climbingNow = false;

  /**
   * @param isClimbable which solid bodies a hand can haul the player up on. The sim excludes the flat
   *   ground, so touching the floor while bending over doesn't push the player up.
   */
  constructor(
    private readonly world: RAPIER.World,
    spawn: THREE.Vector3,
    yaw: number,
    private readonly isClimbable: (body: RAPIER.RigidBody) => boolean = () => true,
  ) {
    const facing = quatFromAxisAngle(UP, yaw);
    const place = (offset: [number, number, number]) => new THREE.Vector3(...offset).applyQuaternion(facing).add(spawn);

    let total = 0;
    for (const [name, spec] of Object.entries(PARTS) as [PartName, PartSpec][]) {
      const p = place(spec.offset);
      const body = world.createRigidBody(
        RAPIER.RigidBodyDesc.dynamic()
          .setTranslation(p.x, p.y, p.z)
          .setRotation(facing)
          .setLinearDamping(0.1)
          .setAngularDamping(ARM_PARTS.has(name) ? 4 : 1)
          .setCcdEnabled(name === "forearmL" || name === "forearmR"),
      );
      const { shape } = spec;
      const desc = (shape.type === "ball" ? RAPIER.ColliderDesc.ball(shape.radius) : RAPIER.ColliderDesc.capsule(shape.halfHeight, shape.radius))
        .setMass(spec.mass)
        .setFriction(ARM_PARTS.has(name) ? ARM_FRICTION : 0.8)
        .setActiveHooks(RAPIER.ActiveHooks.FILTER_CONTACT_PAIRS);
      // Legs collide with nothing.
      if (!spec.solid) desc.setCollisionGroups(0);
      const collider = world.createCollider(desc, body);
      this.parts.set(name, { name, body, collider, shape });
      total += spec.mass;
    }
    this.totalMass = total;

    for (const [parentName, childName, at] of JOINTS) {
      const parent = this.part(parentName);
      const child = this.part(childName);
      const anchor = new THREE.Vector3(...at);
      const a1 = anchor.clone().sub(new THREE.Vector3(...PARTS[parentName].offset));
      const a2 = anchor.clone().sub(new THREE.Vector3(...PARTS[childName].offset));
      const hinge = HINGES[childName];
      const data = hinge ? RAPIER.JointData.revolute(a1, a2, X_AXIS) : RAPIER.JointData.spherical(a1, a2);
      const joint = world.createImpulseJoint(data, parent.body, child.body, true);
      joint.setContactsEnabled(false);
      if (hinge) (joint as RAPIER.RevoluteImpulseJoint).setLimits(hinge[0], hinge[1]);
    }

    this.hands = {
      left: { side: "left", forearm: this.part("forearmL").body, hold: null, reaching: false, blocked: false, settledTicks: 0, strain: 0, force: new THREE.Vector3(), target: null },
      right: { side: "right", forearm: this.part("forearmR").body, hold: null, reaching: false, blocked: false, settledTicks: 0, strain: 0, force: new THREE.Vector3(), target: null },
    };
  }

  part(name: PartName): Part {
    return this.parts.get(name)!;
  }

  owns(collider: RAPIER.Collider): boolean {
    for (const part of this.parts.values()) if (part.collider.handle === collider.handle) return true;
    return false;
  }

  /** Where the feet would be if standing straight: pelvis position minus standing height. */
  feet(out = new THREE.Vector3()): THREE.Vector3 {
    const t = this.part("pelvis").body.translation();
    return out.set(t.x, t.y - STAND_HEIGHT, t.z);
  }

  handPosition(side: HandSide): THREE.Vector3 {
    const forearm = this.hands[side].forearm;
    return HAND_LOCAL.clone().applyQuaternion(bodyQuat(forearm)).add(bodyPos(forearm));
  }

  /** Apply this tick's balance, movement and arm forces. Call before world.step(). */
  control(input: PlayerInput, dt: number): void {
    const own = (c: RAPIER.Collider) => !this.owns(c);
    const pelvis = this.part("pelvis").body;
    const chest = this.part("chest").body;
    const pelvisPos = bodyPos(pelvis);

    // How far down the player is looking: 0 level or up, 1 straight down.
    const lookDown = THREE.MathUtils.clamp(-input.pitch / 1.2, 0, 1);
    // Looking down while holding on to something solid is pulling yourself up, not crouching.
    const climbing = this.climbingNow;
    const crouch = climbing ? 0 : lookDown * MAX_CROUCH;
    // Less bending while climbing: the hips swing back as the legs hang, and the spine would fold double.
    const bend = lookDown * MAX_BEND * (climbing ? 0.5 : 1);
    const facing = quatFromAxisAngle(UP, input.yaw);

    // Where the player wants to move.
    const forward = new THREE.Vector3(-Math.sin(input.yaw), 0, -Math.cos(input.yaw));
    const right = new THREE.Vector3(-forward.z, 0, forward.x);
    const wish = forward.multiplyScalar(input.moveZ).addScaledVector(right, input.moveX);
    if (wish.lengthSq() > 1) wish.normalize();

    // Ground spring under the pelvis.
    let hit = this.world.castRay(new RAPIER.Ray(pelvisPos, DOWN), GROUND_REACH + 0.3, true, undefined, undefined, undefined, undefined, own);
    let groundDistance = hit ? hit.timeOfImpact : Infinity;
    if (climbing && wish.lengthSq() > 0) {
      // Mantling: a ledge top just ahead and not far above the hips counts as ground to stand up onto.
      const origin = pelvisPos.clone().addScaledVector(wish.clone().normalize(), MANTLE_PROBE_AHEAD);
      origin.y += MANTLE_PROBE_ABOVE;
      const probe = this.world.castRay(new RAPIER.Ray(origin, DOWN), MANTLE_PROBE_ABOVE + GROUND_REACH, true, undefined, undefined, undefined, undefined, own);
      // Starting inside something (a wall face) finds nothing to stand on.
      if (probe && probe.timeOfImpact > 0 && probe.timeOfImpact - MANTLE_PROBE_ABOVE < groundDistance) {
        hit = probe;
        groundDistance = probe.timeOfImpact - MANTLE_PROBE_ABOVE;
      }
    }
    this.grounded = groundDistance <= GROUND_REACH;
    const v = pelvis.linvel();
    this.balance = Math.min(1, this.balance + dt / BALANCE_RECOVER);
    if (this.grounded && this.balance < SPRAWLED_BALANCE) {
      // Sprawled on the floor after a dive: scrub off sliding speed.
      for (const part of this.parts.values()) {
        const lv = part.body.linvel();
        part.body.setLinvel({ x: lv.x * (1 - DOWN_FRICTION), y: lv.y, z: lv.z * (1 - DOWN_FRICTION) }, true);
      }
    }

    // No ground spring while diving or lying down; it comes back with balance, so the player gets up slowly.
    if (this.grounded && !this.diving && this.balance > 0) {
      const lift = this.totalMass * (GRAVITY + HOVER_STIFFNESS * (STAND_HEIGHT - crouch - groundDistance) - HOVER_DAMPING * v.y);
      const force = THREE.MathUtils.clamp(lift, 0, this.totalMass * GRAVITY * 3) * this.balance;
      pelvis.applyImpulse({ x: 0, y: force * dt, z: 0 }, true);
      // Standing on something loose pushes it down.
      const under = hit!.collider.parent();
      if (under?.isDynamic()) under.applyImpulseAtPoint({ x: 0, y: -force * dt * 0.5, z: 0 }, { x: pelvisPos.x, y: pelvisPos.y - groundDistance, z: pelvisPos.z }, true);
    }

    // Walking: accelerate the pelvis towards the wished velocity.
    wish.multiplyScalar(climbing ? CLIMB_SPEED : input.run ? RUN_SPEED : WALK_SPEED);
    // No steering mid-dive; walking comes back gradually as the player gets up.
    const control = this.diving ? 0 : Math.max(0.25, this.balance);
    const accel = control * (this.grounded ? GROUND_ACCEL : climbing ? CLIMB_ACCEL : AIR_ACCEL);
    pelvis.applyImpulse(
      { x: (wish.x - v.x) * accel * this.totalMass * dt, y: 0, z: (wish.z - v.z) * accel * this.totalMass * dt },
      true,
    );
    this.speed = Math.hypot(v.x, v.z);

    this.jumpCooldown = Math.max(0, this.jumpCooldown - dt);
    this.groundedFor = this.grounded ? this.groundedFor + dt : 0;
    const jumpPressed = input.jump && !this.jumpHeld;
    this.jumpHeld = input.jump;
    if (this.grounded && !this.diving) this.diveUsed = false;

    if (this.diving) {
      // Landed: start getting straight back up.
      if (groundDistance <= DIVE_LANDED_HEIGHT) {
        this.diving = false;
        this.balance = 0;
      }
    } else if (jumpPressed && !this.grounded && !climbing && !this.diveUsed && this.highEnoughToDive(pelvisPos)) {
      const ahead = new THREE.Vector3(-Math.sin(input.yaw), 0, -Math.cos(input.yaw));
      for (const part of this.parts.values()) {
        const lv = part.body.linvel();
        const flat = new THREE.Vector3(lv.x, 0, lv.z).addScaledVector(ahead, DIVE_SPEED);
        if (flat.length() > DIVE_MAX_SPEED) flat.setLength(DIVE_MAX_SPEED);
        part.body.setLinvel({ x: flat.x, y: Math.max(lv.y, 0) + DIVE_LIFT, z: flat.z }, true);
      }
      this.diving = true;
      this.diveUsed = true;
    }

    const canJump = !this.diving && this.balance >= JUMP_BALANCE && this.jumpCooldown === 0 && this.groundedFor >= JUMP_LAND_DELAY;
    if (input.jump && this.grounded && canJump) {
      for (const part of this.parts.values()) {
        const lv = part.body.linvel();
        part.body.setLinvel({ x: lv.x, y: Math.max(lv.y, 0) + JUMP_SPEED, z: lv.z }, true);
      }
      this.jumpCooldown = JUMP_COOLDOWN;
    }

    // Posture. Diving tips the whole body forward towards flat, head up looking ahead.
    const flat = facing.clone().multiply(quatFromAxisAngle(X_AXIS, -DIVE_TILT));
    const bent = facing.clone().multiply(quatFromAxisAngle(X_AXIS, -bend));
    if (this.diving) {
      steer(pelvis, flat, 8, 0.3);
      steer(chest, flat, 8, 0.3);
      steer(this.part("head").body, facing.clone().multiply(quatFromAxisAngle(X_AXIS, -DIVE_TILT + 0.45)), 8, 0.3);
    } else {
      // Scaled by balance, so getting up after a dive or a climb takes a moment.
      const b = this.balance;
      steer(pelvis, facing, 14, 0.4 * b);
      steer(chest, bent, 14, 0.5 * b);
      steer(this.part("head").body, bent.clone().multiply(quatFromAxisAngle(X_AXIS, Math.max(input.pitch, -0.3) * 0.6)), 10, 0.3 * b);
    }

    // Legs: swing with distance travelled, knees bend when crouching. Aimed relative to the upright facing
    // direction, so they stay under the hips when the body bends over; muscles push back on the pelvis, so
    // they can't twist it.
    this.stride += (this.grounded ? this.speed : 0) * STRIDE_PER_METRE * dt;
    // In the air the legs just hang.
    const swing = this.grounded ? Math.min(this.speed / WALK_SPEED, 1) * SHUFFLE_SWING : 0;
    for (const [thigh, shin, phase] of [
      ["thighL", "shinL", 0],
      ["thighR", "shinR", Math.PI],
    ] as const) {
      const s = Math.sin(this.stride + phase) * swing;
      const knee = Math.max(0, -Math.cos(this.stride + phase)) * swing * SHUFFLE_KNEE;
      // Knees bend just enough to keep the feet on the ground: thigh tipped forward and shin back by the
      // same angle. Uses how high the hips actually are when standing on something.
      const hipHeight = this.grounded ? groundDistance - HIP_BELOW_PELVIS : LEG_LENGTH - crouch;
      const kneeBend = Math.min(KNEE_BEND_MAX, Math.acos(THREE.MathUtils.clamp(hipHeight / LEG_LENGTH, 0, 1)));
      const hip = s + kneeBend;
      const thighBody = this.part(thigh).body;
      if (this.diving) {
        // Legs stretched out straight behind.
        flex(thighBody, pelvis, flat, 20, 0.8);
        flex(this.part(shin).body, thighBody, flat, 20, 0.8);
        continue;
      }
      flex(thighBody, pelvis, facing.clone().multiply(quatFromAxisAngle(X_AXIS, hip)), 20, 0.8);
      flex(this.part(shin).body, thighBody, facing.clone().multiply(quatFromAxisAngle(X_AXIS, s - knee - kneeBend)), 20, 0.8);
    }

    // Arms.
    const aim = lookDirection(input.yaw, input.pitch);
    const chestQuat = bodyQuat(chest);
    const diveArms = facing.clone().multiply(new THREE.Quaternion().setFromUnitVectors(DOWN, DIVE_ARMS));
    const wasClimbing = this.climbingNow;
    this.climbingNow = false;
    for (const hand of Object.values(this.hands)) {
      hand.reaching = hand.side === "left" ? input.grabLeft : input.grabRight;
      const sign = hand.side === "left" ? -1 : 1;
      const upper = this.part(hand.side === "left" ? "upperArmL" : "upperArmR").body;

      hand.strain = 0;
      hand.force.set(0, 0, 0);
      hand.target = null;
      if (!hand.reaching) {
        // Hang loose, or stretch out ahead while diving so the body doesn't land on its own arms.
        const rest = this.diving ? diveArms : facing;
        flex(upper, chest, rest, HANG_GAIN, HANG_BLEND, ARM_AIM_TORQUE * dt);
        flex(hand.forearm, upper, rest, HANG_GAIN, HANG_BLEND, ARM_AIM_TORQUE * dt);
        continue;
      }

      const shoulder = new THREE.Vector3(sign * SHOULDER_X, SHOULDER_Y - CHEST_Y, 0).applyQuaternion(chestQuat).add(bodyPos(chest));
      const tip = this.handPosition(hand.side);
      // A climbing hold only lifts the body while the player looks down to pull. Looking level or up, the
      // hand just holds on: grabbing a wall shouldn't float anyone up it.
      const climbingHand = !!hand.hold?.climbing && lookDown > 0;
      if (hand.hold?.climbing && !climbingHand) {
        flex(upper, chest, facing, HANG_GAIN, HANG_BLEND, ARM_AIM_TORQUE * dt);
        flex(hand.forearm, upper, facing, HANG_GAIN, HANG_BLEND, ARM_AIM_TORQUE * dt);
        hand.target = tip;
        continue;
      }
      if (climbingHand) this.climbingNow = true;
      let toward: THREE.Vector3;
      let reach: number;
      if (climbingHand) {
        // A stiff lever from the stuck hand, pointing where the player looks. The further down they look,
        // the more it straightens to point down, so the body comes up over the hands rather than behind them.
        const lean = 1 - (1 - MANTLE_LEAN) * lookDown;
        toward = new THREE.Vector3(aim.x * lean, aim.y, aim.z * lean).normalize();
        reach = ARM_LENGTH + (MANTLE_REACH - ARM_LENGTH) * lookDown;
      } else {
        // Straight out from the shoulder the way the player faces, tilted up or down with where they look.
        // Both arms stay parallel rather than turning in towards the crosshair.
        toward = aim;
        reach = ARM_LENGTH;
        if (!hand.hold) {
          // Something closer than arm's length along that line: put the hand right where the line meets it.
          const blocked = this.world.castRay(new RAPIER.Ray(shoulder, aim), ARM_LENGTH, true, undefined, undefined, undefined, undefined, own);
          if (blocked) reach = blocked.timeOfImpact;
        }
      }
      const target = shoulder.clone().addScaledVector(toward, reach);
      hand.target = target.clone();
      // Build the arm rotation in the body's frame, so pointing an arm doesn't twist it relative to the chest.
      const localToward = toward.clone().applyQuaternion(facing.clone().invert());
      const pointing = facing.clone().multiply(new THREE.Quaternion().setFromUnitVectors(DOWN, localToward));
      const stiffness = climbingHand ? 0.5 * lookDown : 0.3;
      flex(upper, chest, pointing, 14, stiffness, ARM_AIM_TORQUE * dt);
      flex(hand.forearm, upper, pointing, 14, stiffness, ARM_AIM_TORQUE * dt);

      // Pull the hand towards the target, and the chest the opposite way.
      const fv = hand.forearm.linvel();
      const cv = chest.linvel();
      const handVelocity = new THREE.Vector3(fv.x - cv.x, fv.y - cv.y, fv.z - cv.z);
      const force = target
        .sub(tip)
        .multiplyScalar(ARM_GAIN)
        .sub(handVelocity)
        .multiplyScalar((ARM_MASS * ARM_BLEND) / dt);
      // Pulling up gets stronger the further down the player looks.
      const strength = climbingHand ? CLIMB_STRENGTH * lookDown : HAND_STRENGTH;
      if (force.length() > strength) force.setLength(strength);
      hand.strain = force.length() / strength;
      hand.force.copy(force);
      force.multiplyScalar(dt);
      hand.forearm.applyImpulseAtPoint(force, tip, true);
      chest.applyImpulseAtPoint(force.negate(), shoulder, true);
    }
    this.enforceJointLimits(dt);

    // Just finished hauling up onto something: stay hunched over for a moment rather than snapping upright.
    if (wasClimbing && !this.climbingNow) this.balance = Math.min(this.balance, CLIMB_BALANCE);
  }

  /** Push any joint bent past its limit back inside it (see JOINT_LIMITS). */
  private enforceJointLimits(dt: number): void {
    for (const [name, limit] of Object.entries(JOINT_LIMITS) as [PartName, JointLimit][]) {
      const child = this.part(name).body;
      const parent = this.part(limit.parent).body;
      const parentQuat = bodyQuat(parent);
      const angles = jointAngles(parentQuat, bodyQuat(child));
      const clamped = {
        pitch: THREE.MathUtils.clamp(angles.pitch, limit.pitch[0], limit.pitch[1]),
        roll: THREE.MathUtils.clamp(angles.roll, -limit.roll, limit.roll),
        twist: THREE.MathUtils.clamp(angles.twist, -limit.twist, limit.twist),
      };
      if (clamped.pitch === angles.pitch && clamped.roll === angles.roll && clamped.twist === angles.twist) continue;
      const holding = Object.values(this.hands).some((hand) => hand.forearm === child && hand.hold);
      const maxTorque = holding ? (limit.maxTorqueHolding ?? Infinity) : Infinity;
      flex(child, parent, fromJointAngles(parentQuat, clamped), LIMIT_GAIN, LIMIT_BLEND, maxTorque * dt);
    }
  }

  /** Whether the feet are at least DIVE_MIN_HEIGHT above whatever is below. */
  private highEnoughToDive(pelvisPos: THREE.Vector3): boolean {
    const below = this.world.castRay(
      new RAPIER.Ray(pelvisPos, DOWN),
      STAND_HEIGHT + DIVE_MIN_HEIGHT,
      true,
      undefined,
      undefined,
      undefined,
      undefined,
      (c) => !this.owns(c),
    );
    return !below;
  }

  /** Hauling up on something solid (terrain, or a snapped or locked piece) by looking down. */
  climbing(): boolean {
    return this.climbingNow;
  }

  /** After the physics step: grab with reaching hands that touch something, let go with released ones. */
  updateGrips(canGrab: (collider: RAPIER.Collider) => boolean): void {
    for (const hand of Object.values(this.hands)) {
      if (!hand.reaching) {
        this.release(hand.side);
        hand.blocked = false;
        continue;
      }
      if (hand.hold || hand.blocked) continue;
      const tip = this.handPosition(hand.side);
      // Don't grab things the hand only brushes past on the way to where it's reaching.
      const arrived = !!hand.target && tip.distanceTo(hand.target) <= GRAB_ARRIVED;
      const hv = hand.forearm.linvel();
      const cv = this.part("chest").body.linvel();
      const still = Math.hypot(hv.x - cv.x, hv.y - cv.y, hv.z - cv.z) <= GRAB_SETTLED_SPEED;
      hand.settledTicks = still ? hand.settledTicks + 1 : 0;
      if (!arrived && hand.settledTicks < GRAB_SETTLED_TICKS) continue;
      const touched = this.world.intersectionWithShape(
        tip,
        { x: 0, y: 0, z: 0, w: 1 },
        new RAPIER.Ball(HAND_GRAB_RADIUS),
        undefined,
        undefined,
        undefined,
        undefined,
        (c) => !this.owns(c) && canGrab(c),
      );
      const body = touched?.parent();
      if (touched && body) this.attach(hand, touched, body, tip);
    }
  }

  /**
   * Stick a hand to a body at a world point with a ball joint: the hand stays pinned to that exact spot
   * (carried things swing from it; on a climbing hold the arm levers the body around it).
   */
  attach(hand: Hand, collider: RAPIER.Collider, body: RAPIER.RigidBody, point: THREE.Vector3): void {
    this.release(hand.side);
    const local = point.clone().sub(bodyPos(body)).applyQuaternion(bodyQuat(body).invert());
    const joint = this.world.createImpulseJoint(RAPIER.JointData.spherical(HAND_LOCAL, local), hand.forearm, body, true);
    const climbing = !body.isDynamic() && this.isClimbable(body) && this.climbingGrab(point);
    hand.hold = { joint, body, collider, climbing };
  }

  /** Whether a grab at this point would be a climb: reaching up above the shoulders, or off the ground. */
  private climbingGrab(point: THREE.Vector3): boolean {
    const chest = this.part("chest").body;
    const shoulderY = new THREE.Vector3(0, SHOULDER_Y - CHEST_Y, 0).applyQuaternion(bodyQuat(chest)).y + chest.translation().y;
    return !this.grounded || point.y > shoulderY - 0.1;
  }

  /** @param block keep the hand from grabbing again until its button is released. */
  release(side: HandSide, block = false): void {
    const hand = this.hands[side];
    if (block) hand.blocked = true;
    if (!hand.hold) return;
    this.world.removeImpulseJoint(hand.hold.joint, true);
    hand.hold = null;
  }

  /** The followed parts' poses and velocities (see FOLLOWED_PARTS), to send to the host. */
  readPose(): number[] {
    const out: number[] = [];
    const r = (n: number) => Math.round(n * 1000) / 1000;
    for (const name of FOLLOWED_PARTS) {
      const body = this.part(name).body;
      const p = body.translation();
      const q = body.rotation();
      const v = body.linvel();
      const w = body.angvel();
      out.push(r(p.x), r(p.y), r(p.z), r(q.x), r(q.y), r(q.z), r(q.w), r(v.x), r(v.y), r(v.z), r(w.x), r(w.y), r(w.z));
    }
    return out;
  }

  /**
   * Make the followed parts track a pose from readPose by setting their velocities: they move as the
   * joiner's own body did, but still push into (and are held back by) whatever's around them here. Call
   * after control() and before world.step().
   */
  followPose(pose: number[]): void {
    if (pose.length !== FOLLOWED_PARTS.length * POSE_STRIDE) return;
    const pelvis = bodyPos(this.part("pelvis").body);
    const gap = new THREE.Vector3(pose[0], pose[1], pose[2]).sub(pelvis);
    if (gap.length() > FOLLOW_SNAP_DISTANCE) this.teleport(gap);

    FOLLOWED_PARTS.forEach((name, i) => {
      const o = i * POSE_STRIDE;
      const body = this.part(name).body;
      const target = new THREE.Vector3(pose[o], pose[o + 1], pose[o + 2]);
      const v = target.sub(bodyPos(body)).multiplyScalar(FOLLOW_GAIN).add(new THREE.Vector3(pose[o + 7], pose[o + 8], pose[o + 9]));
      body.setLinvel(v, true);
      const error = new THREE.Quaternion(pose[o + 3], pose[o + 4], pose[o + 5], pose[o + 6]).multiply(bodyQuat(body).invert());
      if (error.w < 0) error.set(-error.x, -error.y, -error.z, -error.w);
      const w = Math.min(1, error.w);
      const s = Math.sqrt(Math.max(0, 1 - w * w));
      const turn = s < 1e-4 ? new THREE.Vector3() : new THREE.Vector3(error.x, error.y, error.z).multiplyScalar((2 * Math.acos(w) * FOLLOW_GAIN) / s);
      body.setAngvel(turn.add(new THREE.Vector3(pose[o + 10], pose[o + 11], pose[o + 12])), true);
    });
  }

  /** Move the whole body by an offset, stopping it dead. */
  teleport(offset: THREE.Vector3): void {
    for (const part of this.parts.values()) {
      const p = part.body.translation();
      part.body.setTranslation({ x: p.x + offset.x, y: p.y + offset.y, z: p.z + offset.z }, true);
      part.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
      part.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    }
  }

  dispose(): void {
    this.release("left");
    this.release("right");
    for (const part of this.parts.values()) this.world.removeRigidBody(part.body);
  }
}

import * as THREE from "three";
import type { SlotDef, Vec3 } from "./level";
import { eulerDegrees } from "./piece";

/**
 * A piece snaps if its centre is this close to an open slot of its kind: a share of its longest side, so
 * a big panel that visibly covers most of its ghost counts as there, with a minimum for small pieces...
 */
const SNAP_DISTANCE_SHARE = 0.5;
const SNAP_DISTANCE_MIN = 0.6;
export const SNAP_ANGLE = THREE.MathUtils.degToRad(30);
/** ...and a snapped piece comes loose if it gets knocked this far out. */
export const UNSNAP_DISTANCE = 0.35;
export const UNSNAP_ANGLE = THREE.MathUtils.degToRad(35);

/** A box looks the same after a half turn about any of its axes, so all four of these count as aligned. */
const BOX_SYMMETRIES = [
  new THREE.Quaternion(),
  new THREE.Quaternion(1, 0, 0, 0),
  new THREE.Quaternion(0, 1, 0, 0),
  new THREE.Quaternion(0, 0, 1, 0),
];

export function snapDistance(size: Vec3): number {
  return Math.max(SNAP_DISTANCE_MIN, SNAP_DISTANCE_SHARE * Math.max(...size));
}

/** Smallest rotation (radians) between two box orientations, ignoring which way round the box is. */
export function boxAngleBetween(a: THREE.Quaternion, b: THREE.Quaternion): number {
  let best = Math.PI;
  const candidate = new THREE.Quaternion();
  for (const symmetry of BOX_SYMMETRIES) {
    candidate.copy(b).multiply(symmetry);
    best = Math.min(best, a.angleTo(candidate));
  }
  return best;
}

export interface SlotTransform {
  position: THREE.Vector3;
  quaternion: THREE.Quaternion;
}

export function slotTransform(slot: SlotDef): SlotTransform {
  return { position: new THREE.Vector3(...slot.position), quaternion: eulerDegrees(slot.rotation) };
}

/** Whether a piece at this pose is close enough to the slot to snap into it. */
export function withinSnap(position: THREE.Vector3, rotation: THREE.Quaternion, slot: SlotDef, maxDistance: number): boolean {
  const target = slotTransform(slot);
  return (
    position.distanceTo(target.position) <= maxDistance &&
    boxAngleBetween(rotation, target.quaternion) <= SNAP_ANGLE
  );
}

/** Whether a snapped piece has been knocked far enough out of its slot to come loose. */
export function knockedOut(position: THREE.Vector3, rotation: THREE.Quaternion, slot: SlotDef): boolean {
  const target = slotTransform(slot);
  return (
    position.distanceTo(target.position) > UNSNAP_DISTANCE ||
    boxAngleBetween(rotation, target.quaternion) > UNSNAP_ANGLE
  );
}

/**
 * The nearest slot this piece can snap into: same kind, empty, everything it rests on already placed,
 * and within snapping tolerance.
 */
export function findSnapSlot(
  kind: string,
  maxDistance: number,
  position: THREE.Vector3,
  rotation: THREE.Quaternion,
  slots: Iterable<SlotDef>,
  isFilled: (slotId: string) => boolean,
): SlotDef | null {
  let best: SlotDef | null = null;
  let bestDistance = Infinity;
  for (const slot of slots) {
    if (slot.kind !== kind || isFilled(slot.id)) continue;
    if (!(slot.restsOn ?? []).every(isFilled)) continue;
    if (!withinSnap(position, rotation, slot, maxDistance)) continue;
    const distance = position.distanceTo(new THREE.Vector3(...slot.position));
    if (distance < bestDistance) {
      best = slot;
      bestDistance = distance;
    }
  }
  return best;
}

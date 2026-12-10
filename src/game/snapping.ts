import * as THREE from "three";
import type { SlotDef, Vec3 } from "./level";
import { eulerDegrees } from "./piece";

/**
 * A piece snaps if its centre is this close to an open slot of its kind: a share of its longest side, so
 * a big panel that visibly covers most of its ghost counts as there, with a minimum for small pieces.
 */
const SNAP_DISTANCE_SHARE = 0.5;
const SNAP_DISTANCE_MIN = 0.6;
/** How far off (in any direction) a piece can be from an orientation that fits its slot. */
export const SNAP_ANGLE = THREE.MathUtils.degToRad(35);
/** Sides within this much of each other (m) count as the same length. */
const SAME_LENGTH = 0.01;

export function snapDistance(size: Vec3): number {
  return Math.max(SNAP_DISTANCE_MIN, SNAP_DISTANCE_SHARE * Math.max(...size));
}

const symmetryCache = new Map<string, THREE.Quaternion[]>();

/**
 * Every rotation that leaves a box of this size filling the same space: a flat plank can be flipped over
 * or turned end to end, a square panel can also be turned a quarter, and a cube can sit any of 24 ways.
 * These are the 90° rotations that only swap axes of equal length.
 */
export function boxSymmetries(size: Vec3): THREE.Quaternion[] {
  const key = size.join(",");
  const cached = symmetryCache.get(key);
  if (cached) return cached;

  const axes = [new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1)];
  const permutations = [
    [0, 1, 2],
    [0, 2, 1],
    [1, 0, 2],
    [1, 2, 0],
    [2, 0, 1],
    [2, 1, 0],
  ];
  const symmetries: THREE.Quaternion[] = [];
  for (const perm of permutations) {
    // Local axis i ends up along axis perm[i], so those sides must be the same length.
    if (perm.some((to, from) => Math.abs(size[from] - size[to]) > SAME_LENGTH)) continue;
    for (let signs = 0; signs < 8; signs++) {
      const columns = perm.map((to, i) => axes[to].clone().multiplyScalar(signs & (1 << i) ? -1 : 1));
      const matrix = new THREE.Matrix4().makeBasis(columns[0], columns[1], columns[2]);
      // Skip mirror images: only real rotations.
      if (matrix.determinant() < 0) continue;
      symmetries.push(new THREE.Quaternion().setFromRotationMatrix(matrix));
    }
  }
  symmetryCache.set(key, symmetries);
  return symmetries;
}

/**
 * The orientation that fits the slot (any symmetry of the box) closest to the piece's current one,
 * and how far off it is in radians.
 */
export function nearestFit(
  rotation: THREE.Quaternion,
  slotRotation: THREE.Quaternion,
  size: Vec3,
): { rotation: THREE.Quaternion; angle: number } {
  let best = slotRotation.clone();
  let bestAngle = Infinity;
  for (const symmetry of boxSymmetries(size)) {
    const candidate = slotRotation.clone().multiply(symmetry);
    const angle = rotation.angleTo(candidate);
    if (angle < bestAngle) {
      best = candidate;
      bestAngle = angle;
    }
  }
  return { rotation: best, angle: bestAngle };
}

export interface SlotTransform {
  position: THREE.Vector3;
  quaternion: THREE.Quaternion;
}

export function slotTransform(slot: SlotDef): SlotTransform {
  return { position: new THREE.Vector3(...slot.position), quaternion: eulerDegrees(slot.rotation) };
}

export interface SnapTarget {
  slot: SlotDef;
  /** The orientation the piece snaps to: whichever way round fits that is closest to how it arrived. */
  rotation: THREE.Quaternion;
}

/**
 * The nearest slot this piece can snap into: same kind, empty, everything it rests on already placed,
 * within snapping distance, and lined up with any orientation that fits.
 */
export function findSnapSlot(
  kind: string,
  size: Vec3,
  position: THREE.Vector3,
  rotation: THREE.Quaternion,
  slots: Iterable<SlotDef>,
  isFilled: (slotId: string) => boolean,
): SnapTarget | null {
  const maxDistance = snapDistance(size);
  let best: SnapTarget | null = null;
  let bestDistance = Infinity;
  for (const slot of slots) {
    if (slot.kind !== kind || isFilled(slot.id)) continue;
    if (!(slot.restsOn ?? []).every(isFilled)) continue;
    const target = slotTransform(slot);
    const distance = position.distanceTo(target.position);
    if (distance > maxDistance || distance >= bestDistance) continue;
    const fit = nearestFit(rotation, target.quaternion, size);
    if (fit.angle > SNAP_ANGLE) continue;
    best = { slot, rotation: fit.rotation };
    bestDistance = distance;
  }
  return best;
}

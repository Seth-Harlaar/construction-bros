import * as THREE from "three";

/** Over-the-shoulder offset from the player's head, before rotating by yaw/pitch. */
const SHOULDER_OFFSET = new THREE.Vector3(0.9, 0.45, 4.2);
export const HEAD_HEIGHT = 1.15;
/** The camera never goes lower than this above the player's feet, so looking up can't put it underground. */
const MIN_CAMERA_HEIGHT = 0.3;

export interface CameraPose {
  position: THREE.Vector3;
  direction: THREE.Vector3;
}

export function lookDirection(yaw: number, pitch: number, out = new THREE.Vector3()): THREE.Vector3 {
  return out.set(-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch));
}

/**
 * Where the third-person camera sits for a player. The host uses this too, so the aim ray
 * it casts for grabbing matches the crosshair the player sees.
 */
export function cameraPose(feet: THREE.Vector3, yaw: number, pitch: number): CameraPose {
  const rotation = new THREE.Euler(pitch, yaw, 0, "YXZ");
  const boom = SHOULDER_OFFSET.clone().applyEuler(rotation);
  // Looking up swings the camera down; pull it in along the boom rather than letting it go below the feet.
  const lowest = MIN_CAMERA_HEIGHT - HEAD_HEIGHT;
  if (boom.y < lowest) boom.multiplyScalar(lowest / boom.y);
  const position = boom.add(feet).setY(boom.y + HEAD_HEIGHT);
  return { position, direction: lookDirection(yaw, pitch) };
}

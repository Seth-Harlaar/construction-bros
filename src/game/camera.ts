import * as THREE from "three";

/** Over-the-shoulder offset from the player's head, before rotating by yaw/pitch. */
const SHOULDER_OFFSET = new THREE.Vector3(0.9, 0.45, 4.2);
export const HEAD_HEIGHT = 1.15;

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
  const position = SHOULDER_OFFSET.clone().applyEuler(rotation);
  position.add(feet).setY(position.y + HEAD_HEIGHT);
  return { position, direction: lookDirection(yaw, pitch) };
}

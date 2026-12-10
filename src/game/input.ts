/**
 * Everything the simulation needs from one player for one tick.
 * Clients will send this to the host over the network, so keep it small and plain.
 */
export interface PlayerInput {
  /** Strafe, -1 (left) to 1 (right). */
  moveX: number;
  /** Forward/back, -1 (back) to 1 (forward). */
  moveZ: number;
  jump: boolean;
  run: boolean;
  /** Look direction in radians. Yaw 0 faces -Z. */
  yaw: number;
  pitch: number;
  /** Left mouse held. */
  grab: boolean;
  /** E held: lock or unlock the piece being aimed at. */
  interact: boolean;
  /** Scroll steps since the last tick, used to spin a held piece. */
  rotate: number;
}

export function emptyInput(): PlayerInput {
  return {
    moveX: 0,
    moveZ: 0,
    jump: false,
    run: false,
    yaw: 0,
    pitch: 0,
    grab: false,
    interact: false,
    rotate: 0,
  };
}

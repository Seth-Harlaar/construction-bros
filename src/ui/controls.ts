import { emptyInput, type PlayerInput } from "../game/input";

const MOUSE_SENSITIVITY = 0.0025;
const MAX_PITCH = 1.2;

/** Turns keyboard and mouse into a PlayerInput each tick. Click the canvas to capture the mouse. */
export class Controls {
  private readonly keys = new Set<string>();
  private yaw = 0;
  private pitch = -0.2;
  private grab = false;
  private rotate = 0;

  constructor(private readonly canvas: HTMLElement) {
    canvas.addEventListener("click", () => {
      if (!this.locked) canvas.requestPointerLock();
    });
    window.addEventListener("keydown", (e) => {
      this.keys.add(e.code);
      if (e.code === "Space" || e.code === "Tab") e.preventDefault();
    });
    window.addEventListener("keyup", (e) => this.keys.delete(e.code));
    window.addEventListener("blur", () => {
      this.keys.clear();
      this.grab = false;
    });
    document.addEventListener("mousemove", (e) => {
      if (!this.locked) return;
      this.yaw -= e.movementX * MOUSE_SENSITIVITY;
      this.pitch = Math.max(-MAX_PITCH, Math.min(MAX_PITCH, this.pitch - e.movementY * MOUSE_SENSITIVITY));
    });
    document.addEventListener("mousedown", (e) => {
      if (this.locked && e.button === 0) this.grab = true;
    });
    document.addEventListener("mouseup", (e) => {
      if (e.button === 0) this.grab = false;
    });
    document.addEventListener(
      "wheel",
      (e) => {
        if (this.locked) this.rotate += Math.sign(e.deltaY);
      },
      { passive: true },
    );
  }

  get locked(): boolean {
    return document.pointerLockElement === this.canvas;
  }

  /** Read the current input. Scroll is consumed, so call this once per tick. */
  sample(): PlayerInput {
    const input = emptyInput();
    const down = (code: string) => this.keys.has(code);
    input.moveZ = (down("KeyW") ? 1 : 0) - (down("KeyS") ? 1 : 0);
    input.moveX = (down("KeyD") ? 1 : 0) - (down("KeyA") ? 1 : 0);
    input.jump = down("Space");
    input.run = down("ShiftLeft") || down("ShiftRight");
    input.interact = down("KeyE");
    input.yaw = this.yaw;
    input.pitch = this.pitch;
    input.grab = this.grab;
    input.rotate = this.rotate + (down("KeyQ") ? -0.15 : 0) + (down("KeyR") ? 0.15 : 0);
    this.rotate = 0;
    return input;
  }
}

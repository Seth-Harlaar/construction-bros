import { emptyInput, type PlayerInput } from "../game/input";

const MOUSE_SENSITIVITY = 0.0025;
const MAX_PITCH = 1.2;

/** Turns keyboard and mouse into a PlayerInput each tick. Click the canvas to capture the mouse. */
export class Controls {
  private readonly keys = new Set<string>();
  private yaw = 0;
  private pitch = -0.2;
  private grabLeft = false;
  private grabRight = false;

  constructor(private readonly canvas: HTMLElement) {
    canvas.addEventListener("click", () => this.lock());
    window.addEventListener("keydown", (e) => {
      this.keys.add(e.code);
      if (e.code === "Space" || e.code === "Tab") e.preventDefault();
    });
    window.addEventListener("keyup", (e) => this.keys.delete(e.code));
    window.addEventListener("blur", () => {
      this.keys.clear();
      this.grabLeft = this.grabRight = false;
    });
    canvas.addEventListener("contextmenu", (e) => e.preventDefault());
    document.addEventListener("mousemove", (e) => {
      if (!this.locked) return;
      this.yaw -= e.movementX * MOUSE_SENSITIVITY;
      this.pitch = Math.max(-MAX_PITCH, Math.min(MAX_PITCH, this.pitch - e.movementY * MOUSE_SENSITIVITY));
    });
    document.addEventListener("mousedown", (e) => {
      if (!this.locked) return;
      if (e.button === 0) this.grabLeft = true;
      if (e.button === 2) this.grabRight = true;
    });
    document.addEventListener("mouseup", (e) => {
      if (e.button === 0) this.grabLeft = false;
      if (e.button === 2) this.grabRight = false;
    });
  }

  get locked(): boolean {
    return document.pointerLockElement === this.canvas;
  }

  /** Capture the mouse. Browsers refuse for a moment right after Esc releases it; another click will do. */
  lock(): void {
    if (this.locked) return;
    try {
      void (this.canvas.requestPointerLock() as unknown as Promise<void> | undefined)?.catch?.(() => {});
    } catch {
      // Refused: the overlay stays up and the player can click again.
    }
  }

  /** Read the current input for this tick. */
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
    input.grabLeft = this.grabLeft;
    input.grabRight = this.grabRight;
    return input;
  }
}

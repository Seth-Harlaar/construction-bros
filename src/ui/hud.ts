import { WEIGHT_MASS, type WeightClass } from "../game/level";
import type { Piece } from "../game/piece";
import type { Sim } from "../game/sim";
import { HAND_STRENGTH } from "../physics/ragdoll";

const GRAVITY = 9.81;
/** Most piece labels listed in an empty slot's hint. */
const MAX_LABELS = 5;
/** The clock turns red with this many seconds left. */
const LOW_TIME = 30;

/** How many people it takes to lift a piece of this weight, two hands each. */
export function carriersNeeded(weight: WeightClass): number {
  return Math.ceil((WEIGHT_MASS[weight] * GRAVITY) / (2 * HAND_STRENGTH));
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, parent: HTMLElement): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  parent.appendChild(node);
  return node;
}

/** Text that only touches the DOM when it changes. */
function setText(node: HTMLElement, text: string): void {
  if (node.textContent !== text) node.textContent = text;
}

/** "m:ss" for a number of seconds, rounded up so the clock reads 0:00 only once time is up. */
export function formatClock(seconds: number): string {
  const whole = Math.ceil(seconds);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}

export interface HudButton {
  label: string;
  action: () => void;
  primary?: boolean;
}

/** The buttons on the pause menu and the time's-up card, which depend on whether you're the host. */
export interface HudMenus {
  pause: HudButton[];
  timeUp: HudButton[];
  /** Extra line on the time's-up card, e.g. "Waiting for the host". */
  timeUpNote?: string;
}

/** HTML overlay: build progress, the round clock, what you're aiming at, and how to play. */
export class Hud {
  private readonly status: HTMLDivElement;
  private readonly prompt: HTMLDivElement;
  private readonly promptText: HTMLDivElement;
  private readonly bar: HTMLDivElement;
  private readonly barFill: HTMLDivElement;
  private readonly overlay: HTMLDivElement;
  private readonly timer: HTMLDivElement;
  private readonly timeUp: HTMLDivElement;
  private readonly root: HTMLDivElement;
  private shownTimeUp = false;

  constructor(
    private readonly sim: Sim,
    private readonly localPlayerId: string,
    private readonly isPlaying: () => boolean,
    private readonly menus: HudMenus,
    /** The empty slot the player is looking at up close, if any (from the 3D view). */
    private readonly aimedSlot: () => string | null = () => null,
  ) {
    const root = el("div", "hud", document.body);
    this.root = root;
    this.status = el("div", "hud-status", root);
    this.timer = el("div", "hud-timer", root);
    this.prompt = el("div", "hud-prompt", root);
    this.promptText = el("div", "hud-prompt-text", this.prompt);
    this.bar = el("div", "hud-bar", this.prompt);
    this.barFill = el("div", "hud-bar-fill", this.bar);

    const help = el("div", "hud-help", root);
    help.innerHTML = [
      "<b>WASD</b> move · <b>Shift</b> run · <b>Space</b> jump, again in mid-air to dive · look down to bend over",
      "<b>Hold left / right click</b> reach with that hand and grab what it touches",
      "<b>Hold E</b> lock a placed piece · again on a locked piece to pry it loose",
    ].join("<br>");

    // Shown whenever the mouse isn't captured: Esc releases it, so this doubles as the pause menu. The
    // game keeps running underneath (it's a co-op game; the others won't wait).
    this.overlay = el("div", "hud-overlay", root);
    const card = el("div", "hud-overlay-card", this.overlay);
    el("h1", "", card).textContent = sim.level.name;
    el("p", "", card).textContent = "Click to play · Esc brings this back. The game doesn't stop while you're here.";
    this.buttons(card, menus.pause);

    this.timeUp = el("div", "hud-overlay", root);
    this.timeUp.hidden = true;
  }

  update(): void {
    const timeLeft = this.sim.timeLeft();
    this.timer.hidden = timeLeft === null;
    if (timeLeft !== null) {
      setText(this.timer, formatClock(timeLeft));
      this.timer.classList.toggle("low", timeLeft <= LOW_TIME);
    }
    if (this.sim.timeUp) {
      if (!this.shownTimeUp) this.showTimeUp();
      return;
    }
    this.overlay.hidden = this.isPlaying();

    const { total, snapped, locked, completion } = this.sim.progressSummary();
    setText(
      this.status,
      `${this.sim.level.name} — placed ${snapped + locked}/${total} · locked ${locked}/${total} · ${Math.round(completion * 100)}%`,
    );

    const player = this.sim.players.get(this.localPlayerId);
    const held = player ? this.sim.heldBy(player) : [];
    const slotId = player && !player.aim ? this.aimedSlot() : null;
    if (slotId) {
      this.prompt.hidden = false;
      this.bar.hidden = true;
      setText(this.promptText, this.slotHint(slotId, held));
      return;
    }
    const piece = player?.aim?.piece ?? held[0];
    if (!player || !piece) {
      this.prompt.hidden = true;
      return;
    }
    this.prompt.hidden = false;

    const label = piece.def.label;
    let text: string;
    if (held.includes(piece)) {
      text = `Holding ${label} — let go to drop`;
    } else if (piece.state === "locked") {
      text = `${label} is locked — hold E to pry it loose`;
    } else if (piece.state === "snapped") {
      text = `${label} is in place — hold E to lock it`;
    } else {
      const needed = carriersNeeded(piece.kind.weight);
      text = `${label} · ${piece.kind.weight}${needed > 1 ? ` (needs ${needed} people)` : ""} — reach and grab`;
    }
    setText(this.promptText, text);

    const working = piece.progress > 0 && piece.state !== "loose";
    this.bar.hidden = !working;
    this.bar.classList.toggle("unlock", piece.state === "locked");
    this.barFill.style.width = `${Math.min(1, piece.progress) * 100}%`;
  }

  /** What an empty slot needs: the kind of piece, which loose ones would do, and how many people. */
  private slotHint(slotId: string, held: Piece[]): string {
    const kindId = this.sim.slots.get(slotId)!.kind;
    const kind = this.sim.level.kinds[kindId];
    const name = kindId.replace(/-/g, " ");
    if (held.some((p) => p.def.kind === kindId)) return `Empty slot · needs a ${name} — the one you're holding fits`;
    const loose = [...this.sim.pieces.values()]
      .filter((p) => p.def.kind === kindId && p.state === "loose")
      .map((p) => p.def.label)
      .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
    const which = loose.length === 0 ? "none left lying around" : loose.length > MAX_LABELS ? `${loose.slice(0, MAX_LABELS).join(", ")}…` : loose.join(", ");
    const needed = carriersNeeded(kind.weight);
    const people = needed > 1 ? ` · ${needed} people` : "";
    const holding = held.length ? " · not what you're holding" : "";
    return `Empty slot · needs a ${name} (${which})${people}${holding}`;
  }

  /** Round over: show how far the building got and let go of the mouse so the button can be clicked. */
  private showTimeUp(): void {
    this.shownTimeUp = true;
    this.overlay.hidden = true;
    this.prompt.hidden = true;
    document.exitPointerLock();
    const { completion } = this.sim.progressSummary();
    const card = el("div", "hud-overlay-card", this.timeUp);
    el("h1", "", card).textContent = "Time's up!";
    el("p", "", card).textContent = `The inspector says the ${this.sim.level.name} is ${Math.round(completion * 100)}% done.`;
    if (this.menus.timeUpNote) el("p", "hud-overlay-note", card).textContent = this.menus.timeUpNote;
    this.buttons(card, this.menus.timeUp);
    this.timeUp.hidden = false;
  }

  private buttons(card: HTMLElement, buttons: HudButton[]): void {
    const row = el("div", "hud-overlay-buttons", card);
    for (const { label, action, primary } of buttons) {
      const button = el("button", primary ? "menu-button primary" : "menu-button", row);
      button.textContent = label;
      button.addEventListener("click", action);
    }
  }

  dispose(): void {
    this.root.remove();
  }
}

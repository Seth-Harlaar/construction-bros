import { WEIGHT_MASS } from "../game/level";
import type { Sim } from "../game/sim";
import { GRIP_MAX_FORCE } from "../physics/grab";

const GRAVITY = 9.81;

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

/** HTML overlay: build progress, what you're aiming at, and how to play. */
export class Hud {
  private readonly status: HTMLDivElement;
  private readonly prompt: HTMLDivElement;
  private readonly promptText: HTMLDivElement;
  private readonly bar: HTMLDivElement;
  private readonly barFill: HTMLDivElement;
  private readonly overlay: HTMLDivElement;

  constructor(
    private readonly sim: Sim,
    private readonly localPlayerId: string,
    private readonly isPlaying: () => boolean,
  ) {
    const root = el("div", "hud", document.body);
    this.status = el("div", "hud-status", root);
    this.prompt = el("div", "hud-prompt", root);
    this.promptText = el("div", "hud-prompt-text", this.prompt);
    this.bar = el("div", "hud-bar", this.prompt);
    this.barFill = el("div", "hud-bar-fill", this.bar);

    const help = el("div", "hud-help", root);
    help.innerHTML = [
      "<b>WASD</b> move · <b>Shift</b> run · <b>Space</b> jump",
      "<b>Hold left click</b> grab · <b>Scroll</b> / <b>Q R</b> spin held piece",
      "<b>Hold E</b> lock a placed piece · again on a locked piece to pry it loose",
    ].join("<br>");

    this.overlay = el("div", "hud-overlay", root);
    this.overlay.innerHTML = `<div class="hud-overlay-card"><h1>${sim.level.name}</h1><p>Click to play</p></div>`;
  }

  update(): void {
    this.overlay.hidden = this.isPlaying();

    const { total, snapped, locked, completion } = this.sim.progressSummary();
    setText(
      this.status,
      `${this.sim.level.name} — placed ${snapped + locked}/${total} · locked ${locked}/${total} · ${Math.round(completion * 100)}%`,
    );

    const player = this.sim.players.get(this.localPlayerId);
    const piece = player?.grip?.piece ?? player?.aim?.piece;
    if (!player || !piece) {
      this.prompt.hidden = true;
      return;
    }
    this.prompt.hidden = false;

    const label = piece.def.label;
    let text: string;
    if (player.grip) {
      text = `Carrying ${label} — release to drop`;
    } else if (piece.state === "locked") {
      text = `${label} is locked — hold E to pry it loose`;
    } else if (piece.state === "snapped") {
      text = `${label} is in place — hold E to lock it`;
    } else {
      const mass = WEIGHT_MASS[piece.kind.weight];
      const needed = Math.ceil((mass * GRAVITY) / GRIP_MAX_FORCE);
      text = `${label} · ${piece.kind.weight}${needed > 1 ? ` (needs ${needed} people)` : ""} — click to grab`;
    }
    setText(this.promptText, text);

    const working = piece.progress > 0 && piece.state !== "loose" && !player.grip;
    this.bar.hidden = !working;
    this.bar.classList.toggle("unlock", piece.state === "locked");
    this.barFill.style.width = `${Math.min(1, piece.progress) * 100}%`;
  }
}

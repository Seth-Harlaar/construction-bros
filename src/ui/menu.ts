import { LEVELS, type LevelEntry } from "../levels";
import { carriersNeeded } from "./hud";
import { levelPreview } from "./levelPreview";

/** Everything the host picked in the game setup. */
export interface GameSetup {
  level: LevelEntry;
}

interface SetupTab {
  id: string;
  label: string;
  /** Not built yet: shown greyed out so it's clear what's coming. */
  soon?: boolean;
}

const SETUP_TABS: SetupTab[] = [
  { id: "level", label: "Level" },
  { id: "round", label: "Round", soon: true },
  { id: "crew", label: "Crew", soon: true },
];

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className: string,
  parent: HTMLElement,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  parent.appendChild(node);
  return node;
}

/**
 * The front end: a main menu (host or join), then the host's game setup, a page of tabs for the
 * different options with the level select first. Calls onStart once the host starts the game.
 */
export class Menu {
  private readonly root: HTMLDivElement;
  private selected: LevelEntry = LEVELS[0];
  private tab = SETUP_TABS[0].id;

  constructor(private readonly onStart: (setup: GameSetup) => void) {
    this.root = el("div", "menu", document.body);
    this.showMain();
  }

  close(): void {
    this.root.remove();
  }

  private clear(): HTMLDivElement {
    this.root.replaceChildren();
    return el("div", "menu-panel", this.root);
  }

  private showMain(): void {
    const panel = this.clear();
    panel.classList.add("menu-main");
    el("div", "menu-kicker", panel, "Friendslop Games presents");
    el("h1", "menu-title", panel, "Construction Game");
    el("p", "menu-tagline", panel, "Build it from the drawings. Together. Badly.");

    const buttons = el("div", "menu-buttons", panel);
    const host = el("button", "menu-button primary", buttons, "Host");
    host.addEventListener("click", () => this.showSetup());
    const join = el("button", "menu-button", buttons, "Join");
    join.title = "Joining a friend's game isn't built yet";
    // Joining comes with multiplayer; for now the button does nothing.
    join.addEventListener("click", () => join.classList.add("nope"));
    join.addEventListener("animationend", () => join.classList.remove("nope"));
  }

  private showSetup(): void {
    const panel = this.clear();
    panel.classList.add("menu-setup");

    const header = el("div", "setup-header", panel);
    el("h2", "setup-title", header, "Game setup");
    const tabs = el("div", "setup-tabs", header);
    tabs.setAttribute("role", "tablist");
    for (const tab of SETUP_TABS) {
      const button = el("button", "setup-tab", tabs, tab.label);
      button.setAttribute("role", "tab");
      button.setAttribute("aria-selected", String(tab.id === this.tab));
      if (tab.soon) {
        button.disabled = true;
        button.title = "Coming soon";
        el("span", "soon", button, "soon");
      }
      button.addEventListener("click", () => {
        this.tab = tab.id;
        this.showSetup();
      });
    }

    const body = el("div", "setup-body", panel);
    if (this.tab === "level") this.levelSelect(body);

    const footer = el("div", "setup-footer", panel);
    const back = el("button", "menu-button", footer, "Back");
    back.addEventListener("click", () => this.showMain());
    el("div", "setup-summary", footer, this.selected.data.name);
    const start = el("button", "menu-button primary", footer, "Start");
    start.addEventListener("click", () => this.onStart({ level: this.selected }));
  }

  private levelSelect(body: HTMLElement): void {
    const grid = el("div", "level-grid", body);
    for (const entry of LEVELS) {
      const level = entry.data;
      const card = el("button", "level-card", grid);
      card.setAttribute("aria-pressed", String(entry === this.selected));
      card.appendChild(levelPreview(level));

      const info = el("div", "level-info", card);
      const name = el("div", "level-name", info, level.name);
      if (entry.test) el("span", "level-badge", name, "Test");
      if (level.description) el("div", "level-description", info, level.description);
      const crew = Math.max(1, ...level.pieces.map((p) => carriersNeeded(level.kinds[p.kind].weight)));
      el("div", "level-stats", info, `${level.slots.length} parts to build · heaviest needs ${crew} ${crew === 1 ? "person" : "people"}`);

      card.addEventListener("click", () => {
        this.selected = entry;
        this.showSetup();
      });
      card.addEventListener("dblclick", () => this.onStart({ level: entry }));
    }
  }
}

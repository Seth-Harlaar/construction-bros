import { LEVELS, type LevelEntry } from "../levels";
import { CHARACTER_MODELS } from "../render/character";
import { CharacterPreview } from "./characterPreview";
import { carriersNeeded } from "./hud";
import { levelPreview } from "./levelPreview";

/** Everything the host picked in the game setup. */
export interface GameSetup {
  level: LevelEntry;
  /** Round length in seconds, or null for no limit. */
  timeLimit: number | null;
  drawingSets: number;
  name: string;
  /** Character model, or null for a random one each game. */
  character: string | null;
  maxCrew: number;
}

type TabId = "level" | "round" | "crew";

const SETUP_TABS: { id: TabId; label: string }[] = [
  { id: "level", label: "Level" },
  { id: "round", label: "Round" },
  { id: "crew", label: "Crew" },
];

/** Time limit choices in minutes; null is no limit. */
const TIME_LIMITS: (number | null)[] = [5, 10, 15, 20, 30, null];
const DRAWING_SETS = [1, 2, 3, 4];
const NAME_MAX_LENGTH = 16;

/** Where the setup is remembered between visits, so the host doesn't redo it every time. */
const STORAGE_KEY = "construction-game.setup";

interface SavedSetup {
  level: string;
  timeLimit: number | null;
  drawingSets: number;
  name: string;
  character: string | null;
  maxCrew: number;
}

function defaultSetup(): GameSetup {
  return { level: LEVELS[0], timeLimit: 15 * 60, drawingSets: 1, name: "Builder", character: null, maxCrew: 8 };
}

/** Any whole number of players from 1 up; there's deliberately no cap. */
function validCrewSize(n: unknown): n is number {
  return Number.isInteger(n) && (n as number) >= 1;
}

/** The setup as last used, or the defaults. */
export function loadSetup(): GameSetup {
  const setup = defaultSetup();
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null") as Partial<SavedSetup> | null;
    if (!saved) return setup;
    setup.level = LEVELS.find((l) => l.id === saved.level) ?? setup.level;
    if (saved.timeLimit === null || TIME_LIMITS.includes((saved.timeLimit ?? -1) / 60)) {
      setup.timeLimit = saved.timeLimit ?? null;
    }
    if (DRAWING_SETS.includes(saved.drawingSets ?? -1)) setup.drawingSets = saved.drawingSets!;
    if (typeof saved.name === "string" && saved.name.trim()) setup.name = saved.name.slice(0, NAME_MAX_LENGTH);
    if (saved.character === null || CHARACTER_MODELS.includes(saved.character as never)) {
      setup.character = saved.character ?? null;
    }
    if (validCrewSize(saved.maxCrew)) setup.maxCrew = saved.maxCrew;
  } catch {
    // No storage, or something unreadable in it: the defaults will do.
  }
  return setup;
}

function saveSetup(setup: GameSetup): void {
  const saved: SavedSetup = { ...setup, level: setup.level.id };
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(saved));
  } catch {
    // Not remembering it is fine.
  }
}

/** "Worker_Female" → "Worker Female". */
function characterLabel(name: string): string {
  return name.replace(/_/g, " ").replace(/([a-z])([A-Z0-9])/g, "$1 $2");
}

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
 * A row of mutually exclusive buttons. Calls pick with the chosen value and keeps the pressed state in
 * step; returns the row.
 */
function choices<T>(
  parent: HTMLElement,
  values: T[],
  current: T,
  label: (value: T) => string,
  pick: (value: T) => void,
): HTMLDivElement {
  const row = el("div", "choice-row", parent);
  const buttons = values.map((value) => {
    const button = el("button", "choice", row, label(value));
    button.setAttribute("aria-pressed", String(value === current));
    button.addEventListener("click", () => {
      for (const b of buttons) b.setAttribute("aria-pressed", String(b === button));
      pick(value);
    });
    return button;
  });
  return row;
}

/** A labelled setting: title, a line of explanation, then the control. */
function field(parent: HTMLElement, title: string, hint: string, note?: string): HTMLDivElement {
  const box = el("div", "field", parent);
  const head = el("div", "field-title", box, title);
  if (note) el("span", "field-note", head, note);
  el("div", "field-hint", box, hint);
  return box;
}

/**
 * The front end: a main menu (host or join), then the host's game setup, a page of tabs for the
 * different options with the level select first. Calls onStart once the host starts the game.
 */
export class Menu {
  private readonly root: HTMLDivElement;
  private readonly setup = loadSetup();
  private tab: TabId = "level";
  private preview: CharacterPreview | null = null;
  private summary: HTMLDivElement | null = null;

  constructor(private readonly onStart: (setup: GameSetup) => void) {
    this.root = el("div", "menu", document.body);
    this.showMain();
  }

  close(): void {
    this.closePreview();
    this.root.remove();
  }

  private clear(): HTMLDivElement {
    this.closePreview();
    this.root.replaceChildren();
    return el("div", "menu-panel", this.root);
  }

  private closePreview(): void {
    this.preview?.dispose();
    this.preview = null;
  }

  private start(): void {
    saveSetup(this.setup);
    this.onStart({ ...this.setup });
  }

  /** Remember a change and refresh the line in the footer that sums up the setup. */
  private changed(): void {
    saveSetup(this.setup);
    if (!this.summary) return;
    const { level, timeLimit, drawingSets, maxCrew } = this.setup;
    const time = timeLimit === null ? "no time limit" : `${timeLimit / 60} min`;
    const sets = `${drawingSets} drawing set${drawingSets === 1 ? "" : "s"}`;
    this.summary.textContent = `${level.data.name} · ${time} · ${sets} · up to ${maxCrew} crew`;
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
    const body = el("div", "setup-body", panel);

    const tabButtons = SETUP_TABS.map((tab) => {
      const button = el("button", "setup-tab", tabs, tab.label);
      button.setAttribute("role", "tab");
      button.addEventListener("click", () => openTab(tab.id));
      return { tab, button };
    });
    const openTab = (id: TabId) => {
      this.tab = id;
      for (const { tab, button } of tabButtons) button.setAttribute("aria-selected", String(tab.id === id));
      this.closePreview();
      body.replaceChildren();
      if (id === "level") this.levelTab(body);
      else if (id === "round") this.roundTab(body);
      else this.crewTab(body);
    };

    const footer = el("div", "setup-footer", panel);
    const back = el("button", "menu-button", footer, "Back");
    back.addEventListener("click", () => this.showMain());
    this.summary = el("div", "setup-summary", footer);
    const start = el("button", "menu-button primary", footer, "Start");
    start.addEventListener("click", () => this.start());

    openTab(this.tab);
    this.changed();
  }

  private levelTab(body: HTMLElement): void {
    const grid = el("div", "level-grid", body);
    const cards = LEVELS.map((entry) => {
      const level = entry.data;
      const card = el("button", "level-card", grid);
      card.setAttribute("aria-pressed", String(entry === this.setup.level));
      card.appendChild(levelPreview(level));

      const info = el("div", "level-info", card);
      const name = el("div", "level-name", info, level.name);
      if (entry.test) el("span", "level-badge", name, "Test");
      if (level.description) el("div", "level-description", info, level.description);
      const crew = Math.max(1, ...level.pieces.map((p) => carriersNeeded(level.kinds[p.kind].weight)));
      el("div", "level-stats", info, `${level.slots.length} parts to build · heaviest needs ${crew} ${crew === 1 ? "person" : "people"}`);

      card.addEventListener("click", () => {
        this.setup.level = entry;
        for (const c of cards) c.setAttribute("aria-pressed", String(c === card));
        this.changed();
      });
      card.addEventListener("dblclick", () => this.start());
      return card;
    });
  }

  private roundTab(body: HTMLElement): void {
    const fields = el("div", "fields", body);

    const time = field(fields, "Time limit", "How long the crew has before the inspector turns up and judges the building as it stands.");
    choices(
      time,
      TIME_LIMITS,
      this.setup.timeLimit === null ? null : this.setup.timeLimit / 60,
      (minutes) => (minutes === null ? "No limit" : `${minutes} min`),
      (minutes) => {
        this.setup.timeLimit = minutes === null ? null : minutes * 60;
        this.changed();
      },
    );

    const sets = field(
      fields,
      "Drawing sets",
      "How many copies of the drawings are on site. Only whoever holds a set can read it, so more sets means less waiting on one person.",
      "Drawings aren't in yet",
    );
    choices(sets, DRAWING_SETS, this.setup.drawingSets, String, (n) => {
      this.setup.drawingSets = n;
      this.changed();
    });
  }

  private crewTab(body: HTMLElement): void {
    const layout = el("div", "crew-layout", body);
    const fields = el("div", "fields", layout);

    const nameField = field(fields, "Your name", "What the rest of the crew sees over your head.", "Shown once multiplayer is in");
    const name = el("input", "text-input", nameField);
    name.type = "text";
    name.maxLength = NAME_MAX_LENGTH;
    name.value = this.setup.name;
    name.spellcheck = false;
    name.addEventListener("input", () => {
      this.setup.name = name.value.trim() || defaultSetup().name;
      this.changed();
    });

    const crewField = field(
      fields,
      "Crew size",
      "Most players who can join your game, you included. There's no cap, but your upload speed will be.",
      "Needs multiplayer",
    );
    const crew = el("input", "text-input number-input", crewField);
    crew.type = "number";
    crew.min = "1";
    crew.step = "1";
    crew.value = String(this.setup.maxCrew);
    crew.addEventListener("input", () => {
      const n = Number(crew.value);
      if (!validCrewSize(n)) return;
      this.setup.maxCrew = n;
      this.changed();
    });
    // Put back what's actually set if the box was left empty or holding something like 0 or 2.5.
    crew.addEventListener("change", () => (crew.value = String(this.setup.maxCrew)));

    const charField = field(fields, "Your character", "Random gives you someone different every game.");
    const list = el("div", "character-list", charField);

    const stage = el("div", "character-stage", layout);
    this.preview = new CharacterPreview();
    stage.appendChild(this.preview.canvas);
    const random = el("div", "character-random", stage, "?");
    const caption = el("div", "character-caption", stage);

    const show = (character: string | null) => {
      random.hidden = character !== null;
      caption.textContent = character === null ? "Random" : characterLabel(character);
      void this.preview?.show(character);
    };

    const options: (string | null)[] = [null, ...CHARACTER_MODELS];
    const buttons = options.map((character) => {
      const button = el("button", "character-option", list, character === null ? "Random" : characterLabel(character));
      button.setAttribute("aria-pressed", String(character === this.setup.character));
      button.addEventListener("click", () => {
        this.setup.character = character;
        for (const b of buttons) b.setAttribute("aria-pressed", String(b === button));
        show(character);
        this.changed();
      });
      return button;
    });
    show(this.setup.character);
    buttons[options.indexOf(this.setup.character)].scrollIntoView({ block: "nearest" });
  }
}

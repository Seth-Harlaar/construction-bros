import { LEVELS, type LevelEntry } from "../levels";
import { CODE_LENGTH, normalizeRoomCode, type PlayerInfo } from "../net/protocol";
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

/** What the menu asks the app to do. */
export interface MenuHandlers {
  /** Open a room with this setup (or, with a room already open, apply it and go back to the lobby). */
  host: (setup: GameSetup) => void;
  /** Join a room. Rejects with a message to show if it can't. */
  join: (code: string, name: string, character: string | null) => Promise<void>;
}

/** What the lobby screen shows. */
export interface LobbyModel {
  code: string;
  /** Link that opens the game straight on the join screen with the code filled in. */
  inviteLink: string;
  isHost: boolean;
  localId: string;
  players: PlayerInfo[];
  levelName: string;
  timeLimit: number | null;
  maxCrew: number;
}

export interface LobbyHandlers {
  /** Host only. */
  start?: () => void;
  /** Host only: back to the game setup to change things. */
  settings?: () => void;
  leave: () => void;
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
function loadSetup(): GameSetup {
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
export function characterLabel(name: string): string {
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

/** Show a long-running action on a button, and put it back afterwards. */
function busy(button: HTMLButtonElement, label: string): () => void {
  const before = button.textContent;
  button.disabled = true;
  button.textContent = label;
  return () => {
    button.disabled = false;
    button.textContent = before;
  };
}

/**
 * The front end: a main menu (host or join); the host's game setup, a page of tabs with the level select
 * first; the join screen; and the lobby where everyone gathers before a round.
 */
export class Menu {
  private readonly root: HTMLDivElement;
  private readonly setup = loadSetup();
  private tab: TabId = "level";
  private preview: CharacterPreview | null = null;
  private summary: HTMLDivElement | null = null;
  /** Set while hosting a room: the setup page then goes back to the lobby instead of opening one. */
  roomOpen = false;

  constructor(private readonly handlers: MenuHandlers) {
    this.root = el("div", "menu", document.body);
  }

  get visible(): boolean {
    return !this.root.hidden;
  }

  /** Hide the menu while a round is played. */
  hide(): void {
    this.closePreview();
    this.root.hidden = true;
    this.root.replaceChildren();
  }

  private clear(): HTMLDivElement {
    this.root.hidden = false;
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
    this.handlers.host({ ...this.setup });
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

  /** The title screen, with an optional notice (e.g. why you were sent back here). */
  showMain(notice?: string): void {
    const panel = this.clear();
    panel.classList.add("menu-main");
    el("div", "menu-kicker", panel, "Friendslop Games presents");
    el("h1", "menu-title", panel, "Construction Game");
    el("p", "menu-tagline", panel, "Build it from the drawings. Together. Badly.");

    const buttons = el("div", "menu-buttons", panel);
    const host = el("button", "menu-button primary", buttons, "Host");
    host.addEventListener("click", () => this.showSetup());
    const join = el("button", "menu-button", buttons, "Join");
    join.addEventListener("click", () => this.showJoin());
    if (notice) el("p", "menu-notice", panel, notice);
  }

  /** A message while something happens, e.g. opening a room. */
  showBusy(title: string, text: string): void {
    const panel = this.clear();
    panel.classList.add("menu-main");
    el("h2", "setup-title", panel, title);
    el("p", "menu-tagline", panel, text);
  }

  showSetup(): void {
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
    if (!this.roomOpen) {
      const back = el("button", "menu-button", footer, "Back");
      back.addEventListener("click", () => this.showMain());
    }
    this.summary = el("div", "setup-summary", footer);
    const start = el("button", "menu-button primary", footer, this.roomOpen ? "Back to lobby" : "Open lobby");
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

  /** Enter a room code (and who you'll be) to join someone's game. */
  showJoin(code = ""): void {
    const panel = this.clear();
    panel.classList.add("menu-setup", "menu-join");

    const header = el("div", "setup-header", panel);
    el("h2", "setup-title", header, "Join a game");
    const body = el("div", "setup-body", panel);
    const fields = el("div", "fields", body);

    const codeField = field(fields, "Room code", "The host can see it in their lobby.");
    const codeInput = el("input", "text-input code-input", codeField);
    codeInput.maxLength = CODE_LENGTH + 2;
    codeInput.placeholder = "K7QX";
    codeInput.spellcheck = false;
    codeInput.autocomplete = "off";
    codeInput.value = code;

    const nameField = field(fields, "Your name", "What the rest of the crew sees over your head.");
    const name = el("input", "text-input", nameField);
    name.maxLength = NAME_MAX_LENGTH;
    name.spellcheck = false;
    name.value = this.setup.name;

    const charField = field(fields, "Your character", "Leave it on Random for someone different every game.");
    const select = el("select", "text-input", charField);
    for (const character of [null, ...CHARACTER_MODELS]) {
      const option = el("option", "", select, character === null ? "Random" : characterLabel(character));
      option.value = character ?? "";
      option.selected = character === this.setup.character;
    }

    const error = el("p", "menu-error", body);
    error.hidden = true;

    const footer = el("div", "setup-footer", panel);
    const back = el("button", "menu-button", footer, "Back");
    back.addEventListener("click", () => this.showMain());
    el("div", "setup-summary", footer);
    const join = el("button", "menu-button primary", footer, "Join");

    const submit = async () => {
      const room = normalizeRoomCode(codeInput.value);
      if (!room) {
        error.textContent = `Room codes are ${CODE_LENGTH} letters and numbers.`;
        error.hidden = false;
        codeInput.focus();
        return;
      }
      this.setup.name = name.value.trim() || defaultSetup().name;
      this.setup.character = select.value || null;
      saveSetup(this.setup);
      error.hidden = true;
      const done = busy(join, "Joining…");
      try {
        await this.handlers.join(room, this.setup.name, this.setup.character);
      } catch (err) {
        done();
        error.textContent = (err as Error).message;
        error.hidden = false;
      }
    };
    join.addEventListener("click", () => void submit());
    for (const input of [codeInput, name]) {
      input.addEventListener("keydown", (e) => {
        if (e.key === "Enter") void submit();
      });
    }
    codeInput.addEventListener("input", () => (codeInput.value = codeInput.value.toUpperCase()));
    (code ? name : codeInput).focus();
  }

  /** The room before a round: the code to share, who's here, and (for the host) the start button. */
  showLobby(model: LobbyModel, handlers: LobbyHandlers): void {
    const panel = this.clear();
    panel.classList.add("menu-setup", "menu-lobby");

    const header = el("div", "setup-header lobby-header", panel);
    el("h2", "setup-title", header, "Lobby");
    const codeBox = el("div", "lobby-code", header);
    el("div", "lobby-code-label", codeBox, "Room code");
    el("div", "lobby-code-value", codeBox, model.code);
    const copies = el("div", "lobby-copies", codeBox);
    copyButton(copies, "Copy code", model.code);
    copyButton(copies, "Copy invite link", model.inviteLink);

    const body = el("div", "setup-body lobby-body", panel);
    const crew = el("div", "lobby-crew", body);
    el("div", "field-title", crew, `Crew · ${model.players.length}/${model.maxCrew}`);
    const list = el("ul", "lobby-players", crew);
    model.players.forEach((player, i) => {
      const row = el("li", "lobby-player", list);
      el("span", "lobby-player-name", row, player.name);
      if (i === 0) el("span", "level-badge", row, "Host");
      if (player.id === model.localId) el("span", "lobby-you", row, "you");
      el("span", "lobby-player-character", row, characterLabel(player.character));
    });
    if (model.players.length === 1 && model.isHost) {
      el("p", "field-hint", crew, "Send the code or invite link to your friends. You can also start on your own.");
    }

    const info = el("div", "lobby-info", body);
    el("div", "field-title", info, model.levelName);
    const time = model.timeLimit === null ? "No time limit" : `${model.timeLimit / 60} minute time limit`;
    el("div", "field-hint", info, time);
    if (!model.isHost) el("p", "lobby-waiting", info, "Waiting for the host to start…");

    const footer = el("div", "setup-footer", panel);
    const leave = el("button", "menu-button", footer, model.isHost ? "Close room" : "Leave");
    leave.addEventListener("click", handlers.leave);
    el("div", "setup-summary", footer);
    if (handlers.settings) {
      const settings = el("button", "menu-button", footer, "Settings");
      settings.addEventListener("click", handlers.settings);
    }
    if (handlers.start) {
      const start = el("button", "menu-button primary", footer, "Start game");
      start.addEventListener("click", handlers.start);
    }
  }
}

function copyButton(parent: HTMLElement, label: string, text: string): void {
  const button = el("button", "choice", parent, label);
  button.addEventListener("click", () => {
    navigator.clipboard
      .writeText(text)
      .then(() => {
        button.textContent = "Copied!";
        setTimeout(() => (button.textContent = label), 1500);
      })
      .catch(() => {
        button.textContent = "Couldn't copy";
        setTimeout(() => (button.textContent = label), 1500);
      });
  });
}

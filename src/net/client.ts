import type { PlayerInput } from "../game/input";
import type { ClientMessage, HostMessage, Phase, PlayerInfo, RoomSettings } from "./protocol";
import type { Snapshot } from "./snapshot";
import type { Link } from "./transport";

/** Give up if the host doesn't let us in by then. */
const WELCOME_TIMEOUT_MS = 10000;

export interface RoundStart {
  round: number;
  players: PlayerInfo[];
  settings: RoomSettings;
}

/** A joiner's side of a room: follows the host's lobby, starts rounds when told, and sends inputs. */
export class ClientSession {
  players: PlayerInfo[] = [];
  settings: RoomSettings | null = null;
  phase: Phase = "lobby";
  round = 0;
  /** The lobby changed (people, settings, or the host sent everyone back to it). */
  onLobby: () => void = () => {};
  onStart: (start: RoundStart) => void = () => {};
  onSnapshot: (snapshot: Snapshot) => void = () => {};
  /** Disconnected from the host. */
  onClosed: () => void = () => {};
  private leaving = false;

  private constructor(
    private readonly link: Link<ClientMessage, HostMessage>,
    readonly id: string,
    readonly code: string,
  ) {
    link.onMessage = (message) => this.handle(message);
    link.onClose = () => {
      if (!this.leaving) this.onClosed();
    };
  }

  /** Say hello over a fresh link and wait to be let in. Rejects with the host's reason if refused. */
  static join(
    link: Link<ClientMessage, HostMessage>,
    code: string,
    hello: { name: string; character: string },
  ): Promise<ClientSession> {
    return new Promise((resolve, reject) => {
      const early: HostMessage[] = [];
      const timer = setTimeout(() => {
        link.close();
        reject(new Error("The host didn't let us in. Try again."));
      }, WELCOME_TIMEOUT_MS);
      link.onClose = () => {
        clearTimeout(timer);
        reject(new Error("The host hung up."));
      };
      link.onMessage = (message) => {
        if (message.type === "reject") {
          clearTimeout(timer);
          link.onClose = () => {};
          link.close();
          reject(new Error(message.reason));
        } else if (message.type === "welcome") {
          clearTimeout(timer);
          const session = new ClientSession(link, message.id, code);
          for (const m of early) session.handle(m);
          resolve(session);
        } else {
          early.push(message);
        }
      };
      link.send({ type: "hello", ...hello });
    });
  }

  sendInput(input: PlayerInput, pose: number[]): void {
    this.link.sendFast({ type: "input", round: this.round, input, pose });
  }

  leave(): void {
    this.leaving = true;
    this.link.close();
  }

  private handle(message: HostMessage): void {
    switch (message.type) {
      case "lobby":
        this.players = message.players;
        this.settings = message.settings;
        this.phase = message.phase;
        this.onLobby();
        break;
      case "start":
        this.round = message.round;
        this.players = message.players;
        this.settings = message.settings;
        this.phase = "playing";
        this.onStart({ round: message.round, players: message.players, settings: message.settings });
        break;
      case "snapshot":
        if (message.round === this.round) this.onSnapshot(message);
        break;
    }
  }
}

import type { PlayerInput } from "../game/input";
import type { ClientMessage, HostMessage, Phase, PlayerInfo, RoomSettings } from "./protocol";
import type { Snapshot } from "./snapshot";
import type { Link, Room } from "./transport";

/** The host is always player 0. */
export const HOST_PLAYER_ID = "p0";

const NAME_MAX_LENGTH = 16;

/**
 * The host's side of a room: who's in it, the settings, and starting rounds. Joiners say hello with a name
 * and character and get a short player id back.
 */
export class HostSession {
  readonly players: PlayerInfo[];
  phase: Phase = "lobby";
  /** Goes up each time a round starts, so joiners can tell rounds apart. */
  round = 0;
  /** Latest input from each joiner. */
  readonly inputs = new Map<string, PlayerInput>();
  /** Latest pose of each joiner's body, which they simulate themselves. */
  readonly poses = new Map<string, number[]>();
  /** Something about the room changed (someone joined or left, settings). */
  onChange: () => void = () => {};
  /** A player left mid-game. */
  onPlayerLeft: (id: string) => void = () => {};
  private readonly links = new Map<string, Link<HostMessage, ClientMessage>>();
  private nextId = 1;

  constructor(
    private readonly room: Room<HostMessage, ClientMessage>,
    host: { name: string; character: string },
    public settings: RoomSettings,
  ) {
    this.players = [{ id: HOST_PLAYER_ID, ...host }];
    room.onLink = (link) => this.welcome(link);
  }

  get code(): string {
    return this.room.code;
  }

  updateSettings(settings: RoomSettings): void {
    this.settings = settings;
    this.broadcastLobby();
    this.onChange();
  }

  /** The host changed their own name or character in the setup. */
  updateHost(name: string, character: string): void {
    this.players[0] = { id: HOST_PLAYER_ID, name, character };
    this.broadcastLobby();
    this.onChange();
  }

  /** Start a round for everyone in the room. Returns the round number. */
  start(): number {
    this.round++;
    this.phase = "playing";
    this.inputs.clear();
    this.poses.clear();
    this.broadcast({ type: "start", round: this.round, players: this.players, settings: this.settings });
    this.onChange();
    return this.round;
  }

  /** Send everyone back to the lobby. */
  backToLobby(): void {
    this.phase = "lobby";
    this.broadcastLobby();
    this.onChange();
  }

  sendSnapshot(snapshot: Snapshot): void {
    for (const link of this.links.values()) link.sendFast(snapshot);
  }

  /** Close the room; everyone else is disconnected. */
  close(): void {
    for (const link of this.links.values()) link.close();
    this.room.close();
  }

  private welcome(link: Link<HostMessage, ClientMessage>): void {
    let id: string | null = null;
    link.onMessage = (message) => {
      if (message.type === "hello" && id === null) {
        const refusal = this.refusal();
        if (refusal) {
          link.send({ type: "reject", reason: refusal });
          // Give the message a moment to get there before hanging up.
          setTimeout(() => link.close(), 500);
          return;
        }
        id = `p${this.nextId++}`;
        const name = message.name.trim().slice(0, NAME_MAX_LENGTH) || "Builder";
        this.players.push({ id, name, character: message.character });
        this.links.set(id, link);
        link.send({ type: "welcome", id });
        this.broadcastLobby();
        this.onChange();
      } else if (message.type === "input" && id !== null && message.round === this.round) {
        this.inputs.set(id, message.input);
        this.poses.set(id, message.pose);
      }
    };
    link.onClose = () => {
      if (id === null) return;
      this.links.delete(id);
      this.inputs.delete(id);
      this.poses.delete(id);
      const index = this.players.findIndex((p) => p.id === id);
      if (index >= 0) this.players.splice(index, 1);
      if (this.phase === "playing") this.onPlayerLeft(id);
      this.broadcastLobby();
      this.onChange();
    };
  }

  /** Why a new joiner can't come in right now, if they can't. */
  private refusal(): string | null {
    if (this.phase === "playing") return "That game has already started. Ask the host to go back to the lobby.";
    if (this.players.length >= this.settings.maxCrew) return "That game is full.";
    return null;
  }

  private broadcastLobby(): void {
    this.broadcast({ type: "lobby", phase: this.phase, players: this.players, settings: this.settings });
  }

  private broadcast(message: HostMessage): void {
    for (const link of this.links.values()) link.send(message);
  }
}

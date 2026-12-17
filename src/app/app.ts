import RAPIER from "@dimforge/rapier3d-compat";
import { LEVELS } from "../levels";
import { ClientSession } from "../net/client";
import { HOST_PLAYER_ID, HostSession } from "../net/host";
import {
  normalizeRoomCode,
  type ClientMessage,
  type HostMessage,
  type PlayerInfo,
  type RoomSettings,
} from "../net/protocol";
import { takeSnapshot } from "../net/snapshot";
import { joinRoom, openRoom } from "../net/transport";
import { randomCharacterModel } from "../render/character";
import type { HudMenus } from "../ui/hud";
import { Menu, type GameSetup, type LobbyModel } from "../ui/menu";
import { Game, type ClientRole, type HostRole } from "./game";

function settingsFrom(setup: GameSetup): RoomSettings {
  return { levelId: setup.level.id, timeLimit: setup.timeLimit, drawingSets: setup.drawingSets, maxCrew: setup.maxCrew };
}

/** A link that opens the game straight on the join screen with this code filled in. */
function inviteLink(code: string): string {
  return `${location.origin}${location.pathname}?join=${code}`;
}

/**
 * Moves between the menus, the lobby and rounds, as the host or as a joiner. Owns the network session
 * and the running Game, and tears each down when it's done with.
 */
export class App {
  private readonly menu: Menu;
  private readonly physicsReady = RAPIER.init();
  private host: HostSession | null = null;
  private client: ClientSession | null = null;
  private game: Game | null = null;
  /** The lobby screen is up, so lobby changes should redraw it. */
  private inLobby = false;

  constructor() {
    this.menu = new Menu({
      host: (setup) => void this.hostRoom(setup),
      join: (code, name, character) => this.join(code, name, character),
    });
    const code = new URLSearchParams(location.search).get("join");
    if (code) this.menu.showJoin(normalizeRoomCode(code) ?? "");
    else this.menu.showMain();

    // Closing the tab: let the others know straight away rather than when the connection times out.
    window.addEventListener("pagehide", () => {
      this.host?.close();
      this.client?.leave();
    });
  }

  // ---- Hosting ----

  /** Open a room with this setup, or, if one is open, apply the changed setup to it. */
  private async hostRoom(setup: GameSetup): Promise<void> {
    if (this.host) {
      const current = this.host.players[0].character;
      this.host.updateHost(setup.name, setup.character ?? current);
      this.host.updateSettings(settingsFrom(setup));
      this.showHostLobby();
      return;
    }
    this.menu.showBusy("Opening a room…", "Getting a room code from the matchmaking server.");
    try {
      const room = await openRoom<HostMessage, ClientMessage>();
      const host = new HostSession(
        room,
        { name: setup.name, character: setup.character ?? randomCharacterModel() },
        settingsFrom(setup),
      );
      host.onChange = () => {
        if (this.inLobby) this.showHostLobby();
      };
      host.onPlayerLeft = (id) => this.game?.removePlayer(id);
      this.host = host;
      this.menu.roomOpen = true;
      this.showHostLobby();
    } catch (err) {
      this.menu.showMain(`Couldn't open a room: ${(err as Error).message}`);
    }
  }

  private showHostLobby(): void {
    const host = this.host!;
    this.inLobby = true;
    this.menu.showLobby(this.lobbyModel(host.code, true, HOST_PLAYER_ID, host.players, host.settings), {
      start: () => void this.startHostRound(),
      settings: () => {
        this.inLobby = false;
        this.menu.showSetup();
      },
      leave: () => this.closeRoom(),
    });
  }

  private async startHostRound(): Promise<void> {
    const host = this.host!;
    await this.physicsReady;
    this.endGame();
    const round = host.start();
    const role: HostRole = {
      role: "host",
      inputs: host.inputs,
      poses: host.poses,
      snapshot: (sim) => host.sendSnapshot(takeSnapshot(sim, round)),
    };
    this.launch(host.players, host.settings, HOST_PLAYER_ID, role, (game) => ({
      pause: [
        { label: "Resume", action: () => game.controls.lock(), primary: true },
        { label: "Start over", action: () => void this.startHostRound() },
        { label: "Back to lobby", action: () => this.hostBackToLobby() },
        { label: "Close room", action: () => this.closeRoom() },
      ],
      timeUp: [
        { label: "Start over", action: () => void this.startHostRound(), primary: true },
        { label: "Back to lobby", action: () => this.hostBackToLobby() },
      ],
    }));
  }

  private hostBackToLobby(): void {
    this.endGame();
    this.host!.backToLobby();
    this.showHostLobby();
  }

  private closeRoom(): void {
    this.endGame();
    this.host?.close();
    this.host = null;
    this.menu.roomOpen = false;
    this.inLobby = false;
    this.menu.showMain();
  }

  // ---- Joining ----

  private async join(code: string, name: string, character: string | null): Promise<void> {
    const link = await joinRoom<ClientMessage, HostMessage>(code);
    const client = await ClientSession.join(link, code, { name, character: character ?? randomCharacterModel() });
    this.client = client;
    client.onLobby = () => {
      // The host sent everyone back to the lobby.
      if (client.phase === "lobby" && this.game) this.endGame();
      if (client.phase === "lobby") this.showClientLobby();
    };
    client.onStart = (start) => void this.startClientRound(start.players, start.settings);
    client.onSnapshot = (snapshot) => this.game?.receiveSnapshot(snapshot);
    client.onClosed = () => {
      this.endGame();
      this.client = null;
      this.inLobby = false;
      this.menu.showMain("The host closed the room, or the connection dropped.");
    };
    this.showClientLobby();
  }

  private showClientLobby(): void {
    const client = this.client!;
    if (!client.settings) return;
    this.inLobby = true;
    this.menu.showLobby(this.lobbyModel(client.code, false, client.id, client.players, client.settings), {
      leave: () => this.leaveRoom(),
    });
  }

  private async startClientRound(players: PlayerInfo[], settings: RoomSettings): Promise<void> {
    const client = this.client!;
    await this.physicsReady;
    this.endGame();
    const role: ClientRole = { role: "client", sendInput: (input, pose) => client.sendInput(input, pose) };
    this.launch(players, settings, client.id, role, (game) => ({
      pause: [
        { label: "Resume", action: () => game.controls.lock(), primary: true },
        { label: "Leave game", action: () => this.leaveRoom() },
      ],
      timeUpNote: "Waiting for the host to start over or go back to the lobby.",
      timeUp: [{ label: "Leave game", action: () => this.leaveRoom() }],
    }));
  }

  private leaveRoom(): void {
    this.endGame();
    this.client?.leave();
    this.client = null;
    this.inLobby = false;
    this.menu.showMain();
  }

  // ---- Rounds ----

  private launch(
    players: PlayerInfo[],
    settings: RoomSettings,
    localId: string,
    role: HostRole | ClientRole,
    menus: (game: Game) => HudMenus,
  ): void {
    const level = LEVELS.find((l) => l.id === settings.levelId);
    if (!level) {
      this.menu.showMain(`The host picked a level this copy of the game doesn't have (${settings.levelId}).`);
      return;
    }
    this.inLobby = false;
    this.menu.hide();
    this.game = new Game({ level: level.data, timeLimit: settings.timeLimit, players, localId, menus }, role);
  }

  private endGame(): void {
    this.game?.dispose();
    this.game = null;
  }

  private lobbyModel(
    code: string,
    isHost: boolean,
    localId: string,
    players: PlayerInfo[],
    settings: RoomSettings,
  ): LobbyModel {
    const level = LEVELS.find((l) => l.id === settings.levelId);
    return {
      code,
      inviteLink: inviteLink(code),
      isHost,
      localId,
      players,
      levelName: level?.data.name ?? settings.levelId,
      timeLimit: settings.timeLimit,
      maxCrew: settings.maxCrew,
    };
  }
}

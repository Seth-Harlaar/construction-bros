import * as THREE from "three";
import type { GLTF } from "three/examples/jsm/loaders/GLTFLoader.js";
import type { PlayerInput } from "../game/input";
import type { LevelData } from "../game/level";
import { DT, Sim } from "../game/sim";
import type { PlayerInfo } from "../net/protocol";
import { Predictor } from "../net/prediction";
import { SNAPSHOT_EVERY_TICKS, SnapshotBuffer, type Snapshot } from "../net/snapshot";
import { loadCharacterModel } from "../render/character";
import { GameView } from "../render/view";
import { Controls } from "../ui/controls";
import { Hud, type HudMenus } from "../ui/hud";

/** Players line up side by side here at the start, facing the site, unless the level says otherwise. */
const SPAWN = new THREE.Vector3(0, 0, 6);
const SPAWN_SPACING = 1.2;

export function spawnPoint(level: LevelData, index: number, count: number): THREE.Vector3 {
  const middle = level.spawn ? new THREE.Vector3(...level.spawn) : SPAWN.clone();
  return middle.add(new THREE.Vector3((index - (count - 1) / 2) * SPAWN_SPACING, 0, 0));
}

export interface GameConfig {
  level: LevelData;
  timeLimit: number | null;
  /** Everyone in the round, in spawn order. */
  players: PlayerInfo[];
  localId: string;
  /** Pause and time's-up menus; built after the game so their buttons can use it. */
  menus: (game: Game) => HudMenus;
}

/** The host runs the real game: it takes everyone's inputs and sends out snapshots. */
export interface HostRole {
  role: "host";
  /** Latest input from each joiner, by player id. */
  inputs: Map<string, PlayerInput>;
  /** Latest pose of each joiner's body, which their bodies here follow. */
  poses: Map<string, number[]>;
  /** Called every few ticks with the Sim, to send a snapshot. */
  snapshot: (sim: Sim) => void;
}

/**
 * A joiner simulates only their own body (see net/prediction.ts), sends their inputs and pose, and draws
 * everything else from the host's snapshots (pushed in with receiveSnapshot).
 */
export interface ClientRole {
  role: "client";
  sendInput: (input: PlayerInput, pose: number[]) => void;
}

/** One round being played: the Sim, the 3D view, controls and HUD, and the loop that drives them. */
export class Game {
  readonly sim: Sim;
  readonly view: GameView;
  readonly controls: Controls;
  private readonly hud: Hud;
  private readonly crosshair: HTMLDivElement;
  private readonly snapshots = new SnapshotBuffer();
  private readonly predictor: Predictor | null = null;
  private disposed = false;
  /** Ticks run, counted here rather than from the Sim, whose clock stops when time's up. */
  private ticks = 0;

  constructor(
    config: GameConfig,
    private readonly role: HostRole | ClientRole,
  ) {
    const { players, localId } = config;
    this.sim = new Sim(config.level, { timeLimit: config.timeLimit });
    players.forEach((p, i) => this.sim.addPlayer(p.id, spawnPoint(config.level, i, players.length)));
    if (role.role === "client") this.predictor = new Predictor(this.sim, localId);

    this.crosshair = document.createElement("div");
    this.crosshair.id = "crosshair";
    document.body.appendChild(this.crosshair);

    this.view = new GameView(document.getElementById("app")!, this.sim, localId);
    this.view.setNames(new Map(players.map((p) => [p.id, p.name])));
    this.controls = new Controls(this.view.renderer.domElement);
    this.hud = new Hud(this.sim, localId, () => this.controls.locked, config.menus(this), () => this.view.aimedSlotId);
    this.loadCharacters(players);

    // Fixed-step simulation, drawn as fast as the browser allows.
    let last = performance.now();
    let accumulator = 0;
    this.view.renderer.setAnimationLoop((now) => {
      accumulator = Math.min(accumulator + (now - last) / 1000, 0.25);
      last = now;
      if (this.predictor) {
        const at = this.snapshots.sample(now);
        if (at) this.predictor.setSnapshots(at.a, at.b, at.t);
      }
      while (accumulator >= DT) {
        this.tick(localId);
        accumulator -= DT;
      }
      this.view.handleEvents(this.sim.drainEvents());
      this.view.render();
      this.hud.update();
    });
  }

  receiveSnapshot(snapshot: Snapshot): void {
    this.snapshots.push(snapshot, performance.now());
  }

  /** A player dropped out mid-round (host only; joiners see them vanish from the snapshots). */
  removePlayer(id: string): void {
    this.sim.removePlayer(id);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.view.dispose();
    this.controls.dispose();
    this.hud.dispose();
    this.crosshair.remove();
    this.sim.dispose();
  }

  private tick(localId: string): void {
    const input = this.controls.sample();
    this.sim.setInput(localId, input);
    if (this.predictor && this.role.role === "client") {
      this.predictor.tick();
      const self = this.sim.players.get(localId);
      if (self) this.role.sendInput(input, self.ragdoll.readPose());
      return;
    }
    if (this.role.role === "client") return;
    for (const [id, remote] of this.role.inputs) this.sim.setInput(id, remote);
    for (const [id, pose] of this.role.poses) {
      const player = this.sim.players.get(id);
      if (player) player.remotePose = pose;
    }
    this.sim.step();
    // Keep sending after time's up too, so everyone hears that it is.
    if (++this.ticks % SNAPSHOT_EVERY_TICKS === 0) this.role.snapshot(this.sim);
  }

  private loadCharacters(players: PlayerInfo[]): void {
    const models = new Map<string, Promise<GLTF>>();
    for (const player of players) {
      let model = models.get(player.character);
      if (!model) {
        model = loadCharacterModel(player.character);
        models.set(player.character, model);
      }
      model
        .then((gltf) => {
          if (!this.disposed) this.view.setCharacterModel(player.id, gltf);
        })
        .catch((err) => console.error(`Character ${player.character} failed to load; keeping a blob.`, err));
    }
  }
}

import RAPIER from "@dimforge/rapier3d-compat";
import * as THREE from "three";
import { DT, Sim } from "./game/sim";
import { loadCharacterModel, randomCharacterModel } from "./render/character";
import { GameView } from "./render/view";
import { Controls } from "./ui/controls";
import { Hud } from "./ui/hud";
import { loadSetup, Menu, type GameSetup } from "./ui/menu";

const LOCAL_ID = "local";
/** Set just before reloading to start over, so the page skips the menu and goes straight back in. */
const RESTART_KEY = "construction-game.restart";

// Physics loads while the player is in the menu.
const physicsReady = RAPIER.init();

function restartRequested(): boolean {
  try {
    const restart = sessionStorage.getItem(RESTART_KEY) !== null;
    sessionStorage.removeItem(RESTART_KEY);
    return restart;
  } catch {
    return false;
  }
}

// Leaving and starting over reload the page: simpler than tearing down the renderer, physics world and
// listeners. Starting over reuses the setup the menu saved when the game was started.
function leave(): void {
  location.reload();
}

function startOver(): void {
  try {
    sessionStorage.setItem(RESTART_KEY, "1");
  } catch {
    // Without storage this lands on the menu instead; Start is one click away.
  }
  location.reload();
}

if (restartRequested()) {
  await physicsReady;
  startGame(loadSetup());
} else {
  const menu = new Menu(async (setup) => {
    await physicsReady;
    menu.close();
    startGame(setup);
  });
}

function startGame({ level, timeLimit, character }: GameSetup): void {
  const sim = new Sim(level.data, { timeLimit });
  sim.addPlayer(LOCAL_ID, new THREE.Vector3(0, 0, 6));

  const crosshair = document.createElement("div");
  crosshair.id = "crosshair";
  document.body.appendChild(crosshair);

  const view = new GameView(document.getElementById("app")!, sim, LOCAL_ID);
  const controls = new Controls(view.renderer.domElement);
  const hud = new Hud(sim, LOCAL_ID, () => controls.locked, { resume: () => controls.lock(), startOver, leave });

  // The character picked in the setup, or a different one each game.
  loadCharacterModel(character ?? randomCharacterModel())
    .then((gltf) => view.setCharacterModel(gltf))
    .catch((err) => console.error("Character model failed to load; keeping blobs.", err));

  // Fixed-step simulation, rendered as fast as the browser allows.
  let last = performance.now();
  let accumulator = 0;
  view.renderer.setAnimationLoop((now) => {
    accumulator = Math.min(accumulator + (now - last) / 1000, 0.25);
    last = now;
    while (accumulator >= DT) {
      sim.setInput(LOCAL_ID, controls.sample());
      sim.step();
      accumulator -= DT;
    }
    view.handleEvents(sim.drainEvents());
    view.render();
    hud.update();
  });
}

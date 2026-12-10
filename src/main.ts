import RAPIER from "@dimforge/rapier3d-compat";
import * as THREE from "three";
import { DT, Sim } from "./game/sim";
import { sandbox } from "./levels";
import { loadCharacterAssets } from "./render/character";
import { GameView } from "./render/view";
import { Controls } from "./ui/controls";
import { Hud } from "./ui/hud";

await RAPIER.init();

const LOCAL_ID = "local";

const sim = new Sim(sandbox);
sim.addPlayer(LOCAL_ID, new THREE.Vector3(0, 0, 6));

const view = new GameView(document.getElementById("app")!, sim, LOCAL_ID);
const controls = new Controls(view.renderer.domElement);
const hud = new Hud(sim, LOCAL_ID, () => controls.locked);

loadCharacterAssets()
  .then((assets) => view.setCharacterAssets(assets))
  .catch((err) => console.error("Character models failed to load; keeping placeholders.", err));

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
